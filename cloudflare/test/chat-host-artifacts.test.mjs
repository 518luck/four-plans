import assert from "node:assert/strict";
import { test } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { fixture, origin } from "./fixture.mjs";

const host = "http://host.test:4900";
const sessionA = "a".repeat(24);
const sessionB = "b".repeat(24);
const base = (session = sessionA) =>
  `/api/chat/sessions/${session}/host-artifacts`;
const hostHeaders = (f) => ({
  Cookie: `${f.cookie}; oa_session=host-session`,
});

async function addSession(f, id = sessionA, user = 1) {
  await f.db
    .prepare(
      `INSERT INTO ai_chat_sessions(id, title, provider_id, model, space, user_id, created_at, updated_at)
       VALUES (?, '示例', 'fixture', 'chat-model', 'chat', ?, '2026', '2026')`,
    )
    .bind(id, user)
    .run();
}

async function json(f, method, path, data, status = 200, headers = {}) {
  const response = await f.send(method, path, data, headers);
  if (response.status !== status)
    assert.fail(
      `${method} ${path} -> ${response.status}: ${await response.text()}`,
    );
  return status === 204 ? undefined : response.json();
}

function hostMock(options = {}) {
  const calls = [];
  let created = 0;
  let principal = options.principal ?? {
    kind: "user",
    id: "usr_fixture",
    name: "Owner",
  };
  let importMode = options.importMode ?? "ok";
  let archiveMode = options.archiveMode ?? "ok";
  const handler = async (request) => {
    const url = new URL(request.url);
    const headers = Object.fromEntries(request.headers);
    const body =
      request.method === "GET" || request.method === "HEAD"
        ? null
        : new Uint8Array(await request.arrayBuffer());
    calls.push({ url, method: request.method, headers, body });
    const hostSignedIn = headers.cookie?.includes("oa_session=host-session");
    const sso = Boolean(
      options.ssoSecret && headers["x-four-plans-sso"] === options.ssoSecret,
    );
    if (url.pathname === "/api/open-artifacts.auth.me") {
      const headersOut = new Headers({ "content-type": "application/json" });
      if (options.requireHostCookie && !hostSignedIn && !sso)
        return Response.json({ principal: { kind: "anonymous" } });
      if (sso && !hostSignedIn)
        headersOut.append(
          "set-cookie",
          "oa_session=host-session; Path=/; HttpOnly",
        );
      return new Response(JSON.stringify({ principal }), {
        headers: headersOut,
      });
    }
    if (url.pathname === "/api/open-artifacts.artifacts.import") {
      if (importMode === "login")
        return Response.json({ error: "sign in" }, { status: 401 });
      if (importMode === "down") throw new Error("host down");
      if (importMode === "failed")
        return Response.json({ error: "upstream exploded" }, { status: 500 });
      const files = unzipSync(body);
      const marker = JSON.parse(
        strFromU8(
          files["artifact/.artifact.json"] ?? files["Slides/.artifact.json"],
        ),
      );
      created += 1;
      return Response.json(
        {
          id: "art_" + String(created).padStart(24, "0"),
          title: marker.title,
          type: marker.type,
        },
        { status: 201 },
      );
    }
    if (url.pathname === "/api/open-artifacts.artifact.archive") {
      if (archiveMode === "large") {
        const media = new Uint8Array(16 * 1024 * 1024 + 7);
        media[0] = 1;
        media[8 * 1024 * 1024] = 2;
        media[media.length - 1] = 3;
        return new Response(
          zipSync({ "Slides/_blobs/large.bin": media }, { level: 0 }),
          {
            headers: { "content-type": "application/zip" },
          },
        );
      }
      if (archiveMode === "login")
        return Response.json({ error: "sign in" }, { status: 401 });
      if (archiveMode === "missing")
        return Response.json({ error: "no artifact" }, { status: 404 });
      if (archiveMode === "failed")
        return Response.json({ error: "archive exploded" }, { status: 500 });
      if (archiveMode === "not-zip")
        return new Response("<!doctype html>not a zip", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      const id = url.searchParams.get("id") ?? "";
      return new Response(
        zipSync(
          {
            "Slides/.artifact.json": strToU8(
              JSON.stringify({ type: "slides", id, release: null }),
            ),
            "Slides/project/deck.json": strToU8(
              JSON.stringify({ v: 5, title: "归档标题", order: [] }),
            ),
            "Slides/history/index.json": strToU8(
              JSON.stringify({ format: 1, next: 2, versions: [{ n: 1 }] }),
            ),
            "Slides/_blobs/0123456789abcdef0123456789abcdef.png":
              new Uint8Array([1, 2, 3, 4]),
            "Slides/comments.json": strToU8('{"v":1,"threads":[]}'),
          },
          { os: 3, attrs: 0o100644 << 16 },
        ),
        { status: 200, headers: { "content-type": "application/zip" } },
      );
    }
    if (url.pathname.startsWith("/a/"))
      return new Response("<!doctype html><title>Artifact</title>", {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": `frame-ancestors ${origin}`,
          "set-cookie": "oa_session=refreshed; Path=/; HttpOnly",
        },
      });
    if (url.pathname.startsWith("/auth/"))
      return new Response("sign in", { status: 200 });
    return Response.json({ echo: url.pathname, body: body?.length ?? 0 });
  };
  return {
    calls,
    handler,
    setPrincipal(value) {
      principal = value;
    },
    setImportMode(value) {
      importMode = value;
    },
    setArchiveMode(value) {
      archiveMode = value;
    },
  };
}

