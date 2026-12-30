import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { cp, readFile, readdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { unstable_splitSqlQuery as splitSqlQuery } from "wrangler";
export const origin = "https://local.test";
const migrationDir = new URL("../migrations/", import.meta.url);
const migrations = await Promise.all(
  (await readdir(migrationDir))
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => readFile(new URL(name, migrationDir), "utf8")),
);
const migrationStatements = migrations.map((sql) => splitSqlQuery(sql));
export async function applyMigration(db, sql) {
  const statements = splitSqlQuery(sql).map((statement) =>
    db.prepare(statement),
  );
  await db.batch(statements);
}
const workerDir = path.resolve(import.meta.dirname, "../.wrangler/test-worker");
export const workerModules = [
  { type: "ESModule", path: path.join(workerDir, "index.js") },
  ...(await readdir(workerDir))
    .filter(
      (file) =>
        file.endsWith(".wasm") ||
        (file.endsWith(".md") && file !== "README.md"),
    )
    .map((file) => ({
      type: file.endsWith(".wasm") ? "CompiledWasm" : "Text",
      path: path.join(workerDir, file),
    })),
];

function createOptions() {
  return {
    modules: workerModules,
    cf: false,
    compatibilityDate: "2026-10-01",
    compatibilityFlags: ["enable_request_signal"],
    durableObjects: { CHAT_RUNS: { className: "ChatRuns", useSQLite: true } },
    r2Buckets: ["FILES"],
    d1Databases: { DB: "fixture" },
    bindings: {
      BOOTSTRAP_TOKEN: "fixture-init-key",
      LOCAL_CHAT_KEEPALIVE: true,
      TEST_NOW: "2026-10-13T01:00:00Z",
      QUOTE_URL: "invalid-url",
    },
    serviceBindings: { ASSETS: () => new Response("frontend") },
  };
}

let templatePromise;
function templateDirectory() {
  templatePromise ??= (async () => {
    // 每个 Vitest worker 只构建一次已执行全部迁移的 D1 模板，之后按测试复制，
    // 避免为每个用例重放 70 个迁移。
    const dir = await mkdtemp(path.join(tmpdir(), "four-plans-template-"));
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
    try {
      const mf = new Miniflare(
        convertV4MiniflareOptions({
          ...createOptions(),
          resourcePersistencePath: dir,
        }),
      );
      try {
        const db = await mf.getD1Database("DB");
        await db.batch(
          migrationStatements.flat().map((statement) => db.prepare(statement)),
        );
      } finally {
        await mf.dispose();
      }
      return dir;
    } catch (error) {
      templatePromise = undefined;
      await rm(dir, { recursive: true, force: true });
      throw error;
    }
  })();
  return templatePromise;
}

export async function fixture(
  t,
  overrides = {},
  migrationCount = migrations.length,
) {
  const base = createOptions();
  const options = {
    ...base,
    ...overrides,
    bindings: { ...base.bindings, ...(overrides.bindings ?? {}) },
  };
  const exposedPersistence = overrides.resourcePersistencePath !== undefined;
  // 需要指定持久化目录或只迁移到旧版本时走原始迁移路径。
  const useTemplate =
    migrationCount === migrations.length && !exposedPersistence;
  const persist = exposedPersistence
    ? overrides.resourcePersistencePath
    : await mkdtemp(path.join(tmpdir(), "four-plans-d1-"));
  if (useTemplate) {
    const template = await templateDirectory();
    await cp(path.join(template, "d1"), path.join(persist, "d1"), {
      recursive: true,
    });
  }
  options.resourcePersistencePath = persist;
  const mf = new Miniflare(convertV4MiniflareOptions(options));
  t.onTestFinished(async () => {
    await mf.dispose();
    if (!exposedPersistence)
      await rm(persist, { recursive: true, force: true });
  });
  let db = await mf.getD1Database("DB");
  let applied = useTemplate ? migrations.length : 0;
  async function migrateTo(target = migrations.length) {
    if (target <= applied) return;
    for (let index = applied; index < target; index++) {
      await db.batch(
        migrationStatements[index].map((statement) => db.prepare(statement)),
      );
    }
    applied = target;
  }
  if (!useTemplate) await migrateTo(migrationCount);
  let cookie = "";
  const send = async (method, url, body, extraHeaders = {}) => {
    const response = await mf.dispatchFetch(origin + url, {
      method,
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        ...(cookie ? { Cookie: cookie } : {}),
        ...extraHeaders,
      },
      body: body instanceof Uint8Array ? body : JSON.stringify(body),
    });
    if (response.headers.get("Set-Cookie")?.startsWith("four_plans_session="))
      cookie = response.headers.get("Set-Cookie").split(";")[0];
    return response;
  };
  const setup = async () => {
    const r = await send("POST", "/api/setup", {
      username: "测试空间",
      password: "test-password-42",
      accessKey: "fixture-init-key",
    });
    assert.equal(r.status, 201, await r.clone().text());
    assert.match(r.headers.get("Set-Cookie"), /Secure/);
    assert.match(r.headers.get("Set-Cookie"), /HttpOnly/);
  };
  const now = async (value) => {
    options.bindings.TEST_NOW = value;
    await mf.setOptions(convertV4MiniflareOptions(options));
    db = await mf.getD1Database("DB");
  };
  const board = async (date = "2026-10-13") => {
    const r = await send("GET", "/api/board?date=" + date);
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const create = async (bucket, date, title, importance) => {
    const r = await send("POST", "/api/tasks", {
      bucket,
      date,
      title,
      importance,
    });
    assert.equal(r.status, 201, await r.clone().text());
    return r.json();
  };
  return {
    mf,
    get cookie() {
      return cookie;
    },
    migrateTo,
    get db() {
      return db;
    },
    send,
    setup,
    now,
    board,
    create,
  };
}
