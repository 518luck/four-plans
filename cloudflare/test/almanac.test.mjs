import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import { almanacSource } from "../../shared/pmo.ts";

const path = "/api/life-map/almanac?year=";
const edition =
  '<a href="./P020261214739794347335.pdf" needdownload="true">《2027年日历资料》</a>';

test("only serve the requested annual PDF listed by Purple Mountain", async (t) => {
  const calls = [];
  let html = '<a href="./P123.pdf">《1821-2026年日历》</a>' + edition;
  let type = "application/pdf";
  const f = await fixture(t, {
    outboundService(req) {
      calls.push(req.url);
      if (req.url === almanacSource) return new Response(html);
      return new Response("%PDF-1.7", { headers: { "Content-Type": type } });
    },
  });
  const load = (year) => f.send("GET", path + year);
  assert.equal((await load(2027)).status, 401);
  await f.setup();
  assert.equal((await load("bad")).status, 400);
  assert.equal(calls.length, 0);
  const future = await load(2028);
  assert.equal(future.status, 204);
  assert.equal(future.headers.get("Cache-Control"), "private, max-age=21600");
  const pdf = await load(2027);
  assert.equal(pdf.headers.get("Content-Type"), "application/pdf");
  assert.equal(await pdf.text(), "%PDF-1.7");
  assert.deepEqual(calls, [
    almanacSource,
    almanacSource,
    new URL("P020261214739794347335.pdf", almanacSource).href,
  ]);
  type = "text/html";
  assert.equal((await load(2027)).status, 502);
  for (html of [
    "",
    edition.replace("./", "https://example.com/"),
    edition.replace("2027", "2029"),
  ]) {
    assert.equal((await load(2028)).status, 502);
  }
  assert.ok(calls.every((url) => new URL(url).hostname === "pmo.cas.cn"));
});
