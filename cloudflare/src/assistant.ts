import type { MascotChatSettings } from "../../shared/contracts";
import {
  defaultPersonality,
  defaultScenePrompts,
  isPersonality,
  isPersonalityIcon,
  type PersonalityTuning,
  personalityLimits,
  type PersonalityOverrides,
} from "../../shared/mascotPersonalities.mjs";
import { bad, boolean, text } from "./domain";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import { loadLlmProviders, requireLlmProvider, selectLlmProvider } from "./llm";
import { modelFeatures } from "../../shared/modelDefaults.mjs";
import { requireAiChatRole } from "./aiChatRoles";

type DB = Pick<D1Database, "prepare">;

function tuningText(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    return bad("性格文案为空或超过长度限制");
  return value.trim();
}

export function readPersonalityTuning(
  value: unknown,
): Partial<PersonalityTuning> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return bad("性格调整格式不正确");
  const entry = value as Record<string, unknown>;
  const {
    pauseMinutes,
    smallTalkChance,
    label,
    icon,
    proactive,
    scenePrompts,
    maxChars,
    recentCount,
  } = entry;
  const {
    minPauseSeconds,
    maxPauseSeconds,
    lineLength,
    voiceLength,
    labelLength,
    maxSmallTalkLength,
    maxRecentCount,
  } = personalityLimits;
  if (
    !Array.isArray(pauseMinutes) ||
    pauseMinutes.length !== 2 ||
    !pauseMinutes.every(
      (n) =>
        typeof n === "number" &&
        Number.isFinite(n) &&
        n >= minPauseSeconds / 60 &&
        n <= maxPauseSeconds / 60,
    ) ||
    pauseMinutes[0] > pauseMinutes[1]
  )
    return bad("主动聊天间隔不正确");
  if (
    typeof smallTalkChance !== "number" ||
    !Number.isFinite(smallTalkChance) ||
    smallTalkChance < 0 ||
    smallTalkChance > 1
  )
    return bad("操作触发概率不正确");

  const tuning: Partial<PersonalityTuning> = {
    pauseMinutes: [pauseMinutes[0], pauseMinutes[1]],
    smallTalkChance,
    voice: tuningText(entry.voice, voiceLength),
    focus: tuningText(entry.focus, lineLength),
    reminder: tuningText(entry.reminder, lineLength),
  };
  if (label !== undefined) {
    tuning.label = tuningText(label, labelLength);
    if (/[\r\n]/.test(tuning.label)) return bad("性格名称不能换行");
  }
  if (icon !== undefined) {
    if (!isPersonalityIcon(icon)) return bad("请选择有效的性格图标");
    tuning.icon = icon;
  }
  if (proactive !== undefined) {
    if (typeof proactive !== "boolean") return bad("主动搭话开关不正确");
    tuning.proactive = proactive;
  }
  for (const key of ["smallTalkGuide", "lengthGuide", "repeatGuide"] as const) {
    if (entry[key] !== undefined)
      tuning[key] = tuningText(entry[key], voiceLength);
  }
  if (scenePrompts !== undefined) {
    if (!scenePrompts || typeof scenePrompts !== "object")
      return bad("搭话场景提示词不正确");
    const prompts = scenePrompts as Record<string, unknown>;
    const { welcome = defaultScenePrompts.welcome } = prompts;
    tuning.scenePrompts = {
      welcome: tuningText(welcome, voiceLength),
      timed: tuningText(prompts.timed, voiceLength),
      operation: tuningText(prompts.operation, voiceLength),
      finished: tuningText(prompts.finished, voiceLength),
    };
  }
  if (maxChars !== undefined) {
    if (
      typeof maxChars !== "number" ||
      !Number.isInteger(maxChars) ||
      maxChars < 1 ||
      maxChars > maxSmallTalkLength
    )
      return bad("搭话字数上限不正确");
    tuning.maxChars = maxChars;
  }
  if (recentCount !== undefined) {
    if (
      typeof recentCount !== "number" ||
      !Number.isInteger(recentCount) ||
      recentCount < 0 ||
      recentCount > maxRecentCount
    )
      return bad("避重条数不正确");
    tuning.recentCount = recentCount;
  }
  return tuning;
}

function readPersonalityOverrides(value: unknown): PersonalityOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return bad("性格调整格式不正确");
  const overrides: PersonalityOverrides = {};
  for (const [id, entry] of Object.entries(value)) {
    if (!isPersonality(id)) return bad("请选择有效的聊天性格");
    overrides[id] = readPersonalityTuning(entry);
  }
  return overrides;
}

export const defaultMascotSettings: MascotChatSettings = {
  providerId: "",
  model: "",
  persona: "quit_coach",
  personality: defaultPersonality,
};

type ChatSettings = MascotChatSettings & { agentReasoningEffort?: string };

function parseMascotSettings(value: string): ChatSettings {
  const settings = JSON.parse(value);
  return {
    ...settings,
    personality: isPersonality(settings.personality)
      ? settings.personality
      : defaultPersonality,
  };
}