test("未配置 Host 时不暴露幻灯片服务，原页面路径仍回退静态资源", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await addSession(f);
  assert.deepEqual(await json(f, "GET", "/api/open-artifacts"), {
    configured: false,
    available: false,
    signedIn: false,
    user: null,
  });
  const create = await f.send("POST", base(), { type: "slides" });
  assert.equal(create.status, 503);
  assert.equal((await create.json()).code, "open_artifacts_unconfigured");
  const page = await f.send("GET", "/a/art_000000000000000000000001");
  assert.equal(page.status, 200);
  assert.equal(await page.text(), "frontend");
  const login = await f.send("GET", "/auth/sign-in");
  assert.equal(await login.text(), "frontend");
});

test("配置状态读取 Host 登录身份，未登录或不可用时如实报告", async (t) => {
  const mock = hostMock();
  const f = await fixture(t, {
    bindings: { OPEN_ARTIFACTS_ORIGIN: host },
    outboundService: (request) => mock.handler(request),
  });
  await f.setup();
  assert.deepEqual(await json(f, "GET", "/api/open-artifacts"), {
    configured: true,
    available: true,
    signedIn: true,
    user: "Owner",
  });
  const me = mock.calls.find(
    (call) => call.url.pathname === "/api/open-artifacts.auth.me",
  );
  assert.equal(me.url.origin, host);
  assert.equal(me.headers["x-forwarded-host"], "local.test");
  assert.equal(me.headers["x-forwarded-proto"], "https");
  assert.equal(me.headers.origin, origin);
  mock.setPrincipal({ kind: "anonymous" });
  assert.deepEqual(await json(f, "GET", "/api/open-artifacts"), {
    configured: true,
    available: true,
    signedIn: false,
    user: null,
  });
});

test("按门户用户通过 SSO 自动建立独立 Host 会话，并忽略浏览器里的其他 Host Cookie", async (t) => {
  const secret = "host-sso-secret-for-test-1234567890abcdef";
  const mock = hostMock({ ssoSecret: secret, requireHostCookie: true });
  const f = await fixture(t, {
    bindings: {
      OPEN_ARTIFACTS_ORIGIN: host,
      OPEN_ARTIFACTS_PUBLIC_ORIGIN: origin,
      OPEN_ARTIFACTS_SSO_SECRET: secret,
    },
    outboundService: (request) => mock.handler(request),
  });
  await f.setup();
  const status = await f.send("GET", "/api/open-artifacts");
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), {
    configured: true,
    available: true,
    signedIn: true,
    user: "Owner",
  });
  const me = mock.calls.find(
    (call) => call.url.pathname === "/api/open-artifacts.auth.me",
  );
  assert.equal(me.headers["x-four-plans-sso"], secret);
  assert.equal(me.headers["x-four-plans-user"], "portal-user-1");
  assert.equal(me.headers["x-four-plans-email"], "user-1@four-plans.local");
  assert.equal(decodeURIComponent(me.headers["x-four-plans-name"]), "测试空间");
  const page = await f.send(
    "GET",
    "/a/art_000000000000000000000001",
    undefined,
    { Cookie: f.cookie + "; oa_session=someone-else" },
  );
  assert.equal(page.status, 200);
  const pageCall = mock.calls
    .filter((call) => call.url.pathname.startsWith("/a/"))
    .at(-1);
  assert.match(pageCall.headers.cookie, /oa_session=host-session/);
  assert.doesNotMatch(pageCall.headers.cookie, /someone-else/);
  assert.equal(pageCall.headers["x-four-plans-sso"], secret);
});

