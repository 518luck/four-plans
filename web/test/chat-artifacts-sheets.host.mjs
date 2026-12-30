#!/usr/bin/env node
/**
 * 原生 Sheets 的独立验收脚本。
 *
 * 在一个临时数据目录和空闲端口上启动固定版本 27d0435 的真实 Open Artifacts
 * Host（进程内，不启动浏览器，也不碰本机正在运行的服务），通过上游真实
 * 协议依次验证：
 *
 * 1. Host 导入空白表格归档新建原生 Sheet；
 * 2. 打开页面后 readSheets 得到 Sheet1；
 * 3. 写入两个数和 =SUM(A1:B1)，读取求和结果；
 * 4. 改值后公式自动重算；
 * 5. 停掉 Host 并用同一数据目录重开，revision、单元格和公式结果仍在；
 * 6. 用过期 base 提交更新被 baseIsNotTheRevision 拒绝且不落盘；
 * 7. export action 产出可解析的 XLSX，含公式与缓存值。
 *
 * 用法：
 *   node web/test/chat-artifacts-sheets.host.mjs [上游源码目录]
 *
 * 上游源码目录也可以由 OPEN_ARTIFACTS_SOURCE 指定，默认查找
 * `.cache/open-artifacts-host/<commit>`（scripts/open-artifacts-host.mjs setup 的产物）。
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { CHAT_HOST_ARTIFACT_DEFAULT_TITLES } from "../../shared/chatHostArtifacts.ts";
import pin from "../../open-artifacts-host.lock.json" with { type: "json" };

const root = fileURLToPath(new URL("../../", import.meta.url));
const OWNER_KEY = "owner-key-for-sheets-acceptance-0123456789";
const SIGNING_KEY = "e".repeat(40);

function upstreamSource() {
  const candidates = [
    process.argv[2],
    process.env.OPEN_ARTIFACTS_SOURCE,
    join(root, ".cache", "open-artifacts-host", pin.commit),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const source = resolve(candidate);
    const ready =
      existsSync(join(source, "packages/host/src/node/host.ts")) &&
      existsSync(join(source, "artifact-types/sheets/artifact-type.json")) &&
      existsSync(join(source, "node_modules"));
    if (ready) return source;
  }
  throw new Error(
    "找不到已安装依赖的 Open Artifacts 上游源码。请指定上游源码目录，或先运行 node scripts/open-artifacts-host.mjs setup。",
  );
}

async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  return port;
}

async function main() {
  const source = upstreamSource();
  const { startHost } = await import(
    pathToFileURL(join(source, "packages/host/src/node/host.ts")).href
  );
  const { parseConfig } = await import(
    pathToFileURL(join(source, "packages/host/src/core/config.ts")).href
  );
  const { parseNodeEnv } = await import(
    pathToFileURL(join(source, "packages/host/src/node/env.ts")).href
  );

  const dir = await mkdtemp(join(tmpdir(), "four-plans-sheets-acceptance-"));
  const assets = join(dir, "assets");
  await mkdir(join(assets, "editors", "sheets"), { recursive: true });
  await mkdir(join(assets, "shell"), { recursive: true });
  // 只给 Host 提供占位外壳和编辑器文件；验收走的是真实 type-server 与表格引擎。
  await writeFile(
    join(assets, "editors", "sheets", "index.html"),
    "<!doctype html><title>sheets</title>",
  );
  await writeFile(
    join(assets, "shell", "index.html"),
    "<!doctype html><title>shell</title>",
  );
  await writeFile(join(assets, "support.js"), "/* runtime */");
  const uiDir = join(dir, "ui");
  await mkdir(join(uiDir, "shell"), { recursive: true });
  await mkdir(join(uiDir, "home"), { recursive: true });
  await writeFile(
    join(uiDir, "shell", "index.html"),
    "<!doctype html><script>window.boot=/*__OPEN_ARTIFACTS_BOOT__*/null;</script>",
  );
  await writeFile(
    join(uiDir, "home", "index.html"),
    "<!doctype html><script>window.home=/*__OPEN_ARTIFACTS_HOME__*/null;</script>",
  );

  const dataDir = join(dir, "data");
  let host = null;

  async function bootHost() {
    const port = await freePort();
    const app = `http://localhost:${port}`;
    const config = parseConfig({
      OA_APP_ORIGIN: app,
      OA_CONTENT_ORIGIN: `http://{id}.content.localhost:${port}`,
      OA_SIGNING_KEYS: SIGNING_KEY,
      OA_OWNER_KEY: OWNER_KEY,
    });
    const env = parseNodeEnv({
      OA_DATA_DIR: dataDir,
      OA_PORT: String(port),
      OA_BIND: "127.0.0.1",
      OA_ASSETS_DIR: assets,
    });
    const running = await startHost({
      config,
      env,
      uiDir,
      pages: false,
      log: () => {},
    });
    const call = (method, path, headers = {}, body) => {
      const target = new URL(app + path);
      return new Promise((resolveCall, rejectCall) => {
        const req = request(
          {
            host: "127.0.0.1",
            port,
            method,
            path: target.pathname + target.search,
            headers: { host: target.host, ...headers },
          },
          (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolveCall({
                status: res.statusCode ?? 0,
                headers: res.headers,
                body: Buffer.concat(chunks).toString("utf8"),
              }),
            );
          },
        );
        req.on("error", rejectCall);
        req.end(body);
      });
    };
    return { host: running, port, app, call };
  }

  try {
    const first = await bootHost();
    host = first.host;

    // 1. 以 Owner 登录，按 01 的共享入口同样的方式导入空白 Sheets 归档。
    const signIn = await first.call(
      "POST",
      "/auth/owner-key",
      {
        origin: first.app,
        "content-type": "application/x-www-form-urlencoded",
      },
      new URLSearchParams({ key: OWNER_KEY, return_to: "/" }).toString(),
    );
    assert.equal(signIn.status, 303, "owner key sign-in should redirect");
    const cookie = (signIn.headers["set-cookie"] ?? [])
      .map((line) => line.split(";")[0])
      .join("; ");
    assert.match(cookie, /^oa_session=/);

    const archive = zipSync(
      {
        "artifact/.artifact.json": strToU8(
          JSON.stringify({ type: "sheets", title: "验收表格" }),
        ),
      },
      // Host 的归档导入要求 Unix 普通文件属性。
      { os: 3, attrs: 0o100644 << 16 },
    );
    const imported = await first.call(
      "POST",
      "/api/open-artifacts.artifacts.import",
      {
        origin: first.app,
        cookie,
        "content-type": "application/zip",
      },
      Buffer.from(archive),
    );
    assert.equal(imported.status, 201, imported.body);
    const view = JSON.parse(imported.body);
    assert.equal(view.type, "sheets");
    assert.equal(view.title, "验收表格");
    assert.match(view.id, /^art_[a-z0-9]{10,40}$/);
    const id = view.id;

    // 新建后打开编辑器页面（真实流程会请求这一地址），触发上游 type-server 建表。
    const boot = JSON.parse(
      (
        await first.call("GET", `/api/open-artifacts.artifacts.boot?id=${id}`, {
          cookie,
        })
      ).body,
    );
    assert.ok(boot.pageUrl, "boot should give the page URL");
    const pageTarget = new URL(boot.pageUrl);
    const page = await new Promise((resolvePage, rejectPage) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: first.port,
          method: "GET",
          path: pageTarget.pathname + pageTarget.search,
          headers: { host: pageTarget.host },
        },
        (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () =>
            resolvePage({
              status: res.statusCode ?? 0,
              body: Buffer.concat(chunks).toString("utf8"),
            }),
          );
        },
      );
      req.on("error", rejectPage);
      req.end();
    });
    assert.equal(page.status, 200, "opening the Sheet page should scaffold it");

    const read = (payload) => host.rooms.action(id, "read", { payload });
    const update = (payload) => host.rooms.action(id, "update", { payload });

    // 2. 新表只有 Sheet1，revision 从 1 开始。
    const initial = await read({ kind: "readSheets" });
    assert.equal(initial.revision, 1);
    assert.deepEqual(
      initial.sheets.map((sheet) => sheet.name),
      ["Sheet1"],
    );

    // 3. 两个数求和。
    const wrote = await update({
      kind: "applyEdits",
      base: initial.revision,
      edits: [
        {
          kind: "writeCells",
          sheet: "Sheet1",
          topLeft: "A1",
          rows: [[2, 3, "=SUM(A1:B1)"]],
        },
      ],
    });
    assert.equal(wrote.revision, 2);
    const summed = await read({
      kind: "readCells",
      sheet: "Sheet1",
      range: "A1:C1",
    });
    assert.equal(summed.rows["1"][0], 2);
    assert.equal(summed.rows["1"][1], 3);
    assert.deepEqual(summed.rows["1"][2], {
      formula: "=SUM(A1:B1)",
      value: 5,
    });

    // 4. 改 A1 后公式重算为 13，C1 未被重写。
    const changed = await update({
      kind: "applyEdits",
      base: wrote.revision,
      edits: [
        {
          kind: "writeCells",
          sheet: "Sheet1",
          topLeft: "A1",
          rows: [[10, 3]],
        },
      ],
    });
    assert.equal(changed.revision, 3);
    const recalculated = await read({
      kind: "readCells",
      sheet: "Sheet1",
      range: "A1:C1",
    });
    assert.deepEqual(recalculated.rows["1"], [
      10,
      3,
      { formula: "=SUM(A1:B1)", value: 13 },
    ]);

    // 5. 关闭（停掉 Host）后用同一数据目录重开，读取已保存的 revision 与结果。
    await host.stop();
    host = null;
    const second = await bootHost();
    host = second.host;

    const reopened = await second.host.rooms.action(id, "read", {
      payload: {
        kind: "readCells",
        sheet: "Sheet1",
        range: "A1:C1",
      },
    });
    assert.equal(reopened.revision, 3);
    assert.deepEqual(reopened.rows["1"], [
      10,
      3,
      { formula: "=SUM(A1:B1)", value: 13 },
    ]);
    const reopenedSheets = await second.host.rooms.action(id, "read", {
      payload: { kind: "readSheets" },
    });
    assert.equal(reopenedSheets.revision, 3);
    assert.deepEqual(
      reopenedSheets.sheets.map((sheet) => sheet.name),
      ["Sheet1"],
    );

    // 6. 过期 base 被拒绝，且没有任何编辑落盘。
    let stale = null;
    try {
      await second.host.rooms.action(id, "update", {
        payload: {
          kind: "applyEdits",
          base: 1,
          edits: [{ kind: "addSheet", name: "Late" }],
        },
      });
    } catch (error) {
      stale = error;
    }
    assert.ok(stale, "a stale base update must be refused");
    assert.equal(stale.code, "refused");
    assert.equal(stale.refusal, "baseIsNotTheRevision");
    const afterStale = await second.host.rooms.action(id, "read", {
      payload: { kind: "readSheets" },
    });
    assert.equal(afterStale.revision, 3);
    assert.deepEqual(
      afterStale.sheets.map((sheet) => sheet.name),
      ["Sheet1"],
    );

    // 7. 导出入口：actions 列出 export，调用后产出真实 XLSX（含公式与缓存值）。
    const actions = await (await second.host.rooms.internal("actions")).json();
    const exportAction = actions.actions.find(
      (action) => action.name === "export",
    );
    assert.ok(exportAction, "sheets must expose the export action");
    assert.match(exportAction.title, /Excel/);

    const exported = await second.host.rooms.action(id, "export", {});
    assert.ok(exported.file.endsWith(".xlsx"), exported.file);
    assert.equal((await stat(exported.file)).size, exported.bytes);
    const xlsx = unzipSync(new Uint8Array(await readFile(exported.file)));
    assert.ok(xlsx["xl/workbook.xml"], "xlsx should hold the workbook");
    assert.ok(
      xlsx["xl/worksheets/sheet1.xml"],
      "xlsx should hold the worksheet",
    );
    const workbookXml = strFromU8(xlsx["xl/workbook.xml"]);
    assert.match(workbookXml, /<sheet name="Sheet1"/);
    const sheetXml = strFromU8(xlsx["xl/worksheets/sheet1.xml"]);
    assert.match(sheetXml, /<c r="A1"><v>10<\/v><\/c>/);
    assert.match(sheetXml, /<c r="B1"><v>3<\/v><\/c>/);
    assert.match(sheetXml, /<c r="C1"><f>SUM\(A1:B1\)<\/f><v>13<\/v><\/c>/);

    process.stdout.write(
      `${JSON.stringify(
        {
          upstream: source,
          defaultTitle: CHAT_HOST_ARTIFACT_DEFAULT_TITLES.sheets,
          artifactId: id,
          title: view.title,
          sheetNames: reopenedSheets.sheets.map((sheet) => sheet.name),
          revision: reopened.revision,
          sum: summed.rows["1"][2],
          recalculated: recalculated.rows["1"][2],
          rowsAfterReopen: reopened.rows["1"],
          staleBaseRefusal: {
            code: stale.code,
            refusal: stale.refusal,
            message: stale.message,
          },
          export: {
            file: basename(exported.file),
            bytes: exported.bytes,
            entries: Object.keys(xlsx).sort(),
            formulaCell: sheetXml.match(/<c r="C1">.*?<\/c>/)?.[0] ?? null,
          },
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    if (host) await host.stop().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
}

await main();
