import type {
  GeneratedSmallTalk,
  SmallTalkScene,
} from "../../shared/contracts";
import {
  canInitiateChat,
  isPersonality,
  personalities,
  personalityLimits,
  personalityTuning,
} from "../../shared/mascotPersonalities.mjs";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import { loadMascotSettings } from "./assistant";
import { equal } from "./auth";
import { bad, HttpError } from "./domain";
import { requestLlmText, requireLlmProvider } from "./llm";
import { resolveMascotRole } from "./aiChatRoles";

const scenes = {
  timed: "用户停留在计划总览。简单打招呼，或问用户现在是否想一起梳理计划。",
  operation: "用户刚在计划界面做了一个操作。具体操作和目的未知，此时适合轻声表示可以帮忙。",
  finished: "今日计划里的任务都标记为完成。简单祝贺这一进展即可。",
} satisfies Record<SmallTalkScene, string>;

async function smallTalkProof(
  sessionToken: string,
  scene: SmallTalkScene,
  text: string,
) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(sessionToken),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(JSON.stringify(["mascot-small-talk", scene, text])),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function isScene(value: unknown): value is SmallTalkScene {
  return typeof value === "string" && Object.hasOwn(scenes, value);
}

export async function verifySmallTalk(
  value: Record<string, unknown>,
  sessionToken: string,
) {
  const { scene, text, proof } = value;
  if (
    !isScene(scene) ||
    typeof text !== "string" ||
    !text ||
    text.length > personalityLimits.lineLength ||
    typeof proof !== "string" ||
    !/^[0-9a-f]{64}$/.test(proof) ||
    !equal(proof, await smallTalkProof(sessionToken, scene, text))
  )
    return bad("无效的搭话内容");
  return text;
}

export async function generateSmallTalk(
  db: Pick<D1Database, "prepare">,
  input: Record<string, unknown>,
  sessionToken: string,
  now: Date,
  signal: AbortSignal,
): Promise<GeneratedSmallTalk> {
  const { scene, recent, preview } = input;
  if (!isScene(scene)) return bad("无效的搭话场景");
  if (
    recent !== undefined &&
    (!Array.isArray(recent) ||
      recent.length > 6 ||
      recent.some(
        (line) =>
          typeof line !== "string" ||
          line.length > personalityLimits.lineLength,
      ))
  )
    return bad("无效的近期搭话");
  const settings = await loadMascotSettings(db);
  if (!settings.providerId || !settings.model)
    return bad("请先在 AI 聊天设置中配置聊天模型");
  let personality = settings.personality;
  let tuning = personalityTuning(personality, settings.personalityOverrides);
  if (preview !== undefined) {
    const { id, voice, guide } = (preview ?? {}) as Record<string, unknown>;
    if (
      !isPersonality(id) ||
      typeof voice !== "string" ||
      !voice.trim() ||
      voice.length > personalityLimits.voiceLength ||
      typeof guide !== "string" ||
      guide.length > personalityLimits.voiceLength
    )
      return bad("无效的性格预览参数");
    personality = id;
    tuning = { ...tuning, voice, smallTalkGuide: guide };
  }
  if (!canInitiateChat(personality)) return bad("沉默寡言不会主动搭话");
  const provider = await requireLlmProvider(db, settings);
  const { role } = await resolveMascotRole(db, settings);
  const spec = provider.models.find(({ id }) => id === settings.model);
  const text = (
    await requestLlmText(provider, settings.model, {
      system: [
        "你是四格计划的陪伴玩偶。只输出一句简短、自然的口语。",
        "用户还没开口，搭话要轻一点。只提场景明确给出的事实。时间只用来选择合适的问候。不要猜测用户的习惯、作息或操作意图，也不要追问无关的二选一问题。",
        "近期搭话仅用于避重。换一个话题或角度，不要改写近期说过的句子。",
        `只参考以下性格的语气，保持一句话：「${personalities[personality].label}」。${tuning.voice}`,
        role.enabled &&
          `当前角色是「${role.name}」。只参考其中适合主动搭话的语气，话题以场景为准：${role.instructions}`,
        tuning.smallTalkGuide &&
          `用户偏好的搭话方向是 ${tuning.smallTalkGuide}`,
      ]
        .filter(Boolean)
        .join("\n"),
      user: JSON.stringify({
        场景: scenes[scene],
        北京时间: now.toLocaleTimeString("zh-CN", {
          timeZone: "Asia/Shanghai",
          hour: "2-digit",
          minute: "2-digit",
        }),
        近期搭话: recent ?? [],
      }),
      maxOutputTokens: spec?.maxOutputTokens,
      reasoningEffort: getReasoningOptions(provider.protocol, settings.model)
        ?.levels[0],
      timeoutMs: 15_000,
      signal,
    })
  )
    .replace(/\s+/g, " ")
    .trim();
  if (
    !text ||
    text.length > personalityLimits.lineLength ||
    recent?.includes(text)
  )
    throw new HttpError(
      502,
      "模型没有生成新的简短搭话，可以再试一次",
      "ai_empty",
    );
  return {
    kind: "smallTalk",
    scene,
    text,
    proof: await smallTalkProof(sessionToken, scene, text),
  };
}
