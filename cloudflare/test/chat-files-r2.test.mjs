import { test } from "vitest";
import assert from "node:assert/strict";
import { zipSync } from "fflate";
import { fixture } from "./fixture.mjs";

const session = "a".repeat(24);
const message = "b".repeat(24);
const doc = "c".repeat(24);
const path = "d".repeat(16);
const base = "/api/chat/sessions/" + session;
const url = base + "/docs/" + doc;
const output = "/api/chat/artifacts/" + message + "/draft.pdf";

async function maintain(f) {
  const worker = await f.mf.getWorker();
  const result = await worker.scheduled({
    cron: "* * * * *",
    scheduledTime: Date.UTC(2026, 9, 13, 0, 0),
  });
  assert.equal(result.outcome, "ok");
}

async function oldSession(f) {
  await f.setup();
  await f.db
    .prepare(
      "INSERT INTO ai_chat_sessions(id,title,created_at,updated_at) VALUES(?,'旧会话','2026','2026')",
    )
    .bind(session)
    .run();
}

test("从 0069 升级后，旧附件、快照、技能文件和交付文件均经校验转入 R2", async (t) => {
  const f = await fixture(t, {}, 69);
  await oldSession(f);
  const db = f.db;
  await db
    .prepare(
      "INSERT INTO ai_chat_messages(id,session_id,role,content,created_at) VALUES(?,?,'assistant','内容','2026')",
    )
    .bind(message, session)
    .run();
  await db
    .prepare("INSERT INTO ai_chat_artifacts VALUES(?,'draft.pdf',X'0001FF')")
    .bind(message)
    .run();
  await f.migrateTo(72);
  await db.batch([
    db.prepare("UPDATE ai_chat_artifacts SET data=X'0203FE'"),
    db
      .prepare(
        "INSERT INTO ai_chat_attachments(path,message_id,name,lines,size,content,pages) VALUES(?,?,'旧.pdf',1,2,'正文',1)",
      )
      .bind(path, message),
    db
      .prepare(
        "INSERT INTO ai_chat_attachment_images VALUES(?,1,'image/png','AwQ=')",
      )
      .bind(path),
    db
      .prepare("INSERT INTO ai_chat_docs VALUES(?,?,'标题','AAA=',1,'2026')")
      .bind(doc, session),
    db.prepare("UPDATE ai_chat_docs SET data='AQI=',revision=2"),
    db
      .prepare("INSERT INTO ai_chat_doc_images VALUES(?,?,'image/png','BQY=')")
      .bind(doc, path),
    db.prepare(
      "INSERT INTO ai_chat_skills(name,description,markdown) VALUES('sample','样例','技能')",
    ),
    db.prepare(
      "INSERT INTO ai_chat_skill_files VALUES(1,'sample','files/a.png','Bwg=')",
    ),
  ]);
  await f.migrateTo();
  const bucket = await f.mf.getR2Bucket("FILES");
  async function verify() {
    assert.equal((await (await f.send("GET", url)).json()).data, "AQI=");
    assert.equal(
      (await (await f.send("GET", base + "/attachments/" + path)).json()).text,
      "正文",
    );
    for (const [link, bytes] of [
      [output, [2, 3, 254]],
      [url + "/images/" + path, [5, 6]],
      [base + "/attachments/" + path + "/pages/1", [3, 4]],
    ]) {
      const response = await f.send("GET", link);
      assert.equal(response.status, 200, link);
      assert.deepEqual(
        [...new Uint8Array(await response.arrayBuffer())],
        bytes,
      );
    }
  }
  await verify();
  await maintain(f);
  await verify();
  for (const table of [
    "attachments",
    "attachment_images",
    "docs",
    "doc_versions",
    "doc_images",
    "artifacts",
    "skill_files",
  ]) {
    const col =
      table === "attachments"
        ? "content"
        : table === "skill_files"
          ? "base64"
          : "data";
    const row = await db
      .prepare(`SELECT object_key,length(${col}) AS len FROM ai_chat_${table}`)
      .first();
    assert.equal(row.len, 0, table);
    assert.ok(await bucket.head(row.object_key));
  }
  assert.equal(
    await db
      .prepare("SELECT byte_size FROM ai_chat_artifacts")
      .first("byte_size"),
    3,
  );
  await maintain(f);
  assert.equal((await bucket.list()).objects.length, 7);
  assert.equal((await f.send("DELETE", base)).status, 204);
  await maintain(f);
  const files = (await bucket.list()).objects;
  assert.equal(files.length, 1);
  assert.match(files[0].key, /^skill_files\//);
});

test("文档只存 R2，版本冲突产生的未引用对象到期回收，当前版本和历史仍可读", async (t) => {
  const f = await fixture(t);
  await oldSession(f);
  const bucket = await f.mf.getR2Bucket("FILES");
  const before = { title: "初稿", data: "AAA=" };
  const { id } = await (await f.send("POST", base + "/docs", before)).json();
  const link = base + "/docs/" + id;
  const update = { title: "新版", data: "AQI=", revision: 1 };
  assert.equal((await f.send("PUT", link, update)).status, 200);
  assert.equal((await f.send("PUT", link, update)).status, 409);
  const row = await f.db
    .prepare("SELECT data,object_key FROM ai_chat_docs")
    .first();
  assert.equal(row.data, "");
  assert.deepEqual(
    [...new Uint8Array(await (await bucket.get(row.object_key)).arrayBuffer())],
    [1, 2],
  );
  assert.equal((await bucket.list()).objects.length, 3);
  await f.db.prepare("UPDATE chat_file_gc SET due=0").run();
  await maintain(f);
  assert.equal((await bucket.list()).objects.length, 2);
  assert.equal((await (await f.send("GET", link)).json()).data, update.data);
  assert.equal(
    (await (await f.send("GET", link + "/versions/1")).json()).data,
    before.data,
  );
});

test("删除交付文件版本表后回收版本对象，再次保存只覆盖当前文件", async (t) => {
  const f = await fixture(t, {}, 78);
  await oldSession(f);
  const bucket = await f.mf.getR2Bucket("FILES");
  const doc = "draft.docx";
  const link = "/api/chat/artifacts/" + message + "/" + doc;
  await f.db
    .prepare(
      "INSERT INTO ai_chat_messages(id,session_id,role,content,created_at) VALUES(?,?,'assistant','内容','2026')",
    )
    .bind(message, session)
    .run();
  await bucket.put("artifacts/current", new Uint8Array([1, 2, 3]));
  await bucket.put("artifacts/previous", new Uint8Array([0, 1]));
  await f.db
    .prepare(
      "INSERT INTO ai_chat_artifacts(message_id,name,data,object_key,byte_size,revision) VALUES(?,?,X'',?,?,2)",
    )
    .bind(message, doc, "artifacts/current", 3)
    .run();
  await f.db
    .prepare(
      "INSERT INTO ai_chat_artifact_versions(message_id,name,data,object_key) VALUES(?,?,X'',?)",
    )
    .bind(message, doc, "artifacts/previous")
    .run();
  await f.migrateTo();
  assert.equal(
    await f.db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type='table' AND name='ai_chat_artifact_versions'",
      )
      .first("name"),
    null,
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type='trigger' AND name='chat_artifact_version'",
      )
      .first("name"),
    null,
  );
  assert.equal(
    await f.db
      .prepare("SELECT due FROM chat_file_gc WHERE object_key='artifacts/previous'")
      .first("due"),
    0,
  );
  await maintain(f);
  assert.equal(await bucket.head("artifacts/previous"), null);
  assert.ok(await bucket.head("artifacts/current"));
  assert.equal((await f.send("GET", link + "/versions")).status, 404);
  assert.equal((await f.send("GET", link + "/versions/1")).status, 404);

  const bytes = zipSync({
    "[Content_Types].xml": Buffer.from("<Types/>"),
    "word/document.xml": Buffer.from("<root>新版</root>"),
  });
  assert.equal((await f.send("PUT", link, bytes)).status, 204);
  const row = await f.db
    .prepare(
      "SELECT object_key,revision,byte_size FROM ai_chat_artifacts WHERE message_id=? AND name=?",
    )
    .bind(message, doc)
    .first();
  assert.notEqual(row.object_key, "artifacts/current");
  assert.equal(row.revision, 3);
  assert.equal(row.byte_size, bytes.length);
  assert.equal(
    await f.db
      .prepare("SELECT due FROM chat_file_gc WHERE object_key='artifacts/current'")
      .first("due"),
    0,
  );
  await maintain(f);
  assert.equal(await bucket.head("artifacts/current"), null);
  assert.ok(await bucket.head(row.object_key));
  assert.equal((await f.send("GET", link + "/versions/1")).status, 404);
});
