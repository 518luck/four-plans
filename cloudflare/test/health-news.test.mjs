import assert from "node:assert/strict";
import { test } from "vitest";
import { healthNewsSource } from "../../shared/health.ts";
import { fixture } from "./fixture.mjs";

const path = "/api/health-reading/latest";
const articles = "/api/health-reading/articles";
const url = (id) => "/zh-hans/evidence/CD" + id + "_example";
const doi = (id) => "10.1002/14651858.CD" + id + ".pub2";
const html = (body) =>
  new Response(body, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
const page = (id, title = "运动与健康", identifier = doi(id)) =>
  html(`
<h1><span class="title">${title}</span></h1>
<div class="field-pls"><h3>关键信息</h3><p>中文简语概要</p>
<div class="related-content"><a>不相关</a></div><p>证据确定性低，无法判断效果。</p></div>
<div class="review-info"><time datetime="2026-09-09T12:00:00Z"></time></div>
<div class="citation"><div>Example. Cochrane Database of Systematic Reviews 2026. DOI: ${identifier}.</div></div>`);
function record(id, changes = {}) {
  return {
    source: "MED",
    doi: doi(id).toLowerCase(),
    title: "Example review",
    pmid: "99" + id,
    firstPublicationDate: "2026-09-09",
    journalInfo: {
      journal: { medlineAbbreviation: "Cochrane Database Syst Rev" },
    },
    pubTypeList: { pubType: ["Systematic Review"] },
    abstractText:
      "<h4>Search methods</h4>We searched databases.<h4>Main results</h4>We found two trials.<h4>Authors' conclusions</h4>Uncertain.",
    ...changes,
  };
}

function service(ids, reviews, records, calls = []) {
  return (req) => {
    calls.push(req.url);
    assert.equal(req.headers.get("cookie"), null);
    if (req.url === healthNewsSource)
      return html(
        '<ul class="reviews-list">' +
          ids.map((id) => `<li><a href="${url(id)}">研究</a></li>`).join("") +
          '<li><a href="https://example.org/spam">宣传稿</a></li></ul>',
      );
    const u = new URL(req.url);
    if (u.origin === "https://www.ebi.ac.uk") {
      assert.equal(u.pathname, "/europepmc/webservices/rest/search");
      return Response.json({ resultList: { result: records } });
    }
    assert.equal(u.origin, "https://www.cochrane.org");
    const id = u.pathname.match(/CD(\d+)/)?.[1];
    return ids.includes(id) ? reviews(id) : html("missing");
  };
}
const latest = (f) => f.send("GET", path).then((r) => r.json());
const list = (f, group, page = 0) =>
  f
    .send(
      "GET",
      articles + "?category=" + encodeURIComponent(group) + "&page=" + page,
    )
    .then((r) => r.json());
const cron = async (f) =>
  (await f.mf.getWorker()).scheduled({ cron: "5 10,16 * * *" });

test("article lookup never returns a different record when a large ID rounds down", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await f.db
    .prepare(
      `INSERT INTO health_reviews(id,review_id,url,title,published_on,category,content_json,verified_at)
     VALUES(9007199254740992,'review','https://local.test/article','标题','2026-10-13','身体健康','{}','2026-10-13')`,
    )
    .run();
  const response = await f.send("GET", articles + "/9007199254740993");
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "not_found");
});

test("migration removes old feeds and sync date, preserves personal data and archives only cross-checked summaries", async (t) => {
  const ids = ["100001", "100002", "100003", "100004"];
  const calls = [];
  const titles = ["运动", "亲子沟通", "抑郁", "预防跌倒"];
  const f = await fixture(
    t,
    {
      outboundService: service(
        ids,
        (id) => page(id, titles[ids.indexOf(id)]),
        ids.map((id) => record(id)),
        calls,
      ),
    },
    60,
  );
  await f.setup();
  const plan = await f.create("today", "2026-10-13", "旧计划");
  const saved = await f.send("POST", "/api/health-records", {
    kind: "water",
    date: "2026-10-13",
    time: "08:01",
    values: { amount: 250 },
  });
  assert.equal(saved.status, 204, await saved.clone().text());
  const before = await (
    await f.send("GET", "/api/health-records?end=2026-10-13")
  ).json();
  await f.db
    .prepare(
      "INSERT INTO health_articles(url,title,published_on,category,content_json) VALUES('https://wjw.beijing.gov.cn/example','医院稿','2026-10-12','身体健康','{}')",
    )
    .run();
  await f.db
    .prepare("INSERT INTO health_news_sync VALUES(1,'2026-10-13 09:00')")
    .run();
  await f.migrateTo();
  assert.equal(
    await f.db
      .prepare("SELECT name FROM sqlite_master WHERE name='health_articles'")
      .first(),
    null,
  );
  assert.equal((await f.send("GET", articles + "/1")).status, 404);
  assert.deepEqual((await f.board()).buckets.today, [
    { ...plan, completionDateEstimated: false },
  ]);
  assert.deepEqual(
    await (await f.send("GET", "/api/health-records?end=2026-10-13")).json(),
    before,
  );
  const news = await latest(f);
  assert.deepEqual(news.counts, {
    身体健康: 1,
    心理健康: 1,
    社会健康: 1,
    生活保障: 1,
  });
  const [item] = await list(f, "身体健康");
  assert.equal(item.title, "运动");
  assert.equal(item.doi, doi(ids[0]));
  assert.equal(news.items.find((row) => row.id === item.id).doi, item.doi);
  const n = calls.length;
  const content = await (await f.send("GET", articles + "/" + item.id)).json();
  assert.deepEqual(content.paragraphs, [
    "关键信息",
    "中文简语概要",
    "证据确定性低，无法判断效果。",
  ]);
  assert.equal(content.doi, doi(ids[0]));
  assert.equal(content.pmid, "99100001");
  assert.deepEqual(await latest(f), news);
  assert.equal(calls.length, n);
  assert.ok(
    calls.every((link) =>
      ["www.cochrane.org", "www.ebi.ac.uk"].includes(new URL(link).hostname),
    ),
  );
});

