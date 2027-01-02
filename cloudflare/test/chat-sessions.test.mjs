import { test } from "vitest";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ChatHost, memoryKv } from "./node-worker.mjs";

const summary = {
  id: "parent",
  createdAt: "2026-01-01T00:00:00Z",
  providerId: "fixture",
  model: "first",
};
async function recordModel(host, summary) {
  const open = await host.openSession(summary);
  try {
    open.agent.model.select({
      provider: summary.providerId,
      model: summary.model,
    });
  } finally {
    await open.close();
  }
}
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  // Mirror the D1 settings reads made by the production Agent host.
  db.exec(
    "CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)",
  );
  const DB = {
    prepare: () => ({
      bind: () => ({ first: async () => null, run: async () => ({}) }),
    }),
    withSession: () => ({
      prepare: (sql) => ({
        first: async (column) => db.prepare(sql).get()?.[column] ?? null,
      }),
    }),
  };
  const objects = new Map();
  const FILES = {
    async put(key, data) {
      objects.set(key, new Uint8Array(data));
    },
    async get(key) {
      const data = objects.get(key);
      return data
        ? {
            size: data.length,
            body: new Response(data).body,
            arrayBuffer: async () => data.slice().buffer,
          }
        : null;
    },
    async delete(keys) {
      for (const key of keys) objects.delete(key);
    },
  };
  const storage = {
    kv: memoryKv(),
    sql: {
      exec(sql, ...args) {
        if (sql.startsWith("CREATE")) return db.exec(sql);
        const rows = db
          .prepare(sql)
          .all(
            ...args.map((arg) =>
              arg instanceof ArrayBuffer ? new Uint8Array(arg) : arg,
            ),
          );
        return Object.assign(rows, { toArray: () => rows });
      },
    },
    transactionSync(fn) {
      db.exec("BEGIN");
      try {
        const result = fn();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async sync() {},
  };
  let host;
  t.onTestFinished(async () => {
    try {
      await host?.dispose();
    } finally {
      db.close();
    }
  });
  return {
    db,
    objects,
    storage,
    async restart() {
      await host?.dispose();
      host = await new ChatHost({ storage }, { DB, FILES }).sessions();
      return host;
    },
  };
}

test("DSH 重建宿主恢复模型选择，重复选择去重，分支仅继承截点之前的记录", async (t) => {
  const f = fixture(t);
  const first = await f.restart();
  await recordModel(first, summary);
  const host = await f.restart();
  await recordModel(host, summary);
  await recordModel(host, { ...summary, model: "second" });
  const { sessionData, sessionProjections } = host.ctx;
  const data = await sessionData.open(summary.id, { mode: "read" });
  const choices = data
    .snapshotEvents()
    .filter((e) => e.type === "model/selection");
  assert.deepEqual(
    choices.map((e) => e.data.model),
    ["first", "second"],
  );
  const selected = (sessionProjections, data) =>
    sessionProjections.getProjections(data).values.modelSelection.next;
  assert.deepEqual(selected(sessionProjections, data), {
    provider: "fixture",
    model: "second",
  });
  const child = await data.fork("child", { at: 0 });
  await child.flush();
  await child.close();
  await data.close();
  await host.remove(summary.id);
  const fresh = await f.restart();
  const reopened = await fresh.ctx.sessionData.open("child", { mode: "read" });
  assert.equal(reopened.inheritedEventCount, 1);
  assert.deepEqual(
    reopened.snapshotEvents().map((e) => e.type),
    ["model/selection", "session/end-seed"],
  );
  assert.deepEqual(selected(fresh.ctx.sessionProjections, reopened), {
    provider: "fixture",
    model: "first",
  });
  await reopened.close();
});

test("DSH 中断恢复只读不落盘，写入时只补齐一次", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  await recordModel(host, summary);
  const { sessionPersistence, sessionData } = host.ctx;
  const { header } = await sessionPersistence.stat(summary.id);
  const writer = await sessionPersistence.create({ ...header, id: "broken" });
  await writer.append([
    { type: "turn/start", seq: 0, time: 123, data: { turn: 1 } },
    { type: "step/start", seq: 1, time: 124, data: { turn: 1, step: 1 } },
  ]);
  await writer.close();
  const read = await sessionData.open("broken", { mode: "read" });
  assert.equal(read.persistedEventCount, 2);
  assert.equal(read.snapshotEvents().length, 4);
  await read.close();
  assert.equal((await sessionPersistence.stat("broken")).eventCount, 2);
  for (let i = 0; i < 2; i++) {
    const data = await sessionData.open("broken", { mode: "write" });
    assert.equal(data.snapshotEvents().length, 4);
    await data.close();
    assert.equal((await sessionPersistence.stat("broken")).eventCount, 4);
  }
});

test("DSH 单写者、只读、取消、原始 Pi 事件拒绝及整批回滚", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  await recordModel(host, summary);
  const db = host.ctx.sessionPersistence;
  const id = summary.id;
  const writer = await db.open(id, "write");
  await assert.rejects(db.open(id, "write"));
  await assert.rejects(host.remove(id));
  const reader = await db.open(id, "read");
  await assert.rejects(reader.append([]));
  await reader.close();
  await assert.rejects(db.open(id, "read", { signal: AbortSignal.abort() }), {
    name: "AbortError",
  });
  await assert.rejects(
    writer.append([{ type: "agent_start", seq: 1, time: 1, data: {} }]),
  );
  const events = [1, 2].map((seq) => ({
    type: "model/selection",
    seq,
    time: seq,
    data: { provider: "fixture", model: String(seq) },
  }));
  f.db.exec(
    "CREATE TRIGGER test_failure BEFORE INSERT ON dsh_events WHEN NEW.seq=2 BEGIN SELECT RAISE(ABORT,'batch failed'); END;",
  );
  await assert.rejects(writer.append(events), /batch failed/);
  assert.equal((await writer.read()).events.length, 1);
  f.db.exec("DROP TRIGGER test_failure");
  await writer.append(events);
  await writer.close();
  assert.equal((await db.stat(id)).eventCount, 3);
});

