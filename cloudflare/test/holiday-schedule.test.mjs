import { test } from "vitest";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import snapshots from "../../web/src/life-map/holidayData.json" with { type: "json" };

const path = "/api/life-map/holidays?year=";
const archive = snapshots[2027];
const html = `<title>国务院办公厅关于2027年部分节假日安排的通知</title>
<p>一、元旦：1月1日至3日放假，共3天。</p>
<p><strong>二、春节：</strong>2月5日（农历除夕、周五）至13日放假调休，共9天。1月31日、2月14日（周日）上班。</p>
<p>三、清明节：4月3日至5日放假，共3天。</p><p>四、劳动节：5月1日至5日放假调休，共5天。5月8日上班。</p>
五、端午节：6月9日放假，共1天。六、中秋节：9月15日放假，共1天。
七、国庆节：10月1日至7日放假调休，共7天。9月26日、10月9日上班。`;
function listing() {
  return {
    year: 2027,
    papers: [archive.source],
    days: [
      ...archive.off.map((date) => ({ date, isOffDay: true })),
      ...archive.work.map((date) => ({ date, isOffDay: false })),
    ],
  };
}

test("only return leave and work days matching a complete annual government notice", async (t) => {
  let schedule = listing(),
    notice = html,
    missing = false;
  const calls = [];
  const errors = [];
  const f = await fixture(t, {
    handleStructuredLogs({ level, message }) {
      if (level === "error") errors.push(message);
    },
    outboundService(req) {
      calls.push(req.url);
      if (req.url.endsWith("2027.json"))
        return missing
          ? new Response(null, { status: 404 })
          : Response.json(schedule);
      if (req.url === archive.source) return new Response(notice);
      return new Response(null, { status: 500 });
    },
  });
  const load = () => f.send("GET", path + 2027);
  assert.equal((await load()).status, 401);
  await f.setup();
  assert.equal((await f.send("GET", path + "bad")).status, 400);
  assert.equal(await (await f.send("GET", path + 2029)).json(), null);
  assert.equal(calls.length, 0);
  const good = await load();
  assert.equal(good.status, 200, await good.clone().text());
  assert.equal(good.headers.get("Cache-Control"), "private, max-age=21600");
  assert.deepEqual(await good.json(), archive);
  assert.deepEqual(calls, [
    "https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/2027.json",
    archive.source,
  ]);

  async function verifyFailure(reason) {
    const response = await load();
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      code: "unverified",
      error: "暂时无法核实放假调休安排",
    });
    assert.equal(errors.length, 1);
    const log = errors.pop();
    assert.match(log, new RegExp("reason\\W+" + reason + "\\b"));
    assert.doesNotMatch(
      log,
      /国务院|春节|private-notice|https?:\/\/|gov\.cn|example\.com/,
    );
  }
  for (const [change, reason] of [
    [(x) => x.days.pop(), "missing_dates"],
    [(x) => (x.days[0].isOffDay = false), "schedule_mismatch"],
    [(x) => x.days.push(x.days[0]), "schedule_mismatch"],
    [(x) => (x.days[0].date = "2027-02-29"), "schedule_mismatch"],
    [(x) => (x.year = 2026), "listing_year_mismatch"],
    [(x) => (x.papers = ["https://example.com/notice"]), "unverified_source"],
  ]) {
    schedule = listing();
    change(schedule);
    await verifyFailure(reason);
  }
  assert.ok(!calls.includes("https://example.com/notice"));
  schedule = listing();
  for (const [body, reason] of [
    [html.replace("2027", "2026"), "notice_year_mismatch"],
    [html.replace("共9天", "共8天"), "duration_mismatch"],
    [html.replace("9月26日", "9月27日"), "schedule_mismatch"],
    [html.replace("9月26日", "9月31日"), "invalid_notice_date"],
    [html.replace("9月26日", "private-notice"), "unrecognized_notice_date"],
    ["", "notice_year_mismatch"],
  ]) {
    notice = body;
    await verifyFailure(reason);
  }
  missing = true;
  const pending = await load();
  assert.equal(await pending.json(), null);
  assert.equal(pending.headers.get("Cache-Control"), "no-store");
  assert.equal(errors.length, 0);
});