test("同一会话创建多份幻灯片并按作品 ID 重开，标题更新互不覆盖，跨会话不可访问", async (t) => {
  const mock = hostMock();
  const f = await fixture(t, {
    bindings: { OPEN_ARTIFACTS_ORIGIN: host },
    outboundService: (request) => mock.handler(request),
  });
  await f.setup();
  await addSession(f, sessionA);
  await addSession(f, sessionB);

  const first = await json(
    f,
    "POST",
    base(sessionA),
    { type: "slides" },
    201,
    hostHeaders(f),
  );
  const second = await json(
    f,
    "POST",
    base(sessionA),
    { type: "slides", title: "自定义标题" },
    201,
    hostHeaders(f),
  );
  assert.equal(first.artifact.type, "slides");
  assert.equal(first.artifact.title, "未命名幻灯片");
  assert.equal(first.artifact.sessionId, sessionA);
  assert.equal(second.artifact.title, "自定义标题");
  assert.notEqual(first.artifact.artifactId, second.artifact.artifactId);
  assert.match(first.artifact.artifactId, /^art_[a-z0-9]{10,40}$/);

  const imports = mock.calls.filter(
    (call) => call.url.pathname === "/api/open-artifacts.artifacts.import",
  );
  assert.equal(imports.length, 2);
  for (const call of imports) {
    assert.equal(call.method, "POST");
    assert.equal(call.headers["content-type"], "application/zip");
    assert.equal(call.headers["x-forwarded-host"], "local.test");
    assert.equal(call.headers["x-forwarded-proto"], "https");
    assert.equal(call.headers.origin, origin);
    assert.doesNotMatch(call.headers.cookie, /four_plans_session=/);
    assert.match(call.headers.cookie, /oa_session=host-session/);
  }
  assert.deepEqual(
    JSON.parse(
      strFromU8(unzipSync(imports[0].body)["artifact/.artifact.json"]),
    ),
    { type: "slides", title: "未命名幻灯片" },
  );
  assert.deepEqual(
    JSON.parse(
      strFromU8(unzipSync(imports[1].body)["artifact/.artifact.json"]),
    ),
    { type: "slides", title: "自定义标题" },
  );

  const listed = await json(f, "GET", base(sessionA) + "?type=slides");
  assert.equal(listed.artifacts.length, 2);
  assert.deepEqual(
    new Set(listed.artifacts.map((item) => item.artifactId)),
    new Set([first.artifact.artifactId, second.artifact.artifactId]),
  );
  assert.equal(
    (await json(f, "GET", base(sessionA) + "?type=design")).artifacts.length,
    0,
  );

  await f.now("2026-10-13T02:00:00Z");
  const renamed = await json(
    f,
    "PATCH",
    base(sessionA) + "/" + first.artifact.artifactId,
    { title: "手改后的标题" },
    200,
  );
  assert.equal(renamed.artifact.title, "手改后的标题");
  assert.equal(renamed.artifact.updatedAt, "2026-10-13T02:00:00.000Z");
  const reopened = await json(
    f,
    "GET",
    base(sessionA) + "/" + first.artifact.artifactId,
  );
  assert.equal(reopened.artifact.title, "手改后的标题");
  const untouched = await json(
    f,
    "GET",
    base(sessionA) + "/" + second.artifact.artifactId,
  );
  assert.equal(untouched.artifact.title, "自定义标题");

  assert.deepEqual((await json(f, "GET", base(sessionB))).artifacts, []);
  await json(
    f,
    "GET",
    base(sessionB) + "/" + first.artifact.artifactId,
    undefined,
    404,
  );
  await json(
    f,
    "PATCH",
    base(sessionB) + "/" + first.artifact.artifactId,
    { title: "越权" },
    404,
  );
  assert.equal(
    (await json(f, "GET", base(sessionA) + "/" + first.artifact.artifactId))
      .artifact.title,
    "手改后的标题",
  );

  await addSession(f, "c".repeat(24), 2);
  await json(f, "GET", base("c".repeat(24)), undefined, 404);

  await f.db
    .prepare("DELETE FROM ai_chat_sessions WHERE id = ?")
    .bind(sessionA)
    .run();
  assert.equal(
    await f.db
      .prepare(
        "SELECT count(*) AS n FROM ai_chat_host_artifacts WHERE session_id = ?",
      )
      .bind(sessionA)
      .first("n"),
    0,
  );
});

