import { zipSync } from "fflate";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./fixture.mjs";

const skills = "/api/chat/skills";
const discover = skills + "/discover?source=clawhub";
const preview = skills + "/preview?source=clawhub&owner=team-b&slug=review";

test("ClawHub discovery and preview are read-only, import uses the reviewed SKILL.md", async (t) => {
  const markdown =
    "---\nname: weekly-review\ndescription: 整理周报\n---\n# 复盘\n归纳交付。\n";
  const calls = [];
  const row = {
    ownerHandle: "team-a",
    slug: "review",
    displayName: "Weekly Review",
    summary: "整理周报",
  };
  const f = await fixture(t, {
    outboundService(request) {
      const url = new URL(request.url);
      calls.push({ url, headers: request.headers });
      if (url.pathname === "/api/v1/skills")
        return Response.json({
          items: [{ ...row, latestVersion: { version: "1.0.0" } }],
        });
      if (url.pathname === "/api/v1/search")
        return Response.json({
          results: [
            { ...row, source: "clawhub" },
            { ...row, source: "clawhub", ownerHandle: "team-b", version: null },
            { ...row, source: "skills-sh" },
            { ...row, slug: "../invalid" },
            null,
          ],
        });
      return new Response(
        zipSync({
          "SKILL.md": Buffer.from(markdown),
          "assets/data.txt": Buffer.from("hi"),
        }),
      );
    },
  });
  for (const path of [discover, preview])
    assert.equal((await f.send("GET", path)).status, 401);
  await f.setup();
  const search = async (path) => {
    const response = await f.send("GET", path);
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const entry = {
    reference: { source: "clawhub", owner: "team-a", slug: "review" },
    displayName: "Weekly Review",
    summary: "整理周报",
  };
  assert.deepEqual(await search(discover), { skills: [entry] });
  assert.equal(calls[0].url.searchParams.get("sort"), "downloads");
  const q = "周报 & plans";
  assert.deepEqual(
    await search(discover + "&" + new URLSearchParams({ q: " " + q + " " })),
    {
      skills: [
        entry,
        { ...entry, reference: { ...entry.reference, owner: "team-b" } },
      ],
    },
  );
  assert.equal(calls[1].url.searchParams.get("q"), q);
  for (const { url } of calls)
    assert.equal(url.searchParams.get("nonSuspiciousOnly"), "true");

  const result = await search(preview);
  assert.deepEqual(result, {
    name: "weekly-review",
    description: "整理周报",
    markdown,
    files: [{ path: "assets/data.txt", base64: "aGk=" }],
  });
  assert.equal(calls[2].url.pathname, "/api/v1/download");
  assert.equal(calls[2].url.searchParams.get("owner"), "team-b");
  assert.equal(calls[2].url.searchParams.get("slug"), "review");
  for (const { url, headers } of calls) {
    assert.equal(url.origin, "https://clawhub.ai");
    assert.equal(headers.get("Cookie"), null);
    assert.equal(headers.get("Authorization"), null);
  }
  assert.deepEqual(await search(skills), { skills: [] });
  const saved = await f.send("PUT", skills, {
    markdown: result.markdown,
    files: result.files,
  });
  assert.deepEqual(await saved.json(), {
    name: result.name,
    description: "整理周报",
    enabled: true,
  });
  assert.equal(
    await f.db.prepare("SELECT markdown FROM ai_chat_skills").first("markdown"),
    markdown,
  );
  assert.equal(calls.length, 3);
});

test("ClawHub rejects invalid references and handles unavailable or incompatible skills without writing", async (t) => {
  let calls = 0;
  let respond;
  const f = await fixture(t, {
    outboundService() {
      calls += 1;
      return respond();
    },
  });
  await f.setup();
  for (const path of [
    discover + "&q=" + "a".repeat(101),
    skills + "/preview?source=clawhub&slug=review",
    skills + "/preview?source=clawhub&owner=team-b&slug=..",
    skills + "/preview?source=clawhub&owner=team-b&slug=a%2Fb",
    skills + "/preview?source=clawhub&owner=https://example.org&slug=review",
  ])
    assert.equal((await f.send("GET", path)).status, 400);
  assert.equal(calls, 0);

  for (const [path, upstream, status] of [
    [discover, () => new Response("not json"), 502],
    [discover, () => Response.json({ items: null }), 502],
    [discover, () => new Response("x".repeat(512 * 1024 + 1)), 502],
    [preview, () => new Response(null, { status: 404 }), 404],
    [preview, () => new Response(null, { status: 401 }), 502],
    [preview, () => Response.redirect("https://example.org/"), 502],
    [preview, () => new Response("缺少元数据"), 400],
    [
      preview,
      () =>
        new Response(zipSync({ "SKILL.md": new Uint8Array(1024 * 1024 + 1) })),
      413,
    ],
  ]) {
    respond = upstream;
    const res = await f.send("GET", path);
    assert.equal(res.status, status, await res.clone().text());
  }
  respond = () =>
    new Response(null, { status: 429, headers: { "Retry-After": "15" } });
  const unavailable = await f.send("GET", discover);
  assert.equal(unavailable.status, 429);
  assert.match((await unavailable.json()).error, /15 秒/);
  assert.deepEqual(await (await f.send("GET", skills)).json(), { skills: [] });
});

test("ClawHub keeps the sort, category and cursor across short pages", async (t) => {
  const cursor = '{"token":"a+b&c"}';
  const f = await fixture(t, {
    outboundService(request) {
      const p = new URL(request.url).searchParams;
      assert.equal(p.get("sort"), "newest");
      assert.equal(p.get("category"), "development");
      assert.equal(p.get("nonSuspiciousOnly"), "true");
      assert.ok(Number(p.get("limit")) > 12);
      if (!p.has("cursor"))
        return Response.json({ items: [], nextCursor: cursor });
      assert.equal(p.get("cursor"), cursor);
      return Response.json({
        items: [
          { ownerHandle: "author", slug: "review", stats: { downloads: 32 } },
        ],
        nextCursor: null,
      });
    },
  });
  await f.setup();
  const path = discover + "&sort=newest&category=development";
  const first = await (await f.send("GET", path)).json();
  assert.deepEqual(first, { skills: [], nextCursor: cursor });
  const next = await (
    await f.send(
      "GET",
      path + "&" + new URLSearchParams({ cursor: first.nextCursor }),
    )
  ).json();
  assert.equal(next.skills[0].count, 32);
  assert.equal(next.nextCursor, undefined);
});
