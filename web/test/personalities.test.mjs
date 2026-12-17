import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import {
  personalities,
  personalityIconLabels,
  personalityTuning,
} from "../../shared/mascotPersonalities.mts";
import { applyPersonalityEdits, validTuning } from "../src/personalityEdits.ts";

test("重置单个性格保留其他性格和未提交前的配置", () => {
  const custom = { ...personalityTuning("chatty"), voice: "语气轻快。" };
  const other = {
    ...personalityTuning("quiet"),
    reminder: "{title} 到时间了。",
  };
  const saved = { chatty: custom, quiet: other };
  const overrides = applyPersonalityEdits(saved, { chatty: null });
  assert.deepEqual(overrides, { quiet: other });
  assert.deepEqual(
    personalityTuning("chatty", overrides),
    personalityTuning("chatty"),
  );
  assert.equal(personalityTuning("chatty", saved).voice, custom.voice);
  assert.deepEqual(applyPersonalityEdits(overrides, { quiet: null }), {});
});

test("性格调整校验秒数上下限、间隔顺序和必填话术", () => {
  const tuning = personalityTuning("easygoing");
  assert.ok(validTuning({ ...tuning, pauseMinutes: [1 / 60, 60] }));
  for (const pauseMinutes of [
    [NaN, 2],
    [0, 3],
    [4, 3],
    [2, 61],
  ]) {
    assert.equal(validTuning({ ...tuning, pauseMinutes }), false);
  }
  for (const field of ["voice", "focus", "reminder"]) {
    assert.equal(validTuning({ ...tuning, [field]: "   " }), false);
  }
});

test("性格页按系统顺序展示全部预设，搜索已保存的口吻不改变选中状态", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { default: Panel } = await vite.ssrLoadModule(
    "/src/MascotPersonalitiesPanel.tsx",
  );
  const {
    default: Fields,
    ProactiveFields,
    GenerationFields,
  } = await vite.ssrLoadModule("/src/PersonalityFields.tsx");
  const render = (search, personalityOverrides) =>
    renderToStaticMarkup(
      createElement(Panel, {
        search,
        config: {
          settings: { personality: "gentle", personalityOverrides },
          selectedPersonality: "gentle",
        },
      }),
    );
  const html = render("");
  assert.deepEqual(
    Array.from(html.matchAll(/aria-label="编辑性格：([^"]+)"/g), (m) => m[1]),
    Object.values(personalities).map(({ label }) => label),
  );
  assert.equal(
    html.match(/>System Prompt</g)?.length,
    Object.keys(personalities).length,
  );
  assert.equal(html.match(/已选中/g)?.length, 1);
  assert.match(render("温柔体贴"), /已选中/);
  assert.doesNotMatch(html, /已修改/);
  for (const id of Object.keys(personalities)) {
    const draft = personalityTuning(id);
    assert.ok(html.includes(draft.voice));
    const fields = [Fields, ProactiveFields, GenerationFields]
      .map((Component) =>
        renderToStaticMarkup(createElement(Component, { draft })),
      )
      .join("");
    assert.ok(fields.includes(draft.voice) && fields.includes(draft.reminder));
    assert.ok(fields.includes(draft.focus));
    assert.match(fields, /登录问候提示词/);
    assert.match(fields, /多云日记/);
    assert.ok(fields.includes(Math.round(draft.smallTalkChance * 100) + "%"));
    assert.ok(fields.includes(`value="${draft.label}"`));
    assert.match(fields, new RegExp(`aria-checked="${id !== "quiet"}"`));
    assert.equal((fields.match(/aria-pressed="true"/g) ?? []).length, 1);
    assert.ok(
      fields.includes(`aria-label="${personalityIconLabels[draft.icon]}"`),
    );
    for (const prompt of Object.values(draft.scenePrompts))
      assert.ok(fields.includes(prompt));
    assert.ok(
      fields.includes(draft.lengthGuide) && fields.includes(draft.repeatGuide),
    );
  }
  const renamed = {
    quiet: { label: "小星星", icon: "star", proactive: true },
  };
  for (const search of ["小星星", "沉默寡言", "quiet"]) {
    const found = render(search, renamed);
    assert.match(found, /编辑性格：小星星/);
    assert.match(found, /lucide-star/);
    assert.doesNotMatch(found, /不主动搭话/);
  }
  const filtered = render(" 简短结论 ", {
    direct: { ...personalityTuning("direct"), voice: "先给出简短结论。" },
  });
  assert.match(filtered, /编辑性格：直爽/);
  assert.match(filtered, /使用性格：直爽/);
  assert.match(filtered, /已修改/);
  assert.doesNotMatch(filtered, /已选中/);
  assert.match(render("不存在的性格"), /没有匹配的结果/);
});

test("修改过的性格补齐系统默认值，关闭再开启保留文案，重置恢复原名称和图标", () => {
  const defaults = personalityTuning("quiet");
  const saved = { quiet: { voice: "多鼓励一下。" } };
  assert.deepEqual(personalityTuning("quiet", saved), {
    ...defaults,
    voice: saved.quiet.voice,
  });
  const changed = {
    ...defaults,
    label: "星河",
    icon: "star",
    proactive: true,
    scenePrompts: { ...defaults.scenePrompts, timed: "问一句最近听了什么。" },
    maxChars: 500,
    recentCount: 0,
  };
  const edited = applyPersonalityEdits(saved, { quiet: changed });
  assert.deepEqual(personalityTuning("quiet", edited), changed);
  assert.ok(validTuning(changed));
  const muted = applyPersonalityEdits(edited, {
    quiet: { ...changed, proactive: false },
  });
  assert.deepEqual(
    personalityTuning("quiet", muted).scenePrompts,
    changed.scenePrompts,
  );
  assert.deepEqual(
    personalityTuning("quiet", applyPersonalityEdits(muted, { quiet: null })),
    defaults,
  );
  assert.equal(defaults.proactive, false);
  assert.equal(defaults.maxChars, 200);
  assert.equal(defaults.recentCount, 6);
  assert.ok(validTuning({ ...changed, maxChars: 1, recentCount: 12 }));
  for (const invalid of [
    { label: " " },
    { label: "字".repeat(17) },
    { icon: "not-an-icon" },
    { scenePrompts: { ...changed.scenePrompts, welcome: " " } },
    { scenePrompts: { ...changed.scenePrompts, finished: " " } },
    { lengthGuide: "" },
    { repeatGuide: " " },
    { maxChars: 0 },
    { maxChars: 1.5 },
    { maxChars: 501 },
    { recentCount: 13 },
    { recentCount: NaN },
    { recentCount: -1 },
  ])
    assert.equal(validTuning({ ...changed, ...invalid }), false);
});