test("DSH 未落盘的会话可见，服务级刷新后可恢复，损坏日志拒绝续写并释放占用", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  await recordModel(host, summary);
  const db = host.ctx.sessionPersistence;
  const { header } = await db.stat(summary.id);
  const id = "pending";
  const writer = await db.create({ ...header, id });
  assert.equal((await db.list()).filter((s) => s.header.id === id).length, 1);
  const pending = await db.stat(id);
  const reader = await db.open(id, "read");
  assert.deepEqual((await reader.read()).events, []);
  await reader.close();
  await db.flush();
  assert.notEqual((await db.stat(id)).revision, pending.revision);
  await writer.close();
  const fresh = await f.restart();
  const persistence = fresh.ctx.sessionPersistence;
  assert.equal((await persistence.stat(id)).eventCount, 0);
  const corrupt = f.db.prepare("UPDATE dsh_events SET body=? WHERE id=?");
  const { body } = f.db
    .prepare("SELECT body FROM dsh_events WHERE id=?")
    .get(summary.id);
  corrupt.run(
    JSON.stringify({ ...JSON.parse(body), type: "unknown" }),
    summary.id,
  );
  await assert.rejects(persistence.open(summary.id, "write"), /unknown/);
  corrupt.run(body, summary.id);
  const restored = await persistence.open(summary.id, "write");
  await restored.close();
});

test("DSH 实时事件刷新失败后保留批次，再次刷新按序写入且不重复", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  await recordModel(host, summary);
  const { sessions, sessionData, sessionPersistence } = host.ctx;
  const data = await sessionData.open(summary.id, { mode: "write" });
  try {
    const session = sessions.prepare(data, { mode: "restore" });
    await data.flush();
    const leave = sessions.enter(session);
    try {
      sessions.announce(session);
      const before = (await sessionPersistence.stat(summary.id)).eventCount;
      f.db.exec(
        "CREATE TRIGGER reject_event BEFORE INSERT ON dsh_events BEGIN SELECT RAISE(ABORT,'storage unavailable'); END;",
      );
      for (const model of ["second", "third"])
        session.append("model/selection", { provider: "fixture", model });
      await assert.rejects(sessions.flush(session));
      assert.equal(
        (await sessionPersistence.stat(summary.id)).eventCount,
        before,
      );
      f.db.exec("DROP TRIGGER reject_event");
      await sessions.flush(session);
      await sessions.flush(session);
    } finally {
      leave();
    }
  } finally {
    await data.close();
  }
  const restored = await (
    await f.restart()
  ).ctx.sessionData.open(summary.id, { mode: "read" });
  assert.deepEqual(
    restored
      .snapshotEvents()
      .filter((e) => e.type === "model/selection")
      .map((e) => e.data.model),
    ["first", "second", "third"],
  );
  await restored.close();
});

test("DSH SessionQuery 实时观察、历史投影、分支追溯和读取窗口", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const q = host.ctx.sessionQuery;
  const open = await host.openSession(summary);
  open.agent.model.select({
    provider: summary.providerId,
    model: summary.model,
  });
  const live = await q.observeSession(summary.id);
  try {
    assert.equal(live.source, "live");
    assert.equal(live.cursor, 0);
    assert.equal(live.projections.values.modelSelection.next.model, "first");
  } finally {
    live[Symbol.dispose]();
    await open.close();
  }
  const cold = await q.observeSession(summary.id);
  try {
    assert.equal(cold.source, "prepared");
    assert.equal(cold.persistedEventCount, 1);
    assert.equal(cold.projections.values.modelSelection.next.model, "first");
  } finally {
    cold[Symbol.dispose]();
  }
  await recordModel(host, { ...summary, model: "second" });
  const updated = await q.observeSession(summary.id);
  try {
    assert.equal(
      updated.projections.values.modelSelection.next.model,
      "second",
    );
  } finally {
    updated[Symbol.dispose]();
  }
  const target = { sessionId: summary.id, seq: 2 };
  const window = await q.readEvent({ ...target, before: 1 });
  assert.deepEqual(
    window.events.map((e) => e.seq),
    [1, 2],
  );
  assert.equal((await q.traceEvent(target)).target.type, "model/selection");
  await assert.rejects(q.readEvent({ ...target, before: 51 }), {
    code: "SESSION_QUERY_INVALID_WINDOW",
  });
  const data = await host.ctx.sessionData.open(summary.id, { mode: "read" });
  const child = await data.fork("child", {
    at: 0,
    meta: { parentSession: summary.id },
  });
  await child.flush();
  await child.close();
  await data.close();
  assert.equal((await q.traceSession("child")).root.header.id, summary.id);
  assert.equal((await q.readSession("child")).inheritedEventCount, 1);
  assert.equal(
    (await q.filterSessions([{ kind: "parent", values: [summary.id] }]))[0]
      .header.id,
    "child",
  );
  assert.equal(
    f.db
      .prepare("SELECT 1 FROM sqlite_master WHERE name='dsh_query_meta'")
      .get(),
    undefined,
  );
  await host.remove(summary.id);
  assert.equal((await q.traceSession("child")).unresolvedParentId, summary.id);
  await assert.rejects(q.observeSession(summary.id), {
    code: "SESSION_QUERY_SESSION_NOT_FOUND",
  });
});

