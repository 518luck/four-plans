import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { healthNewsSource } from "../../shared/health.ts";
import { applyMigration, fixture } from "./fixture.mjs";

const path = "/api/health-reading/latest";
const articles = "/api/health-reading/articles";
const link = (i) => "202610/t20261013_" + i + ".html";
const entry = (i, title, date = "2026-10-13", href = "./" + link(i)) =>
  `<div class="weinei_left_con_line_text"><a href="${href}" title="${title}"><span>短标题...</span></a></div>
  <div class="weinei_left_con_line_date"> ${date} </div>`;
const html = (body) =>
  new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
const list = (f, group, page = 0) =>
  f
    .send(
      "GET",
      articles + "?category=" + encodeURIComponent(group) + "&page=" + page,
    )
    .then((r) => r.json());
const latest = (f) => f.send("GET", path).then((r) => r.json());
const cron = async (f) =>
  (await f.mf.getWorker()).scheduled({ cron: "5 10,16 * * *" });
const body = `<meta name="ContentSource" content="示例医院">
<div id="zoom"><div class="TRS_UEDITOR"><p>第一段<strong>重点</strong></p>
<p>第二段<br>补充</p><img src="picture.jpg"></div></div><p>页尾</p>`;

test("upgrade preserves the previous snapshot, follows pagination and files every article once with the actual date", async (t) => {
  const calls = [];
  const f = await fixture(
    t,
    {
      outboundService(req) {
        calls.push([req.url, req.headers.get("cookie")]);
        if (req.url === healthNewsSource + "index_1.html")
          return html(
            entry(15, "体检指南", "2026-10-10") +
              entry(16, "较早文章", "2026-08-15"),
          );
        return html(
          Array.from({ length: 12 }, (_, i) => entry(i, "睡眠" + i)).join("") +
            entry(12, "焦虑时的情绪调节", "2026-10-12") +
            entry(13, "亲子沟通") +
            entry(14, "疫苗接种") +
            entry(14, "疫苗接种") +
            entry(17, "直播预告") +
            entry(18, "外部来源", "2026-10-12", "https://example.org/") +
            "<script>Pager({size:3, current:0})</script>",
        );
      },
    },
    59,
  );
  await f.setup();
  const board = await f.board();
  const old = {
    title: "人际关系",
    date: "2026-08-10",
    url: healthNewsSource + link(99),
  };
  await f.db
    .prepare("INSERT INTO health_news VALUES(1,?,?)")
    .bind(
      "2026-10-13",
      JSON.stringify([
        old,
        {
          title: "疫苗接种",
          date: "2026-10-13",
          url: healthNewsSource + link(14),
        },
      ]),
    )
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0060_health_articles.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(await f.board(), board);
  const news = await latest(f);
  assert.equal(news.items.length, 6);
  assert.deepEqual(news.counts, {
    身体健康: 12,
    心理健康: 1,
    社会健康: 2,
    生活保障: 2,
  });
  const first = await list(f, "身体健康"),
    second = await list(f, "身体健康", 1);
  assert.equal(first.length, 10);
  assert.equal(second.length, 2);
  assert.equal(new Set([...first, ...second].map((i) => i.id)).size, 12);
  assert.equal((await list(f, "心理健康"))[0].date, "2026-10-12");
  assert.equal((await list(f, "社会健康"))[1].url, old.url);
  assert.equal((await list(f, "生活保障"))[1].title, "体检指南");
  assert.deepEqual(await latest(f), news);
  assert.deepEqual(calls, [
    [healthNewsSource, null],
    [healthNewsSource + "index_1.html", null],
  ]);
});

test("scheduled batches archive text across Beijing evening and midnight, without deleting older articles or downloading them again", async (t) => {
  const calls = [];
  let version = 0;
  const f = await fixture(t, {
    outboundService(req) {
      calls.push(req.url);
      if (req.url === healthNewsSource)
        return html(
          version
            ? entry(44, "新增运动文章")
            : Array.from({ length: 23 }, (_, i) => entry(i, "运动" + i)).join(
                "",
              ),
        );
      return html(body);
    },
  });
  await f.setup();
  await f.now("2026-10-13T10:04:00Z");
  const news = await latest(f);
  assert.equal(news.checkedAt, "2026-10-13 18:04");
  const id = news.items[0].id;
  const read = () => f.send("GET", articles + "/" + id).then((r) => r.json());
  assert.deepEqual(await read(), {
    source: "示例医院",
    hasImages: true,
    paragraphs: ["第一段重点", "第二段\n补充"],
  });
  version++;
  await f.now("2026-10-13T10:05:00Z");
  await cron(f);
  const saved = () =>
    f.db
      .prepare(
        "SELECT count(*) AS n FROM health_articles WHERE content_json IS NOT NULL",
      )
      .first("n");
  assert.equal(await saved(), 21);
  assert.equal((await latest(f)).counts.身体健康, 24);
  await f.now("2026-10-13T16:05:00Z");
  await cron(f);
  assert.equal(await saved(), 24);
  assert.equal((await latest(f)).checkedAt, "2026-10-14 00:05");
  assert.equal((await read()).source, "示例医院");
  assert.equal(calls.filter((url) => url === healthNewsSource).length, 3);
  assert.equal(calls.length, 27);
});

test("login protects the archive and failed refreshes preserve saved articles for offline reading", async (t) => {
  let calls = 0;
  const f = await fixture(t, {
    outboundService(req) {
      calls++;
      if (calls === 1) return new Response(null, { status: 503 });
      if (req.url !== healthNewsSource) return html(body);
      if (calls === 2) return html(entry(1, "饮食搭配"));
      return html("<body>栏目改版</body>");
    },
  });
  for (const route of [path, articles, articles + "/1"])
    assert.equal((await f.send("GET", route)).status, 401);
  assert.equal(calls, 0);
  await f.setup();
  assert.equal((await f.send("GET", articles + "/99")).status, 404);
  assert.equal(
    (await f.send("GET", articles + "?category=x&page=-1")).status,
    400,
  );
  assert.deepEqual(await latest(f), { checkedAt: null, counts: {}, items: [] });
  await cron(f);
  const news = await latest(f);
  assert.equal(news.counts.身体健康, 1);
  await f.now("2026-10-13T16:00:00Z");
  assert.deepEqual(await latest(f), news);
  const response = await f.send("GET", articles + "/" + news.items[0].id);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await response.json()).source, "示例医院");
  assert.equal(calls, 4);
});
