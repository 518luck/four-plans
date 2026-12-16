import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { healthNewsSource } from "../../shared/health.ts";
import { applyMigration, fixture } from "./fixture.mjs";

const path = "/api/health-reading/latest";
const article = (title, href = "./202610/t20261013_123.html") =>
  `<div class="weinei_left_con_line_text"><a href="${href}" title="${title}"><span>短标题...</span></a></div>`;
const html = (body) =>
  new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });

test("health news upgrades existing data, checks after Beijing midnight and reuses the scheduled result", async (t) => {
  const calls = [];
  const f = await fixture(
    t,
    {
      outboundService(request) {
        calls.push([request.url, request.headers.get("cookie")]);
        return html(
          article("睡眠与运动") +
            article("重复链接") +
            article("其他网站", "https://example.org/") +
            article("直播预告", "./202610/t20261013_777.html") +
            article("饮食习惯", "./202609/t20260930_222.html"),
        );
      },
    },
    58,
  );
  await f.setup();
  const board = await f.board();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0059_health_news.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(await f.board(), board);
  await f.now("2026-10-13T15:59:00Z");
  const response = await f.send("GET", path);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const snapshot = await response.json();
  assert.deepEqual(snapshot, {
    checkedOn: "2026-10-13",
    items: [
      {
        title: "睡眠与运动",
        date: "2026-10-13",
        url: healthNewsSource + "202610/t20261013_123.html",
      },
      {
        title: "饮食习惯",
        date: "2026-09-30",
        url: healthNewsSource + "202609/t20260930_222.html",
      },
    ],
  });
  assert.deepEqual(await (await f.send("GET", path)).json(), snapshot);
  assert.deepEqual(calls, [[healthNewsSource, null]]);
  await f.now("2026-10-13T16:05:00Z");
  const worker = await f.mf.getWorker();
  await worker.scheduled({ cron: "5 16 * * *" });
  assert.equal(
    await f.db
      .prepare("SELECT checked_on FROM health_news")
      .first("checked_on"),
    "2026-10-14",
  );
  assert.deepEqual(await (await f.send("GET", path)).json(), {
    ...snapshot,
    checkedOn: "2026-10-14",
  });
  assert.equal(calls.length, 2);
});

test("only authenticated readers can refresh, and failed refreshes preserve the last good list", async (t) => {
  let calls = 0;
  const f = await fixture(t, {
    outboundService() {
      calls++;
      if (calls === 1) return new Response(null, { status: 503 });
      if (calls === 2)
        return html(
          Array.from({ length: 8 }, (_, i) =>
            article("文章" + i, "./202610/t20261012_" + i + ".html"),
          ).join(""),
        );
      if (calls === 3) return html("<body>栏目改版</body>");
      return html(article("新内容"));
    },
  });
  assert.equal((await f.send("GET", path)).status, 401);
  assert.equal(calls, 0);
  await f.setup();
  const read = async () => (await f.send("GET", path)).json();
  assert.equal(await read(), null);
  const latest = await read();
  assert.equal(latest.items.length, 6);
  await f.now("2026-10-13T16:00:00Z");
  assert.deepEqual(await read(), latest);
  assert.equal((await read()).items[0].title, "新内容");
});