function prompt(session, id, text) {
  session.append(
    "user/message",
    {
      id,
      role: "user",
      source: { kind: "user" },
      content: [{ type: "text", text }],
    },
    { surfaceOp: "append" },
  );
}

test("DSH SessionQuery 搜索分页、游标失效、索引事务与重启", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const q = host.ctx.sessionQuery;
  const open = await host.openSession(summary);
  const request = { query: "live_docs", limit: 1, sessionId: summary.id };
  prompt(open.session, "one", "live_docs first");
  prompt(open.session, "two", "live_docs second");
  const page = await q.searchEvents(request);
  assert.equal(page.items.length, 1);
  assert.ok(page.nextCursor);
  const more = { ...request, cursor: page.nextCursor };
  const next = await q.searchEvents(more);
  assert.notEqual(page.items[0].seq, next.items[0].seq);
  assert.equal(next.nextCursor, undefined);
  assert.equal(
    (await q.searchSessions({ query: request.query })).items[0].live,
    true,
  );
  prompt(open.session, "three", "live_docs third");
  await assert.rejects(q.searchEvents(more), {
    code: "SESSION_QUERY_STALE_CURSOR",
  });
  await open.close();
  assert.equal(
    (await q.searchEvents({ ...request, limit: 10 })).items.length,
    3,
  );
  const { db } = f;
  db.exec(
    "CREATE TRIGGER fail_index BEFORE INSERT ON dsh_query_persisted_sessions BEGIN SELECT RAISE(ABORT,'fixture'); END;",
  );
  await recordModel(host, summary);
  await assert.rejects(q.searchEvents(request), {
    code: "SESSION_QUERY_INDEX_FAILED",
  });
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM dsh_query_persisted_docs WHERE type='user/message'",
      )
      .get().n,
    3,
  );
  db.exec("DROP TRIGGER fail_index");
  assert.equal((await q.searchEvents(request)).items.length, 1);
  const fresh = await f.restart();
  const query = fresh.ctx.sessionQuery;
  const result = await query.searchSessions({ query: "third" });
  assert.equal(result.items[0].live, false);
  assert.equal(result.items[0].bestMatch.snippet, "live_docs third");
  await assert.rejects(query.searchEvents(more), {
    code: "SESSION_QUERY_INVALID_CURSOR",
  });
  await assert.rejects(
    query.searchEvents(request, { signal: AbortSignal.abort() }),
    { code: "SESSION_QUERY_ABORTED" },
  );
  await fresh.remove(summary.id);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM dsh_query_persisted_docs").get().n,
    0,
  );
  assert.deepEqual((await query.searchSessions({ query: "third" })).items, []);
});

test("DSH SessionQuery 删除使跨会话游标失效，升级只重建派生表", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  for (const id of ["alpha", "beta"]) {
    const open = await host.openSession({ ...summary, id });
    prompt(open.session, id, "shared text");
    await open.close();
  }
  const q = host.ctx.sessionQuery;
  const request = { query: "shared", limit: 1 };
  const first = await q.searchSessions(request);
  assert.ok(first.nextCursor);
  await host.remove("alpha");
  await assert.rejects(
    q.searchSessions({ ...request, cursor: first.nextCursor }),
    { code: "SESSION_QUERY_STALE_CURSOR" },
  );
  f.db.exec(
    "UPDATE dsh_query_meta SET version=-1; DELETE FROM dsh_query_persisted_docs",
  );
  const fresh = await f.restart();
  const page = await fresh.ctx.sessionQuery.searchSessions(request);
  assert.deepEqual(
    page.items.map((item) => item.header.id),
    ["beta"],
  );
  assert.equal(
    (
      await fresh.ctx.sessionQuery.filterEvents("beta", [
        { kind: "text", text: "shared" },
      ])
    ).length,
    1,
  );
  const idle = await f.restart();
  await idle.remove("beta");
  assert.equal(
    f.db.prepare("SELECT count(*) AS n FROM dsh_query_persisted_docs").get().n,
    0,
  );
});

test("DSH 上传回执与原始字节只绑定到本次活动会话", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const open = await host.openSession(summary);
  const { attachments, fileUploads } = host.ctx;
  const name = "C:\\folder\\CON.txt";
  const bytes = new Uint8Array([0, 1, 255, 9]);
  const file = await fileUploads.uploadStream({
    sessionId: summary.id,
    name,
    data: (async function* () {
      yield bytes.subarray(0, 2);
      yield bytes.subarray(2);
    })(),
  });
  assert.equal(file.file.name, "_CON.txt");
  await assert.rejects(
    Array.fromAsync(
      attachments.readFileStream({ ...file.file, name: "other.txt" }),
    ),
    { code: "ATTACHMENT_NOT_FOUND" },
  );
  const alias = await attachments.admitEncodedFile({
    data: Buffer.from(bytes).toString("base64"),
    name: "other.txt",
  });
  assert.equal(alias.attachmentId, file.file.attachmentId);
  for (const ref of [file.file, alias]) {
    const chunks = await Array.fromAsync(attachments.readFileStream(ref));
    assert.deepEqual(Buffer.concat(chunks), Buffer.from(bytes));
  }
  const actor = { session: open.session, id: summary.id };
  assert.deepEqual(
    fileUploads.resolve(actor, file.receiptId).attachment,
    file.file,
  );
  const other = await host.openSession({ ...summary, id: "other" });
  assert.equal(
    fileUploads.resolve({ session: other.session }, file.receiptId),
    undefined,
  );
  await other.close();
  const binding = fileUploads.bindPrompt(actor, [file.receiptId], "attempt");
  binding[Symbol.dispose]();
  fileUploads.retirePrompt(actor, "attempt");
  assert.ok(fileUploads.resolve(actor, file.receiptId));
  fileUploads.bindPrompt(actor, [file.receiptId], "sent").commit();
  open.session.append(
    "user/message",
    {
      id: "sent",
      role: "user",
      source: { kind: "user", rpcId: "sent" },
      content: [{ type: "file", attachment: file.file }],
    },
    { surfaceOp: "append" },
  );
  assert.equal(fileUploads.resolve(actor, file.receiptId), undefined);
  await open.close();
  const fresh = await f.restart();
  const ref = (await fresh.ctx.sessionQuery.readSession(summary.id)).events[0]
    .data.content[0].attachment;
  assert.deepEqual(ref, file.file);
  await fresh.remove(summary.id);
  assert.equal(f.db.prepare("SELECT count(*) n FROM dsh_chunks").get().n, 0);
});

