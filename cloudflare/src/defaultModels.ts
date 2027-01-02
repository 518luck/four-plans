import {
  modelFeatures,
  textModelTargets,
  type ApplyTextModelInput,
} from "../../shared/modelDefaults.mjs";
import { defaultMascotSettings, loadMascotSettings } from "./assistant";
import { listChatTools } from "./chatTools";
import { bad, text } from "./domain";
import type { DB } from "./http";
import { requireLlmProvider } from "./llm";
import { loadAdviceSettings } from "./quitAdvice";

function readTargets(value: unknown): ApplyTextModelInput["targets"] {
  if (value === "all") return value;
  if (!Array.isArray(value) || !value.length) return bad("请至少选择一项功能");
  const targets = textModelTargets.filter((name) => value.includes(name));
  if (targets.length !== value.length) return bad("请选择有效且不重复的功能");
  return targets;
}

export async function applyTextModel(
  db: DB,
  body: Record<string, unknown>,
  stamp: string,
) {
  const selection = readTargets(body.targets);
  const all = selection === "all";
  const targets = all ? textModelTargets : selection;
  const providerId = text(body.providerId).trim();
  const model = text(body.model).trim();
  const binding = providerId || model ? { providerId, model } : null;
  if (binding) await requireLlmProvider(db, binding);

  const writes: D1PreparedStatement[] = [];
  function patch(key: string, changes: object, initial: object = {}) {
    writes.push(
      db
        .prepare(
          `INSERT INTO settings(key, value, updated_at) VALUES (?1, json_patch(?2, ?3), ?4)
         ON CONFLICT(key) DO UPDATE SET value = json_patch(settings.value, ?3),
         updated_at = excluded.updated_at`,
        )
        .bind(key, JSON.stringify(initial), JSON.stringify(changes), stamp),
    );
  }

  // 重设同一个全局模型也要移除所有功能的独立绑定。
  const override = all ? null : binding;
  const featureModels = Object.fromEntries(
    modelFeatures
      .filter((name) => targets.includes(name))
      .map((name) => [name, override]),
  );
  const titleTarget = targets.includes("title");
  if (Object.keys(featureModels).length || titleTarget) {
    const current = all ? await loadMascotSettings(db) : null;
    const changeDefault =
      current && (current.providerId !== providerId || current.model !== model);
    patch(
      "mascot_chat_settings",
      {
        ...(changeDefault && { providerId, model, agentReasoningEffort: null }),
        ...(Object.keys(featureModels).length && { featureModels }),
        ...(titleTarget && { titleModel: override }),
      },
      defaultMascotSettings,
    );
  }
  if (titleTarget) patch("chat_tool_modes", { titleModel: override });
  if (targets.includes("advice"))
    patch("quit_advice_settings", override ?? { providerId: "", model: "" }, {
      enabled: false,
    });

  await db.batch(writes);
  const [settings, tools, advice] = await Promise.all([
    loadMascotSettings(db),
    listChatTools(db),
    loadAdviceSettings(db),
  ]);
  return { settings, tools, advice };
}