test("公共关联结构保存设计与表格类型元数据，不改变 Host 文件归属", async (t) => {
  const mock = hostMock();
  const f = await fixture(t, {
    bindings: { OPEN_ARTIFACTS_ORIGIN: host },
    outboundService: (request) => mock.handler(request),
  });
  await f.setup();
  await addSession(f, sessionA);
  for (const type of ["design", "sheets"]) {
    const made = await json(
      f,
      "POST",
      base(sessionA),
      { type },
      201,
      hostHeaders(f),
    );
    assert.equal(made.artifact.type, type);
    const marker = JSON.parse(
      strFromU8(unzipSync(mock.calls.at(-1).body)["artifact/.artifact.json"]),
    );
    assert.equal(marker.type, type);
  }
  const all = await json(f, "GET", base(sessionA));
  assert.deepEqual(
    new Set(all.artifacts.map((item) => item.type)),
    new Set(["design", "sheets"]),
  );
  await json(f, "POST", base(sessionA), { type: "page" }, 400, hostHeaders(f));
  await json(
    f,
    "PATCH",
    base(sessionA) + "/art_000000000000000000000001",
    { title: "字".repeat(201) },
    400,
  );
});

test("Host 要求登录或不可用时创建失败且不写关联，旧库可应用新迁移", async (t) => {
  const mock = hostMock({ importMode: "login" });
  const f = await fixture(
    t,
    {
      bindings: { OPEN_ARTIFACTS_ORIGIN: host },
      outboundService: (request) => mock.handler(request),
    },
    73,
  );
  await f.setup();
  await addSession(f, sessionA);
  await f.migrateTo();
  const login = await f.send(
    "POST",
    base(sessionA),
    { type: "slides" },
    hostHeaders(f),
  );
  assert.equal(login.status, 401);
  assert.equal((await login.json()).code, "open_artifacts_login_required");
  mock.setImportMode("down");
  const down = await f.send(
    "POST",
    base(sessionA),
    { type: "slides" },
    hostHeaders(f),
  );
  assert.equal(down.status, 502);
  assert.equal((await down.json()).code, "open_artifacts_failed");
  mock.setImportMode("failed");
  const failed = await f.send(
    "POST",
    base(sessionA),
    { type: "slides" },
    hostHeaders(f),
  );
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).code, "open_artifacts_failed");
  assert.equal(
    await f.db
      .prepare("SELECT count(*) AS n FROM ai_chat_host_artifacts")
      .first("n"),
    0,
  );
});

test("同源代理只转发 Host 应用源路径并保留 Host 的 CSP、Cookie 与请求体", async (t) => {
  const mock = hostMock();
  const f = await fixture(t, {
    bindings: { OPEN_ARTIFACTS_ORIGIN: host },
    outboundService: (request) => mock.handler(request),
  });
  await f.setup();
  const anonymous = await f.send(
    "GET",
    "/a/art_000000000000000000000001",
    undefined,
    { Cookie: "oa_session=host-session" },
  );
  assert.equal(anonymous.status, 401);
  assert.equal(mock.calls.length, 0);
  const originalCookie = f.cookie;
  const page = await f.send(
    "GET",
    "/a/art_000000000000000000000001",
    undefined,
    {
      Cookie: `${f.cookie}; oa_session=host-session`,
      "Sec-Fetch-Site": "same-origin",
    },
  );
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Artifact/);
  assert.equal(
    page.headers.get("content-security-policy"),
    `frame-ancestors ${origin}`,
  );
  assert.match(page.headers.get("set-cookie"), /oa_session=refreshed/);
  const proxied = mock.calls.find((call) =>
    call.url.pathname.startsWith("/a/"),
  );
  assert.equal(proxied.url.origin, host);
  assert.equal(proxied.headers["x-forwarded-host"], "local.test");
  assert.equal(proxied.headers["x-forwarded-proto"], "https");
  assert.match(proxied.headers.cookie, /oa_session=host-session/);
  assert.equal(proxied.headers["sec-fetch-site"], "same-origin");

  assert.equal(proxied.headers.cookie, "oa_session=host-session");
  const write = await f.send(
    "POST",
    "/api/open-artifacts.artifacts.update",
    { id: "art_000000000000000000000001", title: "门户改名" },
    { Cookie: `${originalCookie}; oa_session=host-session` },
  );
  assert.equal(write.status, 200);
  const update = mock.calls.at(-1);
  assert.equal(update.url.pathname, "/api/open-artifacts.artifacts.update");
  assert.equal(update.method, "POST");
  assert.equal(
    JSON.parse(new TextDecoder().decode(update.body)).title,
    "门户改名",
  );
  assert.equal(update.headers.origin, origin);

  const health = await json(f, "GET", "/api/health");
  assert.deepEqual(health, { status: "ok" });
  assert.equal(
    mock.calls.some((call) => call.url.pathname === "/api/health"),
    false,
  );
  const asset = await f.send("GET", "/favicon.svg");
  assert.equal(await asset.text(), "frontend");
});