const pixels =
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAYAAAC09K7GAAAAPklEQVR4AQEzAMz/AFBGZIBQRmSAUEZkgFBGZIAAUEZkgFBGZIBQRmSAUEZkgABQRmSAUEZkgFBGZIBQRmSAwAIRuY3rFgoAAAAASUVORK5CYII=";
test("DSH 图片解码、请求缩放、透明通道、变体缓存与损坏检查", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const open = await host.openSession(summary);
  const { attachments, fileUploads } = host.ctx;
  const data = new Uint8Array(Buffer.from(pixels, "base64"));
  const request = {
    sessionId: summary.id,
    mediaType: "image/png",
    data: [data],
    name: "a.png",
  };
  const { image } = await fileUploads.uploadImageStream(request);
  assert.equal(image.width, 4);
  assert.equal(image.height, 3);
  assert.deepEqual((await attachments.readImage(image)).data, data);
  const target = {
    width: 2,
    height: 2,
    maxImageBytes: 10000,
    imageTargetBytes: 9000,
  };
  const scaled = await attachments.readImageRequest(image, target);
  assert.equal(scaled.mediaType, "image/webp");
  assert.equal(scaled.hasAlpha, true);
  assert.equal(scaled.width, 2);
  assert.deepEqual(await attachments.readImageRequest(image, target), scaled);
  await assert.rejects(
    attachments.readImageRequest(image, {
      ...target,
      maxImageBytes: 1,
      imageTargetBytes: 1,
    }),
    { code: "IMAGE_REQUEST_TOO_LARGE" },
  );
  await assert.rejects(
    fileUploads.uploadImageStream({ ...request, data: [data.slice(0, 35)] }),
    { code: "session/attachment-invalid" },
  );
  await assert.rejects(
    fileUploads.uploadImageStream({ ...request, mediaType: "image/jpeg" }),
    { code: "session/attachment-invalid" },
  );
  await assert.rejects(attachments.readImage({ ...image, width: 99 }), {
    code: "ATTACHMENT_CORRUPT",
  });
  await open.close();
});

test("DSH 上传中断、失败和关闭不发布回执，分块内容去重并校验摘要", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const open = await host.openSession(summary);
  const { fileUploads, attachments } = host.ctx;
  const bytes = new Uint8Array(80 * 1024).fill(31);
  const signal = new AbortController();
  async function* interrupted() {
    yield bytes;
    signal.abort();
    yield bytes;
  }
  await assert.rejects(
    attachments.saveFileStream({ data: interrupted(), signal: signal.signal }),
    { name: "AbortError" },
  );
  assert.equal(f.db.prepare("SELECT count(*) n FROM dsh_chunks").get().n, 0);
  async function* closes() {
    yield bytes;
    await open.close();
  }
  await assert.rejects(
    fileUploads.uploadStream({ sessionId: summary.id, data: closes() }),
    { code: "session/not-found" },
  );
  const ref = await attachments.saveFile({ data: bytes, name: "more.txt" });
  assert.equal(f.db.prepare("SELECT count(*) n FROM dsh_chunks").get().n, 0);
  const { object_key } = f.db
    .prepare("SELECT object_key FROM dsh_r2 WHERE key=?")
    .get(ref.attachmentId.slice(7));
  f.objects.get(object_key).fill(0, 65536);
  await assert.rejects(attachments.saveFile({ data: bytes }), {
    code: "ATTACHMENT_CORRUPT",
  });
  await assert.rejects(Array.fromAsync(attachments.readFileStream(ref)), {
    code: "ATTACHMENT_CORRUPT",
  });
});

test("DSH 上传限制所有者，控制器恢复已落盘会话并拒绝已删除会话", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const open = await host.openSession(summary);
  const { connection, fileUploads } = host.ctx;
  const route = connection.createSharedFetchHandler("/api");
  const url =
    "https://local.test/api/session/uploadFileBinary?sessionId=parent&name=abc.txt";
  const post = (
    peer = connection.browserPeer,
    type = "application/octet-stream",
  ) =>
    route.fetch(
      new Request(url, {
        method: "POST",
        headers: { "content-type": type },
        body: "hello",
      }),
      peer,
    );
  assert.equal((await post({ principal: { kind: "guest" } })).status, 403);
  assert.equal((await post(connection.browserPeer, "text/plain")).status, 415);
  const response = await post();
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { value } = await response.json();
  assert.equal(value.file.bytes, 5);
  assert.equal(value.file.name, "abc.txt");
  const owner = { session: open.session };
  assert.ok(fileUploads.resolve(owner, value.receiptId));
  await open.close();
  assert.equal(fileUploads.resolve(owner, value.receiptId), undefined);
  const resumed = await (await post()).json();
  const agent = host.ctx.agents.get(summary.id);
  assert.ok(agent);
  assert.notEqual(agent.session, owner.session);
  assert.ok(fileUploads.resolve(agent, resumed.value.receiptId));
  const fresh = await f.restart();
  await fresh.remove(summary.id);
  const { connection: next } = fresh.ctx;
  const missing = await next.createSharedFetchHandler("/api").fetch(
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: "hello",
    }),
    next.browserPeer,
  );
  assert.equal((await missing.json()).error.code, "session/not-found");
});

