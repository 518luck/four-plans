// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  mergeSkills,
  skillUrl,
  skillDescription,
  siteOnly,
} from "../src/skillMarket.ts";

test("market interleaves sources and removes repeated pages without collapsing publishers", () => {
  const skill = (owner) => ({
    reference: { source: "clawhub", owner, slug: "review" },
  });
  const a = skill("a"),
    b = skill("b");
  const other = {
    reference: { source: "skills.sh", publisher: "team/repo", slug: "review" },
  };
  assert.deepEqual(mergeSkills([[a, b, skill("a")], [], [other]]), [
    a,
    other,
    b,
  ]);
  assert.equal(skillUrl(other.reference), "https://skills.sh/team/repo/review");
  const site = { ...other.reference, publisher: "open.feishu.cn" };
  assert.ok(siteOnly(site));
  assert.equal(skillUrl(site), "https://skills.sh/site/open.feishu.cn/review");
});

test("GitHub links preserve special characters and local summaries stay with their publisher", () => {
  const reference = {
    source: "github",
    repo: "anthropics/skills",
    ref: "main",
    path: "a b/#1/SKILL.md",
  };
  assert.equal(
    skillUrl(reference),
    "https://github.com/anthropics/skills/blob/main/a%20b/%231/SKILL.md",
  );
  const item = { displayName: "pdf", reference, summary: "external" };
  assert.match(skillDescription(item), /提取 PDF/);
  assert.equal(
    skillDescription({
      ...item,
      reference: { ...reference, repo: "unrelated/skills" },
    }),
    "external",
  );
});
