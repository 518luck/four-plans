import { zipSync } from "fflate";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./fixture.mjs";

const path = "/api/chat/skills";
const discover = (params) => path + "/discover?" + new URLSearchParams(params);
const preview = (ref) => path + "/preview?" + new URLSearchParams(ref);
const github = (link) => discover({ source: "github", link });
const markdown = "---\nname: team-report\ndescription: 周报\n---\n总结本周。";

test("技能目录区分上游 HTTP 失败、无效 JSON 和缺少列表，保留原始诊断并隐藏查询和密钥", async (t) => {
  const responses = [
    new Response("Search service unavailable for private-query", {
      status: 503, headers: { "x-request-id": "search-503" },
    }),
    new Response("Bad gateway password=private-secret"),
    Response.json({ detail: "Invalid filter", api_key: "private-api-key" }),
  ];
  const errors = [];
  const f = await fixture(t, {
    outboundService: () => responses.shift(),
    handleStructuredLogs({ level, message }) {
      if (level === "error") errors.push(message);
    },
  });
  await f.setup();
  const path = discover({ source: "skills.sh", q: "private-query" });
  for (const code of ["upstream_unavailable", "upstream_error", "upstream_error"]) {
    const response = await f.send("GET", path);
    assert.equal(response.status, 502);
    assert.equal((await response.json()).code, code);
  }
  assert.equal(errors.length, 3);
  assert.match(errors[0], /upstreamStatus\W+503\b/);
  assert.match(errors[1], /reason\W+invalid_json/);
  assert.match(errors[0], /Search service unavailable/);
  assert.match(errors[0], /search-503/);
  assert.match(errors[1], /causeType\W+SyntaxError/);
  assert.match(errors[1], /Bad gateway/);
  assert.match(errors[2], /Invalid filter/);
  assert.match(errors[2], /reason\W+missing_list/);
  assert.doesNotMatch(errors.join("\n"), /private-/);
});