test("DSH 附件多会话共用与最后一次删除，批量图片验证不发布部分内容", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const { attachments } = host.ctx;
  const data = new Uint8Array(Buffer.from(pixels, "base64"));
  await assert.rejects(
    attachments.saveImages([
      { mediaType: "image/png", data },
      { mediaType: "image/jpeg", data },
    ]),
    { code: "IMAGE_TYPE_MISMATCH" },
  );
  assert.equal(f.db.prepare("SELECT count(*) n FROM dsh_objects").get().n, 0);
  const abandoned = await host.openSession({ ...summary, id: "abandon" });
  const prepared = await abandoned.prepare(
    abandoned.session,
    [
      {
        name: "doc.docx",
        path: "a".repeat(16),
        text: "same",
        originalStream: (async function* () {
          yield new Uint8Array([1, 2, 3]);
        })(),
      },
    ],
    "abandon",
    new AbortController().signal,
  );
  prepared.binding[Symbol.dispose]();
  await abandoned.close();
  assert.equal(f.db.prepare("SELECT count(*) n FROM dsh_objects").get().n, 0);
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM chat_originals").get().n,
    0,
  );
  for (const id of ["one", "two"]) {
    const open = await host.openSession({ ...summary, id });
    const { content, binding } = await open.prepare(
      open.session,
      [{ name: "doc.docx", text: "same" }],
      id,
      new AbortController().signal,
    );
    assert.equal(content[0].attachment.name, "doc.docx.txt");
    open.session.append(
      "user/message",
      { id, role: "user", source: { kind: "user", rpcId: id }, content },
      { surfaceOp: "append" },
    );
    binding.commit();
    await open.close();
  }
  await host.remove("one");
  assert.equal(f.db.prepare("SELECT count(*) n FROM dsh_objects").get().n, 1);
  await host.remove("two");
  assert.equal(f.db.prepare("SELECT count(*) n FROM dsh_objects").get().n, 0);
});

test("宿主重启时释放中断上传的临时引用，仍有会话引用的原件保留到删除", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const refs = f.db.prepare("INSERT INTO dsh_attachment_refs VALUES (?,?)");
  for (const name of ["shared.txt", "abandoned.txt"]) {
    const file = await host.ctx.attachments.saveFile({
      name,
      data: new TextEncoder().encode(name),
    });
    // Recreate the durable rows left by a restart before the Agent disposer ran.
    refs.run("pending:upload", file.attachmentId);
    if (name === "shared.txt") refs.run(summary.id, file.attachmentId);
  }
  const next = await f.restart();
  const files = () =>
    f.db
      .prepare("SELECT name FROM dsh_file_names")
      .all()
      .map((r) => r.name);
  assert.deepEqual(files(), ["shared.txt"]);
  await next.remove(summary.id);
  assert.deepEqual(files(), []);
  for (const table of ["dsh_chunks", "dsh_objects", "dsh_attachment_refs"])
    assert.equal(f.db.prepare("SELECT count(*) n FROM " + table).get().n, 0);
});

test("DSH 图片保留 JPEG 原件，缩小后仍满足模型请求限制", async (t) => {
  const f = fixture(t);
  const { ctx } = await f.restart();
  const { PhotonImage } = await import("@cf-wasm/photon/node");
  const raster = new PhotonImage(new Uint8Array(6 * 4 * 4).fill(255), 6, 4);
  const data = raster.get_bytes_jpeg(85);
  raster.free();
  const ref = await ctx.attachments.saveImage({
    data,
    mediaType: "image/jpeg",
  });
  assert.deepEqual((await ctx.attachments.readImage(ref)).data, data);
  const target = {
    width: 3,
    height: 2,
    maxImageBytes: 4096,
    imageTargetBytes: 2048,
  };
  const scaled = await ctx.attachments.readImageRequest(ref, target);
  assert.equal(scaled.mediaType, "image/jpeg");
  assert.equal(scaled.width, 3);
  assert.equal(scaled.height, 2);
  assert.equal(scaled.hasAlpha, false);
});

test("DSH Agent 注册与释放、默认模型动态更新、会话选择优先并可恢复", async (t) => {
  const f = fixture(t);
  f.db
    .prepare(
      "INSERT INTO settings VALUES ('mascot_chat_settings', ?, datetime('now'))",
    )
    .run(JSON.stringify({ providerId: "fixture", model: "initial" }));
  const host = await f.restart();
  const { ctx } = host;
  const blank = { ...summary, providerId: "", model: "" };
  await assert.rejects(host.openSession(blank, AbortSignal.abort()));
  const open = await host.openSession(blank);
  assert.equal(ctx.agents.get(summary.id), open.agent);
  assert.equal(open.agent.session, open.session);
  assert.equal(open.agent.status, "idle");
  await assert.rejects(host.openSession(blank));
  assert.equal(ctx.agents.get(summary.id), open.agent);
  assert.deepEqual(open.agent.model.current(), {
    provider: "fixture",
    model: "initial",
  });
  host.refreshDefaults({ providerId: "fixture", model: "first" });
  assert.deepEqual(open.agent.model.current(), {
    provider: "fixture",
    model: "first",
  });
  host.refreshDefaults({
    providerId: "fixture",
    model: "second",
    agentReasoningEffort: "high",
  });
  assert.deepEqual(open.agent.model.current(), {
    provider: "fixture",
    model: "second",
    reasoningEffort: "high",
  });
  const choice = { provider: "another", model: "third" };
  open.agent.model.select(choice);
  host.refreshDefaults({ providerId: "fixture", model: "fourth" });
  assert.deepEqual(open.agent.model.current(), choice);
  await open.close();
  assert.equal(ctx.agents.get(summary.id), undefined);
  assert.equal(ctx.sessions.get(summary.id), undefined);
  await assert.rejects(
    ctx.agents.resume({
      resumeSessionId: summary.id,
      agentOptions: {},
      setup: () => {
        throw new Error("setup failed");
      },
    }),
    /setup failed/,
  );
  assert.equal(ctx.agents.get(summary.id), undefined);
  const resumed = await host.openSession(blank);
  assert.notEqual(resumed.agent, open.agent);
  assert.deepEqual(resumed.agent.model.current(), choice);
  await resumed.close();
});

