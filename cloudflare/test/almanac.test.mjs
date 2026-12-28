import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker from "./node-worker.mjs";
import { fixture, applyMigration } from "./fixture.mjs";
import { almanacSource } from "../../shared/pmo.ts";
import { almanac } from "../src/almanacData.ts";
import { edition } from "../../web/test/almanac-edition.mjs";

const path = "/api/life-map/almanac";
const cron = "17 20 * * *";
const link = (year) => `<a href="./P${year}.pdf">《${year}年日历资料》</a>`;

// The Worker runtime supports Uint8Array.toBase64. Node 24 does not.
function pdfResponse(type = "application/pdf", status = 200) {
  const response = new Response("%PDF-1.7", {
    status,
    headers: { "Content-Type": type },
  });
  response.bytes = async () => ({ toBase64: () => btoa("%PDF-1.7") });
  return response;
}

test("a scheduled release is verified once and shared by independent sessions after an upgrade", async (t) => {
  const f = await fixture(
    t,
    {
      outboundService() {
        throw new Error("reads must not contact the observatory");
      },
    },
    52,
  );
  assert.equal((await f.send("GET", path)).status, 401);
  await f.setup();
  const personal = await f.send("POST", "/api/life-map/festivals", {
    date: "2028-03-01",
    name: "纪念日",
    yearly: false,
    scene: null,
    effect: null,
  });
  assert.equal(personal.status, 201, await personal.clone().text());
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0053_life_map_almanac.sql", import.meta.url),
      "utf8",
    ),
  );
  const load = async () => {
    const response = await f.send("GET", path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    return response.json();
  };
  const before = await load();
  assert.deepEqual(before, almanac);
  let html = link(2027);
  const calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    calls.push(String(url));
    if (String(url) === almanacSource) return new Response(html);
    return pdfResponse();
  });
  let parses = 0;
  const run = () =>
    worker.scheduled(
      { cron },
      {
        DB: f.db,
        PUBLIC_ORIGIN: "https://local.test",
        BROWSER: {
          async quickAction(action) {
            assert.equal(action, "content");
            parses++;
            // A leap year with the same verified January and February. Simulate a
            // future publication without inventing dates in the production table.
            return Response.json({
              success: true,
              result: '<body id="almanac">' + edition(1876, 2028) + "</body>",
            });
          },
        },
      },
    );
  await run();
  assert.deepEqual(calls, [almanacSource]);
  html += link(2028);
  await run();
  assert.equal(calls.at(-1), new URL("P2028.pdf", almanacSource).href);
  const updated = await load();
  assert.deepEqual(updated[2028], almanac[1876]);
  assert.equal(updated[2029].solar.length, 4);
  await run();
  assert.equal(parses, 1);
  assert.equal(calls.length, 4);
  const login = await f.send("POST", "/api/login", {
    username: "测试空间",
    password: "test-password-42",
  });
  assert.equal(login.status, 200, await login.clone().text());
  assert.deepEqual(await load(), updated);
  assert.equal(
    (await (await f.send("GET", "/api/life-map")).json()).festivals[0].name,
    "纪念日",
  );
  html = "";
  await assert.rejects(run);
  assert.deepEqual(await load(), updated);
});

test("reject missing editions, redirects, wrong formats and inconsistent PDFs without writing dates", async (t) => {
  const f = await fixture(t);
  await f.setup();
  let html = link(2028),
    type = "application/pdf",
    status = 200;
  const calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    calls.push(String(url));
    assert.equal(options.redirect, "manual");
    if (String(url) === almanacSource) return new Response(html);
    return pdfResponse(type, status);
  });
  const run = () =>
    worker.scheduled(
      { cron },
      {
        DB: f.db,
        PUBLIC_ORIGIN: "https://local.test",
        BROWSER: {
          quickAction: async () =>
            Response.json({
              result: '<body id="almanac">' + edition(1952, 2028) + "</body>",
            }),
        },
      },
    );
  for (html of [
    "",
    link(2029),
    link(2028).replace("./", "https://example.com/"),
  ])
    await assert.rejects(run);
  assert.deepEqual(calls, [almanacSource, almanacSource, almanacSource]);
  html = link(2028);
  status = 302;
  await assert.rejects(run, /下载历书失败/);
  type = "text/html";
  status = 200;
  await assert.rejects(run, /下载历书失败/);
  type = "application/pdf";
  await assert.rejects(run, /历书数据不符/);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) FROM life_map_almanac")
      .first("count(*)"),
    0,
  );
  assert.deepEqual(await (await f.send("GET", path)).json(), almanac);
});
