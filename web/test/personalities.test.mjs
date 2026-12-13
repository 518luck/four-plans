import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import {
  personalities,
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
  for (const field of ["voice", "welcome", "focus", "reminder"]) {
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
  const { default: Fields } = await vite.ssrLoadModule(
    "/src/PersonalityFields.tsx",
  );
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
  assert.equal(html.match(/已选中/g)?.length, 1);
  assert.match(render("温柔体贴"), /已选中/);
  assert.doesNotMatch(html, /已修改/);
  for (const id of Object.keys(personalities)) {
    const draft = personalityTuning(id);
    assert.ok(html.includes(draft.voice));
    const fields = renderToStaticMarkup(
      createElement(Fields, { personality: id, draft }),
    );
    assert.ok(fields.includes(draft.voice) && fields.includes(draft.reminder));
    if (id === "quiet") {
      assert.doesNotMatch(
        fields,
        /登录问候|重要计划|搭话偏好|最短间隔|操作触发概率/,
      );
    } else {
      assert.ok(fields.includes(draft.welcome) && fields.includes(draft.focus));
      assert.ok(fields.includes(Math.round(draft.smallTalkChance * 100) + "%"));
    }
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