test("DSH WorkspaceRegistry 删除会话后同一宿主不能重新置顶或归档已删除的 ID", async (t) => {
  const host = await fixture(t).restart();
  const registry = host.ctx.workspaceRegistry;
  await recordModel(host, summary);
  await registry.pinSession(summary.id);
  await host.remove(summary.id);
  assert.deepEqual(registry.pinnedSessionIds, []);
  await assert.rejects(registry.pinSession(summary.id), /no such session/);
  await assert.rejects(registry.archiveSession(summary.id), /no such session/);
});

test("DSH WorkspaceRegistry 校验真实目录、会话头和顺序，恢复保留原生置顶与归档", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const registry = host.ctx.workspaceRegistry;
  const [root] = registry.list();
  const directory = registry.environments.mainDirectory(
    root.defaultEnvironmentId,
  );
  assert.equal(root.title, "四格计划");
  assert.equal((await registry.create(directory + "/.", "重复")).id, root.id);
  await assert.rejects(registry.create("relative"));
  await assert.rejects(registry.create(directory + "/missing"));
  const other = await registry.create(import.meta.dirname, "第二个");
  await registry.insertBefore(root.id, other.id);
  await recordModel(host, summary);
  await recordModel(host, { ...summary, id: "next" });
  assert.deepEqual(root.sessionIds, ["next", summary.id]);
  assert.deepEqual(
    root.getSessionHeaders().map((h) => h.cwd),
    [directory, directory],
  );
  await assert.rejects(other.attachSession(summary.id), /already accounts/);
  await root.insertSessionBefore(summary.id, "next");
  await registry.pinSession("next");
  await registry.archiveSession(summary.id);
  await assert.rejects(registry.pinSession(summary.id), /archived/);
  await root.setTitle("常用");
  const fresh = await f.restart();
  const saved = fresh.ctx.workspaceRegistry;
  assert.deepEqual(
    saved.list().map((w) => w.id),
    [root.id, other.id],
  );
  const workspace = saved.get(root.id);
  assert.equal(workspace.title, "常用");
  assert.deepEqual(workspace.sessionIds, [summary.id, "next"]);
  assert.deepEqual(saved.pinnedSessionIds, ["next"]);
  assert.deepEqual(saved.archivedSessionIds, [summary.id]);
  await saved.unarchiveSession(summary.id);
  await workspace.detachSession("next");
  await recordModel(fresh, { ...summary, id: "next" });
  assert.deepEqual(workspace.sessionIds, [summary.id]);
  await workspace.attachSession("next");
  assert.deepEqual(await saved.archiveAllSessions(root.id), [
    "next",
    summary.id,
  ]);
  assert.deepEqual(saved.pinnedSessionIds, []);
  assert.equal(await saved.delete(other.id), true);
  assert.equal(await saved.delete(other.id), false);
});

test("DSH WorkspaceRegistry 恢复缺少 cwd 的历史会话时可归属并保留原始会话头", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  await recordModel(host, summary);
  const { sessionPersistence } = host.ctx;
  const { header } = await sessionPersistence.stat(summary.id);
  const { cwd, ...metadata } = header;
  assert.ok(cwd);
  const legacy = await sessionPersistence.create({ ...metadata, id: "legacy" });
  await legacy.append([
    {
      type: "model/selection",
      seq: 0,
      time: 1,
      data: { provider: "fixture", model: "first" },
    },
  ]);
  await legacy.close();
  const fresh = await f.restart();
  const [workspace] = fresh.ctx.workspaceRegistry.list();
  await workspace.attachSession("legacy");
  await recordModel(fresh, { ...summary, id: "legacy", model: "new" });
  const stored = await fresh.ctx.sessionPersistence.stat("legacy");
  assert.equal(stored.header.cwd, undefined);
  const { events } = await fresh.ctx.sessionQuery.readSession("legacy");
  assert.deepEqual(
    events.filter((e) => e.type === "model/selection").map((e) => e.data.model),
    ["first", "new"],
  );
  assert.deepEqual(workspace.sessionIds, ["legacy", summary.id]);
});

test("DSH WorkspaceRegistry 写入失败不污染缓存，元数据独立于宿主数据库版本", async (t) => {
  const f = fixture(t);
  f.db.exec("PRAGMA user_version=81");
  const host = await f.restart();
  const registry = host.ctx.workspaceRegistry;
  const [workspace] = registry.list();
  f.db.exec(
    "CREATE TRIGGER fail_workspace BEFORE UPDATE ON dsh_storage_u_workspace_workspaces BEGIN SELECT RAISE(ABORT,'workspace write failed'); END",
  );
  await assert.rejects(workspace.setTitle("失败"), /workspace write failed/);
  assert.equal(workspace.title, "四格计划");
  f.db.exec("DROP TRIGGER fail_workspace");
  await workspace.setTitle("已恢复");
  assert.equal(
    (await f.restart()).ctx.workspaceRegistry.get(workspace.id).title,
    "已恢复",
  );
  assert.equal(f.db.prepare("PRAGMA user_version").get().user_version, 81);
});