test("作品归档把 Host 官方导出原样存入私有 R2，独立于日常编辑，可按会话列出和下载", async (t) => {
  const mock = hostMock();
  const f = await fixture(t, {
    bindings: { OPEN_ARTIFACTS_ORIGIN: host },
    outboundService: (request) => mock.handler(request),
  });
  await f.setup();
  await addSession(f, sessionA);
  const bucket = await f.mf.getR2Bucket("FILES");
  const created = await json(
    f,
    "POST",
    base(sessionA),
    { type: "slides" },
    201,
    hostHeaders(f),
  );
  const artifactId = created.artifact.artifactId;
  const prefix = `open-artifacts/archives/${artifactId}/`;
  assert.equal((await bucket.list({ prefix })).objects.length, 0);

  await json(
    f,
    "PATCH",
    base(sessionA) + "/" + artifactId,
    { title: "编辑后的标题" },
    200,
  );
  assert.equal((await bucket.list({ prefix })).objects.length, 0);

  const archived = await json(
    f,
    "POST",
    base(sessionA) + "/" + artifactId + "/archive",
    undefined,
    201,
    hostHeaders(f),
  );
  assert.match(archived.archive.name, /^\d{8}T\d{9}Z-[0-9a-f-]{36}\.zip$/);
  assert.ok(archived.archive.size > 0);
  assert.equal(typeof archived.archive.etag, "string");
  assert.equal(typeof archived.archive.uploaded, "string");

  const exported = mock.calls.at(-1);
  assert.equal(exported.url.pathname, "/api/open-artifacts.artifact.archive");
  assert.equal(exported.url.searchParams.get("id"), artifactId);
  assert.equal(exported.method, "GET");
  assert.equal(exported.headers["x-forwarded-host"], "local.test");
  assert.equal(exported.headers["x-forwarded-proto"], "https");
  assert.equal(exported.headers.origin, origin);
  assert.doesNotMatch(exported.headers.cookie, /four_plans_session=/);
  assert.match(exported.headers.cookie, /oa_session=host-session/);

  const object = await bucket.get(prefix + archived.archive.name);
  assert.ok(object);
  const stored = new Uint8Array(await object.arrayBuffer());
  assert.equal(stored.byteLength, archived.archive.size);
  const files = unzipSync(stored);
  assert.deepEqual(JSON.parse(strFromU8(files["Slides/.artifact.json"])), {
    type: "slides",
    id: artifactId,
    release: null,
  });
  assert.equal(
    JSON.parse(strFromU8(files["Slides/project/deck.json"])).title,
    "归档标题",
  );
  assert.equal(
    JSON.parse(strFromU8(files["Slides/history/index.json"])).versions[0].n,
    1,
  );
  assert.deepEqual(
    Array.from(files["Slides/_blobs/0123456789abcdef0123456789abcdef.png"]),
    [1, 2, 3, 4],
  );
  assert.ok(files["Slides/comments.json"]);

  const restored = await json(
    f,
    "POST",
    base(sessionA) +
      "/" +
      artifactId +
      "/archives/" +
      archived.archive.name +
      "/restore",
    undefined,
    201,
    hostHeaders(f),
  );
  assert.notEqual(restored.artifact.artifactId, artifactId);
  assert.equal(restored.artifact.sessionId, sessionA);
  assert.deepEqual(mock.calls.at(-1).body, stored);
  await json(
    f,
    "POST",
    base(sessionB) +
      "/" +
      artifactId +
      "/archives/" +
      archived.archive.name +
      "/restore",
    undefined,
    404,
    hostHeaders(f),
  );
  const listed = await json(
    f,
    "GET",
    base(sessionA) + "/" + artifactId + "/archives",
  );
  assert.deepEqual(listed.archives, [archived.archive]);
  const download = await f.send(
    "GET",
    base(sessionA) + "/" + artifactId + "/archives/" + archived.archive.name,
  );
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("content-type"), "application/zip");
  assert.match(download.headers.get("content-disposition"), /^attachment;/);
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()), stored);
  await json(
    f,
    "GET",
    base(sessionA) + "/" + artifactId + "/archives/not-a-zip.txt",
    undefined,
    404,
  );

  await addSession(f, sessionB);
  await json(
    f,
    "GET",
    base(sessionB) + "/" + artifactId + "/archives",
    undefined,
    404,
  );
  await json(
    f,
    "POST",
    base(sessionB) + "/" + artifactId + "/archive",
    undefined,
    404,
  );
  await json(
    f,
    "GET",
    base(sessionB) + "/" + artifactId + "/archives/" + archived.archive.name,
    undefined,
    404,
  );
});

