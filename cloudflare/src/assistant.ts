import type { MascotChatSettings } from "../../shared/contracts";
import {
  defaultPersonality,
  isPersonality,
  personalityLimits,
  type PersonalityOverrides,
} from "../../shared/mascotPersonalities.mjs";
import { bad, text } from "./domain";
import { requireLlmProvider } from "./llm";
import { requireAiChatRole } from "./aiChatRoles";

type DB = Pick<D1Database, "prepare">;

function readPersonalityOverrides(value: unknown): PersonalityOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return bad("性格调整格式不正确");
  const overrides: PersonalityOverrides = {};
  const { minPauseSeconds, maxPauseSeconds, lineLength, voiceLength } =
    personalityLimits;
  const tuningText = (value: unknown, max: number) => {
    if (typeof value !== "string" || !value.trim() || value.length > max)
      return bad("性格文案为空或超过长度限制");
    return value.trim();
  };
  for (const [id, entry] of Object.entries(value)) {
    if (!isPersonality(id) || !entry || typeof entry !== "object")
      return bad("请选择有效的聊天性格");
    const {
      pauseMinutes,
      smallTalkChance,
      voice,
      welcome,
      focus,
      reminder,
      smallTalkGuide,
    } = entry as Record<string, unknown>;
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
    overrides[id] = {
      pauseMinutes: [pauseMinutes[0], pauseMinutes[1]],
      smallTalkChance,
      voice: tuningText(voice, voiceLength),
      welcome: tuningText(welcome, lineLength),
      focus: tuningText(focus, lineLength),
      reminder: tuningText(reminder, lineLength),
      ...(smallTalkGuide !== undefined && {
        smallTalkGuide: tuningText(smallTalkGuide, voiceLength),
      }),
    };
  }
  return overrides;
}

const defaultMascotSettings: MascotChatSettings = {
  providerId: "",
  model: "",
  persona: "quit_coach",
  personality: defaultPersonality,
};

function parseMascotSettings(value: string): MascotChatSettings {
  const settings = JSON.parse(value);
  return {
    ...settings,
    personality: isPersonality(settings.personality)
      ? settings.personality
      : defaultPersonality,
  };
}

export async function loadMascotSettings(db: DB): Promise<MascotChatSettings> {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = 'mascot_chat_settings'")
    .first<string>("value");
  return value ? parseMascotSettings(value) : defaultMascotSettings;
}

export async function saveMascotSettings(
  db: DB,
  body: Record<string, unknown>,
  stamp: string,
): Promise<MascotChatSettings> {
  const changes: Partial<Omit<MascotChatSettings, "mascotPersona">> & {
    mascotPersona?: string | null;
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
  if (body.personality !== undefined) {
    if (!isPersonality(body.personality)) return bad("请选择有效的聊天性格");
    changes.personality = body.personality;
  }
  if (body.personalityOverrides !== undefined)
    changes.personalityOverrides = readPersonalityOverrides(
      body.personalityOverrides,
    );
  if (body.providerId !== undefined || body.model !== undefined) {
    const providerId = text(body.providerId, "").trim();
    const model = text(body.model, "").trim();
    if (providerId || model)
      await requireLlmProvider(db, { providerId, model });
    changes.providerId = providerId;
    changes.model = model;
  }
  // The override editor submits a replacement map. An empty map restores defaults.
  const value = await db
    .prepare(
      `INSERT INTO settings(key, value, updated_at)
       VALUES('mascot_chat_settings', json_patch(?1, ?2), ?3)
       ON CONFLICT(key) DO UPDATE SET value = json_patch(
         CASE WHEN json_type(?2, '$.personalityOverrides') = 'object'
           THEN json_remove(settings.value, '$.personalityOverrides')
           ELSE settings.value END,
         ?2
       ), updated_at = excluded.updated_at
       RETURNING value`,
    )
    .bind(JSON.stringify(defaultMascotSettings), JSON.stringify(changes), stamp)
    .first<string>("value");
  return parseMascotSettings(value!);
}