test("host name or review tag alone cannot admit unsupported, mismatched or withdrawn publications", async (t) => {
  const ids = Array.from({ length: 11 }, (_, i) => String(i + 200000));
  const records = ids.map((id) => record(id));
  records[0].abstractText = "This is a protocol for a Cochrane review.";
  records[1].pubTypeList.pubType = ["Journal Article"];
  records[2].doi = doi("000001");
  records[3].pmid = "";
  records[4].commentCorrectionList = {
    commentCorrection: [{ type: "Retraction in" }],
  };
  records[5].firstPublicationDate = "2020-09-09";
  records[6].journalInfo.journal.medlineAbbreviation = "Other";
  records[7].abstractText = records[7].abstractText.replace(
    "Main results",
    "Synthesis of results",
  );
  const f = await fixture(t, {
    outboundService: service(
      ids,
      (id) => {
        if (id === ids[8]) return page(id, "已撤回的综述");
        if (id === ids[9]) return page(id, "宣传稿", "无法追溯");
        if (id === ids[10]) return page(id, "不匹配的综述", doi(ids[7]));
        return page(id);
      },
      records,
    ),
  });
  for (const route of [path, articles, articles + "/1"])
    assert.equal((await f.send("GET", route)).status, 401);
  await f.setup();
  assert.equal(
    (await f.send("GET", articles + "?category=x&page=-1")).status,
    400,
  );
  const news = await latest(f);
  assert.equal(news.items.length, 1);
  assert.ok(news.items[0].url.endsWith(url(ids[7])));
});

test("scheduled checks keep history through outages, page the archive, and remove retracted studies", async (t) => {
  const ids = Array.from({ length: 12 }, (_, i) => String(i + 300000));
  const records = ids.map((id) => record(id));
  let offline = false;
  const handler = service(ids, (id) => page(id), records);
  const f = await fixture(t, {
    outboundService: (req) =>
      offline ? new Response(null, { status: 503 }) : handler(req),
  });
  await f.setup();
  await f.now("2026-10-13T10:04:00Z");
  const news = await latest(f);
  assert.equal(news.counts.身体健康, 12);
  assert.equal(news.items.length, 6);
  assert.equal((await list(f, "身体健康", 1)).length, 2);
  offline = true;
  await f.now("2026-10-13T10:05:00Z");
  assert.deepEqual(await latest(f), news);
  offline = false;
  records[0].pubTypeList.pubType.push("Retracted Publication");
  await cron(f);
  assert.equal((await latest(f)).counts.身体健康, 11);
  await f.now("2026-10-13T16:05:00Z");
  await cron(f);
  assert.equal((await latest(f)).checkedAt, "2026-10-14 00:05");
});

test("opening a saved archive does not wait for a slow verification service", async (t) => {
  const id = "401234";
  const handler = service([id], () => page(id), [record(id)]);
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  let slow = false;
  const f = await fixture(t, {
    outboundService: async (req) => {
      if (slow && req.url.startsWith("https://www.ebi.ac.uk/")) {
        started.resolve();
        await pending.promise;
      }
      return handler(req);
    },
  });
  await f.setup();
  const saved = await latest(f);
  assert.equal(saved.items.length, 1);
  await f.now("2026-10-13T10:05:00Z");
  slow = true;
  const limit = Promise.withResolvers();
  const timeout = setTimeout(
    () => limit.reject(new Error("同步阻塞读取")),
    3000,
  );
  try {
    const [current] = await Promise.race([
      Promise.all([latest(f), started.promise]),
      limit.promise,
    ]);
    assert.deepEqual(current, saved);
  } finally {
    clearTimeout(timeout);
    pending.resolve();
  }
});