test("Host 未登录、未返回 zip 或归档失败时不写入 R2", async (t) => {
  const mock = hostMock();
  const f = await fixture(t, {
    bindings: { OPEN_ARTIFACTS_ORIGIN: host },
    outboundService: (request) => mock.handler(request),
  });
  await f.setup();
  await addSession(f, sessionA);
  const bucket = await f.mf.getR2Bucket("FILES");
  const created = await json(
    f,
    "POST",
    base(sessionA),
    { type: "slides" },
    201,
    hostHeaders(f),
  );
  const artifactId = created.artifact.artifactId;
  const path = base(sessionA) + "/" + artifactId + "/archive";

  mock.setArchiveMode("login");
  const login = await f.send("POST", path, undefined, hostHeaders(f));
  assert.equal(login.status, 401);
  assert.equal((await login.json()).code, "open_artifacts_login_required");

  mock.setArchiveMode("not-zip");
  const notZip = await f.send("POST", path, undefined, hostHeaders(f));
  assert.equal(notZip.status, 502);
  assert.equal((await notZip.json()).code, "host_artifact_archive_failed");

  mock.setArchiveMode("failed");
  const failed = await f.send("POST", path, undefined, hostHeaders(f));
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).code, "host_artifact_archive_failed");

  mock.setArchiveMode("missing");
  const missing = await f.send("POST", path, undefined, hostHeaders(f));
  assert.equal(missing.status, 404);

  assert.equal(
    (
      await bucket.list({
        prefix: `open-artifacts/archives/${artifactId}/`,
      })
    ).objects.length,
    0,
  );
});

test("大归档分片写入 R2 后能原样读回完整 ZIP", async (t) => {
  const mock = hostMock({ archiveMode: "large" });
  const f = await fixture(t, {
    bindings: { OPEN_ARTIFACTS_ORIGIN: host },
    outboundService: (request) => mock.handler(request),
  });
  await f.setup();
  await addSession(f, sessionA);
  const { artifact } = await json(
    f,
    "POST",
    base(sessionA),
    { type: "slides" },
    201,
    hostHeaders(f),
  );
  const path = base(sessionA) + "/" + artifact.artifactId;
  const { archive } = await json(
    f,
    "POST",
    path + "/archive",
    undefined,
    201,
    hostHeaders(f),
  );
  const download = await f.send("GET", path + "/archives/" + archive.name);
  assert.equal(download.status, 200);
  const zip = new Uint8Array(await download.arrayBuffer());
  assert.equal(zip.length, archive.size);
  const media = unzipSync(zip)["Slides/_blobs/large.bin"];
  assert.equal(media.length, 16 * 1024 * 1024 + 7);
  assert.deepEqual([media[0], media[8 * 1024 * 1024], media.at(-1)], [1, 2, 3]);
});