test("DSH WorkspaceRegistry 首次初始化幂等，删除登记和重启不删除或重挂原会话", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const registry = host.ctx.workspaceRegistry;
  const [first] = registry.list();
  assert.equal(
    (await registry.initializeDefault(() => assert.fail())).id,
    first.id,
  );
  await recordModel(host, summary);
  await registry.delete(first.id);
  const next = await f.restart();
  assert.deepEqual(next.ctx.workspaceRegistry.list(), []);
  await recordModel(next, summary);
  assert.deepEqual(next.ctx.workspaceRegistry.list(), []);
  await recordModel(next, { ...summary, id: "new" });
  const [created] = next.ctx.workspaceRegistry.list();
  assert.notEqual(created.id, first.id);
  assert.deepEqual(created.sessionIds, ["new"]);
});

test("DSH 工作区 SQLite 后端在批量删除失败时整体回滚，拒绝不兼容的单元版本", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const { kv } = host.ctx.storage.backend.get("sqlite");
  const descriptor = {
    name: "probe",
    tables: ["records"],
    version: 1,
    hasGlobal: false,
  };
  const unit = await kv.open(descriptor);
  await unit.putRecord("records", "a", { title: "第一项" });
  await unit.putRecord("records", "b", { title: "第二项" });
  f.db.exec(
    "CREATE TRIGGER fail_delete BEFORE DELETE ON dsh_storage_u_probe_records WHEN OLD.key='b' BEGIN SELECT RAISE(ABORT,'blocked'); END",
  );
  await assert.rejects(unit.deleteRecords("records", ["a", "b"]), /blocked/);
  assert.deepEqual(Object.keys((await unit.loadAll()).tables.records).sort(), [
    "a",
    "b",
  ]);
  f.db.exec("DROP TRIGGER fail_delete");
  await unit.deleteRecords("records", ["a", "a", "b"]);
  assert.deepEqual(Object.keys((await unit.loadAll()).tables.records), []);
  await unit.close();
  await assert.rejects(kv.open({ ...descriptor, version: 2 }), {
    code: "version-mismatch",
  });
});

function gateway({ ctx }, peer = ctx.connection.browserPeer) {
  const request = (method, input) => ({
    peer,
    namespace: "session",
    method,
    args:
      method === "list"
        ? { _request: input }
        : method === "control"
          ? {}
          : { request: input },
  });
  return {
    invoke: (method, input) => ctx.typertGateway.invoke(request(method, input)),
    async stream(method, input) {
      const source = await ctx.typertGateway.stream(request(method, input));
      return source[Symbol.asyncIterator]();
    },
  };
}

test("DSH Session Controller 经网关校验身份与参数，创建会话、改名和读取技能目录", async (t) => {
  const host = await fixture(t).restart();
  const { ctx } = host;
  const { invoke } = gateway(host);
  const workspaceId = ctx.workspaceRegistry.list()[0].id;
  const sessionId = "native";
  const guest = ctx.connection.createPeer({ principal: { kind: "guest" } });
  try {
    await assert.rejects(
      gateway(host, guest).invoke("create", { workspaceId, sessionId }),
      { code: "remote-access/denied" },
    );
    await assert.rejects(invoke("create", { workspaceId, sessionId: 100 }), {
      code: "gateway/input-invalid",
    });
    assert.equal(ctx.agents.get(sessionId), undefined);
    assert.deepEqual(await invoke("list", {}), { items: [] });
    assert.equal(
      (await invoke("create", { workspaceId, sessionId })).sessionId,
      sessionId,
    );
    assert.equal(
      (await invoke("rename", { sessionId, title: "  试验  会话 " })).title,
      "试验 会话",
    );
    const catalog = await ctx.typertGateway.invoke({
      peer: ctx.connection.browserPeer,
      namespace: "skills",
      method: "list",
      args: { request: { sessionId } },
    });
    assert.deepEqual(catalog.skills, []);
    await assert.rejects(gateway(host, guest).invoke("state", { sessionId }), {
      code: "remote-access/denied",
    });
    assert.equal((await invoke("list", {})).items[0].sessionId, sessionId);
  } finally {
    await guest.dispose();
  }
});

test(
  "DSH Session Controller 订阅增量、控制基线、重建后被动回放与按游标分页",
  { timeout: 5000 },
  async (t) => {
    const f = fixture(t);
    const first = await f.restart();
    const open = await first.openSession(summary);
    const sessionId = summary.id;
    const address = { kind: "session", sessionId };
    const { stream } = gateway(first);
    prompt(open.session, "one", "第一条");
    const follow = await stream("follow", { address, assistantStream: true });
    const control = await stream("control");
    try {
      const { value: initial } = await follow.next();
      assert.equal(initial.type, "snapshot");
      assert.equal(initial.header.id, sessionId);
      assert.equal(initial.projections.asOfSeq, initial.cursor);
      assert.equal(initial.assistantStream.revision, 0);
      const { value: baseline } = await control.next();
      assert.equal(baseline.type, "baseline");
      assert.equal(
        baseline.value.projections[sessionId].asOfSeq,
        initial.cursor,
      );
      prompt(open.session, "two", "第二条");
      const { value: entry } = await follow.next();
      assert.equal(entry.type, "event");
      assert.equal(entry.event.seq, initial.cursor + 1);
      assert.equal(entry.event.data.id, "two");
    } finally {
      await follow.return();
      await control.return();
    }
    prompt(open.session, "three", "第三条");
    await open.close();
    const cold = await f.restart();
    const rpc = gateway(cold);
    const again = await rpc.stream("follow", { address, maxMessages: 1 });
    try {
      const { value: snapshot } = await again.next();
      assert.equal(snapshot.hasMore, true);
      assert.equal(snapshot.records.at(-1).event.data.id, "three");
      const page = await rpc.invoke("events", {
        address,
        throughSeq: snapshot.cursor,
        beforeSeq: snapshot.records[0].event.seq,
        maxMessages: 2,
      });
      assert.equal(page.cursor, snapshot.cursor);
      assert.deepEqual(
        page.records
          .filter((r) => r.event.type === "user/message")
          .map((r) => r.event.data.id),
        ["one", "two"],
      );
      assert.equal(page.hasMore, false);
      assert.equal((await rpc.invoke("state", { sessionId })).active, false);
      assert.equal(
        (await rpc.invoke("list", {})).items[0].agentAvailable,
        false,
      );
      assert.equal(cold.ctx.agents.get(sessionId), undefined);
    } finally {
      await again.return();
    }
  },
);

