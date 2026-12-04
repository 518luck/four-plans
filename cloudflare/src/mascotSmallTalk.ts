import type {
  GeneratedSmallTalk,
  SmallTalkScene,
} from "../../shared/contracts";
import {
  isPersonality,
  personalities,
  personalityLimits,
  personalityTuning,
} from "../../shared/mascotPersonalities.mjs";
import { loadMascotSettings } from "./assistant";
import { equal } from "./auth";
import { bad, HttpError } from "./domain";
import { requestLlmText, requireLlmProvider } from "./llm";
import { requireAiChatRole } from "./aiChatRoles";

const scenes = {
  timed: "用户正在浏览计划，到了适合搭话的时间。",
  operation: "用户刚在计划界面做了一个操作，具体操作未知。",
  finished: "用户做完了今天的计划，可以简短回应这个进展。",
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
  const provider = await requireLlmProvider(db, settings);
  const role = settings.mascotPersona
    ? await requireAiChatRole(db, settings.mascotPersona)
    : null;
  const spec = provider.models.find(({ id }) => id === settings.model);
  const text = (
    await requestLlmText(provider, settings.model, {
      system: [
        "你是四格计划的陪伴玩偶。用自然的简体中文主动搭一句话，只输出一句短话，可问一个轻松的问题。",
        "依据场景自然起话题。避免套话、连续追问、编造用户经历或声称知道未提供的具体操作。",
        "近期搭话仅用于避重。换一个话题或角度，不要改写近期说过的句子。",
        `当前性格是「${personalities[personality].label}」。${tuning.voice}`,
        role &&
          `当前角色是「${role.name}」。参考其中适合主动搭话的语气和话题：${role.instructions}`,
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
      maxTokens: 96,
      maxOutputTokens: spec?.maxOutputTokens,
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
