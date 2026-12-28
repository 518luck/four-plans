// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  chatRoleOptions,
  leadingRoleMention,
  roleMentionAt,
} from "../src/aiChatRoles.ts";

const options = chatRoleOptions(
  [
    { id: "general", name: "通用助手", enabled: true },
    { id: "smoke", name: "戒烟监督者", enabled: true },
    { id: "sql", name: "SQL 教练", enabled: true },
    { id: "off", name: "停用角色", enabled: false },
  ],
  "off",
);

test("光标前的 @ 只搜索已启用的角色，替换范围保留两边的问题", () => {
  const draft = "这周计划，@戒烟请帮我看看";
  const end = draft.indexOf("请");
  const { start, matches } = roleMentionAt(draft, end, options);
  assert.deepEqual(
    matches.map(({ value }) => value),
    ["smoke"],
  );
  assert.equal(
    draft.slice(0, start) + draft.slice(end),
    "这周计划，请帮我看看",
  );
  assert.deepEqual(
    roleMentionAt("@", 1, options).matches.map(({ value }) => value),
    ["general", "smoke", "sql"],
  );
  assert.equal(roleMentionAt("＠sq", 3, options).matches[0].value, "sql");
  assert.equal(
    roleMentionAt("前文\n@通", 5, options).matches[0].value,
    "general",
  );
});

test("可按含空格的自定义角色名过滤，精确匹配优先于相似名称", () => {
  const custom = [
    ...options,
    { label: "教练", value: "coach", disabled: false },
  ];
  assert.equal(roleMentionAt("@SQL 教", 6, custom).matches[0].value, "sql");
  assert.equal(roleMentionAt("@教练", 3, custom).matches[0].value, "coach");
});

test("直接发送时只消费开头完整的 @角色名，保留问题正文", () => {
  assert.deepEqual(leadingRoleMention(" @戒烟监督者 请分析 a@b.cn ", options), {
    persona: "smoke",
    content: "请分析 a@b.cn",
  });
  assert.deepEqual(leadingRoleMention("＠SQL 教练：换个写法", options), {
    persona: "sql",
    content: "换个写法",
  });
  assert.deepEqual(leadingRoleMention("@通用助手", options), {
    persona: "general",
    content: "",
  });
  for (const text of [
    "@戒烟 问题",
    "@通用助手们",
    "@停用角色 问题",
    "引用 @通用助手 的消息",
  ])
    assert.equal(leadingRoleMention(text, options), undefined);
});

test("邮件、未知角色或已停用角色不触发补全，也不会自动套用身份", () => {
  for (const draft of [
    "foo@",
    "alice@sql",
    "someone@example.com",
    "@未知",
    "@停用角色",
  ]) {
    assert.equal(roleMentionAt(draft, draft.length, options), undefined);
    assert.equal(leadingRoleMention(draft, options), undefined);
  }
});