test("恢复队列仅移除同会话确认终止的请求，未知请求保持原样", async (t) => {
  const f = fixture(t);
  const first = await f.restart();
  const seed = await first.openSession(summary);
  const message = {
    role: "user",
    source: { kind: "user" },
    content: [{ type: "text", text: "待处理" }],
  };
  seed.agent.send({ ...message, id: "old" }, "next-turn", false);
  seed.agent.send(
    { ...message, id: "generated", source: { kind: "user", rpcId: "rpc" } },
    "next-step",
    false,
  );
  const header = { ...seed.session.header, id: "child" };
  const events = structuredClone(seed.session.snapshotEvents());
  await seed.close();
  const writer = await first.ctx.sessionPersistence.create(header);
  await writer.append(events);
  await writer.close();
  const session = { ...summary, id: header.id };
  const insert = (id, owner, state) =>
    f.storage.kv.put("chat:last:" + owner.id, {
      id,
      state,
      failed: [],
      unread: false,
      startedAt: 0,
    });
  insert("old", session, "interrupted");
  f.storage.kv.put("chat:draft:old", {
    sessionId: session.id,
    state: "interrupted",
  });
  const host = await f.restart();
  const blocked = () =>
    assert.rejects(
      host.openSession(session),
      (err) => err.code === "pending_input",
    );
  await blocked();
  insert("rpc", summary, "complete");
  await blocked();
  insert("rpc", session, "running");
  await blocked();
  const restored = await host.ctx.sessionData.open(header.id, { mode: "read" });
  assert.deepEqual(
    restored.snapshotEvents().filter((e) => e.type === "agent/inbox/spliced"),
    events.filter((e) => e.type === "agent/inbox/spliced"),
  );
  await restored.close();
  insert("rpc", session, "complete");
  async function verifyEmpty(host) {
    const opened = await host.openSession(session);
    assert.equal(
      opened.agent.inbox.nextStep.length + opened.agent.inbox.nextTurn.length,
      0,
    );
    await opened.close();
  }
  await verifyEmpty(host);
  const fresh = await f.restart();
  await verifyEmpty(fresh);
  const log = await fresh.ctx.sessionData.open(header.id, { mode: "read" });
  const splices = (events) =>
    events.filter((e) => e.type === "agent/inbox/spliced");
  assert.equal(
    splices(log.snapshotEvents()).length,
    splices(events).length + 2,
  );
  await log.close();

  const next = await fresh.openSession(session);
  let calls = 0;
  try {
    next.agent.ctx.on(
      "llm/stream",
      async function* () {
        calls++;
        yield {
          type: "block-end",
          index: 0,
          block: { type: "text", text: "完成" },
        };
        yield { type: "finish", reason: { kind: "stop" } };
      },
      { global: true },
    );
    next.agent.model.select({
      provider: session.providerId,
      model: session.model,
    });
    next.agent.followup({ ...message, id: "new" });
    await next.agent.whenIdle();
    assert.equal(calls, 1);
    const saved = next.session.snapshotEvents();
    assert.deepEqual(
      saved.filter((e) => e.type === "user/message").map((e) => e.data.id),
      ["new"],
    );
    assert.equal(saved.filter((e) => e.type === "assistant/message").length, 1);
    assert.equal(saved.at(-1).data.reason.kind, "completed");
  } finally {
    await next.close();
  }
});

test("原件迁移先校验 R2 再释放旧分块，校验失败仍能读取旧数据", async (t) => {
  const f = fixture(t);
  const host = await f.restart();
  const io = host.uploads.io;
  f.db.exec(
    "INSERT INTO dsh_objects VALUES('legacy','sha256:legacy',3); INSERT INTO dsh_chunks VALUES('legacy',0,X'010203'); INSERT INTO dsh_attachment_refs VALUES('parent','sha256:legacy')",
  );
  const expected = new Uint8Array([1, 2, 3]);
  assert.deepEqual(await io.read("legacy"), expected);
  const put = f.objects.set.bind(f.objects);
  f.objects.set = (key) => put(key, new Uint8Array(3));
  await assert.rejects(io.maintain(), /校验失败/);
  assert.deepEqual(await io.read("legacy"), expected);
  f.objects.set = put;
  await io.maintain();
  assert.equal(f.db.prepare("SELECT count(*) n FROM dsh_chunks").get().n, 0);
  const next = await f.restart();
  assert.deepEqual(await next.uploads.io.read("legacy"), expected);
  next.uploads.io.remove("parent");
  f.db.exec("UPDATE dsh_r2_gc SET due=0");
  await next.uploads.io.sweep();
  assert.equal(f.objects.size, 0);
});