test("skills.sh rankings, search, site links and GitHub preview resolve the published name", async (t) => {
  const calls = [];
  const row = {
    source: "team/skills",
    name: "team-report",
    skillId: "team-report",
    installs: 100,
  };
  const f = await fixture(t, {
    outboundService(request) {
      assert.equal(request.headers.get("Cookie"), null);
      assert.equal(request.headers.get("Authorization"), null);
      const url = new URL(request.url);
      calls.push(url.href);
      if (url.hostname === "skills.sh")
        return Response.json({
          skills: [
            row,
            { ...row, source: "docs.example.com" },
            { ...row, source: "../bad" },
            null,
          ],
          hasMore: true,
        });
      if (url.hostname === "api.github.com")
        return Response.json({
          tree: [{ type: "blob", path: "skills/work/report/SKILL.md" }],
        });
      return new Response(
        zipSync({
          "skills-HEAD/skills/work/report/SKILL.md": Buffer.from(markdown),
          "skills-HEAD/skills/work/report/references/guide.md":
            Buffer.from("hi"),
          "skills-HEAD/skills/work/sibling/SKILL.md": Buffer.from("ignored"),
        }),
      );
    },
  });
  const query = { source: "skills.sh", sort: "trending" };
  assert.equal((await f.send("GET", discover(query))).status, 401);
  await f.setup();
  const read = async (url) => {
    const r = await f.send("GET", url);
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const page = await read(discover(query));
  assert.equal(page.skills.length, 2);
  assert.equal(page.skills[0].count, 100);
  assert.equal(page.skills[1].reference.publisher, "docs.example.com");
  assert.equal(page.nextCursor, "1");
  await read(discover({ ...query, cursor: page.nextCursor }));
  const search = await read(
    discover({ source: "skills.sh", q: "报告 & 周报" }),
  );
  assert.equal(search.nextCursor, undefined);
  const ref = search.skills[0].reference;
  assert.deepEqual(await read(preview(ref)), {
    name: "team-report",
    description: "周报",
    directory: "report",
    markdown,
    files: [{ path: "references/guide.md", base64: "aGk=" }],
  });
  assert.deepEqual(calls.slice(0, 2), [
    "https://skills.sh/api/skills/trending/0",
    "https://skills.sh/api/skills/trending/1",
  ]);
  assert.equal(new URL(calls[2]).searchParams.get("q"), "报告 & 周报");
  assert.deepEqual(calls.slice(3), [
    "https://api.github.com/repos/team/skills/git/trees/HEAD?recursive=1",
    "https://codeload.github.com/team/skills/zip/HEAD",
  ]);
  assert.equal(
    (await f.send("GET", preview({ ...ref, slug: "wrong-report" }))).status,
    400,
  );
  assert.deepEqual(await read(path), { skills: [] });
});

test("GitHub repo, directory, raw and file links preserve ref and path, and require a separate import", async (t) => {
  const calls = [];
  const file = "skills/写作 #1/SKILL.md";
  const f = await fixture(t, {
    outboundService(req) {
      calls.push(req.url);
      if (req.url.startsWith("https://api.github.com/"))
        return Response.json({
          tree: [
            { type: "blob", path: file },
            { type: "tree", path: "SKILL.md" },
            { type: "blob", path: "other/SKILL.md" },
            { type: "blob", path: "skills/README.md" },
          ],
        });
      return new Response(
        zipSync({ ["repo-dev/" + file]: Buffer.from(markdown) }),
      );
    },
  });
  await f.setup();
  const repo = "https://github.com/org/repo";
  const get = async (link) =>
    (await (await f.send("GET", github(link))).json()).skills;
  assert.equal((await get(repo)).length, 2);
  assert.equal((await get(repo + "/tree/dev/skills")).length, 1);
  const encoded = "skills/%E5%86%99%E4%BD%9C%20%231/SKILL.md";
  const raw = "https://raw.githubusercontent.com/org/repo/dev/" + encoded;
  const [skill] = await get(repo + "/blob/dev/" + encoded + "?plain=1");
  assert.deepEqual((await get(raw))[0], skill);
  assert.deepEqual(skill.reference, {
    source: "github",
    repo: "org/repo",
    ref: "dev",
    path: file,
  });
  const result = await (await f.send("GET", preview(skill.reference))).json();
  assert.equal(result.markdown, markdown);
  assert.deepEqual(calls, [
    "https://api.github.com/repos/org/repo/git/trees/HEAD?recursive=1",
    "https://api.github.com/repos/org/repo/git/trees/dev?recursive=1",
    "https://codeload.github.com/org/repo/zip/dev",
  ]);
  assert.deepEqual(await (await f.send("GET", path)).json(), { skills: [] });
  assert.equal(
    (await f.send("PUT", path, { markdown: result.markdown })).status,
    200,
  );
  assert.equal(calls.length, 3);
});

test("GitHub discovery and preview reject other hosts, unsafe paths and ambiguous files", async (t) => {
  let calls = 0;
  const f = await fixture(t, {
    outboundService() {
      calls++;
      return Response.json({
        tree: ["a", "b"].map((dir) => ({
          type: "blob",
          path: dir + "/report/SKILL.md",
        })),
      });
    },
  });
  await f.setup();
  const ref = {
    source: "github",
    repo: "org/repo",
    ref: "main",
    path: "SKILL.md",
  };
  for (const url of [
    github("https://github.com.example.org/org/repo"),
    github("https://github.com/org/repo/blob/main/README.md"),
    github("http://github.com/org/repo"),
    preview({ ...ref, path: "../SKILL.md" }),
    preview({ ...ref, path: "other.md" }),
    preview({ ...ref, ref: "a/b" }),
    preview({ ...ref, repo: "org/repo/extra" }),
    preview({
      source: "skills.sh",
      publisher: "docs.example.org",
      slug: "report",
    }),
    discover({ source: "skills.sh", cursor: "../" }),
    discover({ source: "other" }),
  ])
    assert.equal((await f.send("GET", url)).status, 400, url);
  assert.equal(calls, 0);
  assert.equal(
    (
      await f.send(
        "GET",
        preview({ source: "skills.sh", publisher: "org/repo", slug: "report" }),
      )
    ).status,
    400,
  );
  assert.equal(calls, 1);
});