export function globalTextModel({ providerId, model }: MascotChatSettings) {
  return providerId && model ? { providerId, model } : undefined;
}

export async function loadMascotSettings(db: DB): Promise<ChatSettings> {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = 'mascot_chat_settings'")
    .first<string>("value");
  return value ? parseMascotSettings(value) : defaultMascotSettings;
}

export async function saveMascotSettings(
  db: DB,
  body: Record<string, unknown>,
  stamp: string,
  agentReasoningEffort?: string,
): Promise<ChatSettings> {
  const changes: Partial<Omit<MascotChatSettings, "mascotPersona">> & {
    mascotPersona?: string | null;
    agentReasoningEffort?: string | null;
  } = {};
  if (body.persona !== undefined) {
    changes.persona = text(body.persona);
    await requireAiChatRole(db, changes.persona);
  }
  if (body.mascotPersona !== undefined) {
    changes.mascotPersona = text(body.mascotPersona) || null;
    if (changes.mascotPersona && changes.mascotPersona !== changes.persona)
      await requireAiChatRole(db, changes.mascotPersona);
  }
  for (const field of [
    "personalDiaryAccess",
    "careEnabled",
    "careDiary",
    "carePlans",
    "careRecurring",
    "carePersonalDiary",
  ] as const) {
    if (body[field] !== undefined) changes[field] = boolean(body[field]);
  }
  if (
    changes.carePersonalDiary &&
    !(
      changes.personalDiaryAccess ??
      (await loadMascotSettings(db)).personalDiaryAccess
    )
  )
    return bad("请先允许助手查阅「我的日记」");
  if (changes.personalDiaryAccess === false) changes.carePersonalDiary = false;
  if (body.mascotMemory !== undefined) {
    const memory = text(body.mascotMemory).trim();
    if (memory.length > 1000) return bad("长期记忆最多 1000 个字符");
    changes.mascotMemory = memory;
  }
  if (body.careIntervalDays !== undefined) {
    const days = body.careIntervalDays;
    if (days !== 1 && days !== 3 && days !== 7)
      return bad("请选择有效的关心频率");
    changes.careIntervalDays = days;
  }
  if (body.careTopics !== undefined) {
    if (!Array.isArray(body.careTopics) || body.careTopics.length > 10)
      return bad("最多设置 10 个话题");
    changes.careTopics = [
      ...new Set(
        body.careTopics.map((value) => {
          const topic = text(value).trim();
          if (!topic || topic.length > 24 || /[\r\n]/.test(topic))
            return bad("每个话题需为 1 至 24 个字符");
          return topic;
        }),
      ),
    ];
  }
  if (body.personality !== undefined) {
    if (!isPersonality(body.personality)) return bad("请选择有效的聊天性格");
    changes.personality = body.personality;
  }
  if (body.personalityOverrides !== undefined)
    changes.personalityOverrides = readPersonalityOverrides(
      body.personalityOverrides,
    );
  if (body.featureModels !== undefined) {
    const raw = body.featureModels;
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      return bad("功能模型配置格式不正确");
    const providers = await loadLlmProviders(db);
    changes.featureModels = {};
    for (const [key, value] of Object.entries(raw)) {
      const feature = modelFeatures.find((name) => name === key);
      if (
        !feature ||
        !value ||
        typeof value !== "object" ||
        Array.isArray(value)
      )
        return bad("请选择有效的功能和模型");
      const binding = {
        providerId: text(value.providerId).trim(),
        model: text(value.model).trim(),
      };
      selectLlmProvider(providers, binding);
      changes.featureModels[feature] = binding;
    }
  }
  if (body.providerId !== undefined || body.model !== undefined) {
    const providerId = text(body.providerId, "").trim();
    const model = text(body.model, "").trim();
    if (providerId || model) {
      const provider = await requireLlmProvider(db, { providerId, model });
      if (
        agentReasoningEffort !== undefined &&
        !getReasoningOptions(provider.protocol, model)?.levels.some(
          (level) => level === agentReasoningEffort,
        )
      )
        bad("当前模型不支持所选思考强度");
    }
    changes.agentReasoningEffort = agentReasoningEffort ?? null;
    changes.providerId = providerId;
    changes.model = model;
  }
  // Replace submitted maps so removed overrides don't survive JSON Merge Patch.
  const clear = {
    ...(changes.personalityOverrides && { personalityOverrides: null }),
    ...(changes.featureModels && { featureModels: null }),
  };
  const value = await db
    .prepare(
      `INSERT INTO settings(key, value, updated_at)
       VALUES('mascot_chat_settings', json_patch(?1, ?2), ?3)
       ON CONFLICT(key) DO UPDATE SET value = json_patch(
         json_patch(settings.value, ?4), ?2
       ), updated_at = excluded.updated_at
       RETURNING value`,
    )
    .bind(
      JSON.stringify(defaultMascotSettings),
      JSON.stringify(changes),
      stamp,
      JSON.stringify(clear),
    )
    .first<string>("value");
  return parseMascotSettings(value!);
}
