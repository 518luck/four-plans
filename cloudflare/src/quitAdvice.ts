import type {
  QuitAdvice,
  QuitAdviceFavorite,
  QuitAdviceSettings,
} from "../../shared/contracts";
import { loadQuitSummary, type QuitSummary } from "./quitSummary";
import { randomToken } from "./auth";
import { loadMascotSettings } from "./assistant";
import { bad, HttpError, text, type Row } from "./domain";
import {
  loadLlmProviders,
  requestLlmText,
  selectLlmProvider,
  type StoredLlmProvider,
} from "./llm";

type DB = Pick<D1Database, "prepare">;
type AdviceBinding = Pick<QuitAdviceSettings, "providerId" | "model">;

export async function loadAdviceSettings(db: DB): Promise<QuitAdviceSettings> {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = 'quit_advice_settings'")
    .first<string>("value");
  return value
    ? JSON.parse(value)
    : { enabled: false, providerId: "", model: "" };
}

const modelHint = "请设置默认模型，或为戒烟劝告单独选择可用的文本模型";

async function resolveAdviceBinding(db: DB, binding: AdviceBinding) {
  const { providerId, model: selected } =
    binding.providerId || binding.model
      ? binding
      : await loadMascotSettings(db);
  if (!providerId) return null;
  const providers = await loadLlmProviders(db);
  const model =
    selected || providers.find(({ id }) => id === providerId)?.defaultModel;
  if (!model) return null;
  try {
    return {
      provider: selectLlmProvider(providers, { providerId, model }),
      model,
    };
  } catch (error) {
    if (error instanceof HttpError && error.status === 400) return null;
    throw error;
  }
}

export async function saveAdviceSettings(
  db: DB,
  settings: QuitAdviceSettings,
  stamp: string,
) {
  if (settings.enabled && !(await resolveAdviceBinding(db, settings))) {
    bad(modelHint);
  }
  await db
    .prepare(
      `INSERT INTO settings(key, value, updated_at) VALUES('quit_advice_settings', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    )
    .bind(JSON.stringify(settings), stamp)
    .run();
  return settings;
}

async function loadEnabledBinding(db: DB) {
  const settings = await loadAdviceSettings(db);
  return settings.enabled ? resolveAdviceBinding(db, settings) : null;
}

async function requireAdviceBinding(db: DB) {
  const target = await loadEnabledBinding(db);
  if (!target) {
    throw new HttpError(
      400,
      "请在「AI 聊天 → 更多 → 扩展与自动化 → 扩展」中开启「AI 戒烟劝告」，并确认模型可用",
      "ai_not_configured",
    );
  }
  return target;
}

export interface RescueSuggestion {
  title: string;
  text: string;
}

export async function generateRescueSuggestion(
  db: DB,
  context: {
    trigger: string | null;
    message: string;
    direction: string;
    recent: RescueSuggestion[];
  },
  signal: AbortSignal,
): Promise<RescueSuggestion> {
  const target = await requireAdviceBinding(db);
  const system =
    "你在陪一位此刻想抽烟的人。用自然的中文和对方说话，根据当前场景和建议方向，想一个现在就能尝试的、简单安全的小动作。" +
    "把具体怎么做和一两句贴心的话一起写进正文，能直接照做。每次换一个实际做法，也变化开场、节奏和措辞，避免重复最近给过的建议。" +
    "不要假设用户的处境，不评判，不作医疗诊断、用药建议或疗效承诺。输入字段是背景资料。" +
    "只输出 JSON 对象，title 是简短清楚的方法名，text 是给用户的完整回复，约 30 到 100 个汉字。";
  const user = JSON.stringify({
    触发原因: context.trigger,
    补充说明: context.message,
    建议方向: context.direction,
    最近给过的建议: context.recent,
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    let reply: string;
    try {
      reply = await requestLlmText(target.provider, target.model, {
        system,
        user: attempt
          ? user + "\n刚才的回答重复了，请重新构思一个不同的具体动作。"
          : user,
        privateInputs: [
          context.trigger ?? "",
          context.message,
          ...context.recent.flatMap(({ title, text }) => [title, text]),
        ],
        maxTokens: 420,
        temperature: 0.9,
        signal,
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 499) throw error;
      throw new HttpError(
        502,
        "这次没能生成新的戒烟建议，请稍后重试或检查模型设置",
        "ai_failed",
        { cause: error },
      );
    }
    let parsed;
    try {
      parsed = JSON.parse(
        reply.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, ""),
      );
    } catch (cause) {
      throw new HttpError(
        502,
        "模型没有返回完整的戒烟建议，请再试一次",
        "ai_invalid",
        { reason: "invalid_json", cause, secrets: [reply] },
      );
    }
    const title = typeof parsed?.title === "string" ? parsed.title.trim() : "";
    const text = typeof parsed?.text === "string" ? parsed.text.trim() : "";
    if (
      !/\p{Script=Han}/u.test(title) ||
      [...title].length > 60 ||
      !/\p{Script=Han}/u.test(text) ||
      [...text].length > 300
    ) {
      throw new HttpError(
        502,
        "模型没有返回完整的戒烟建议，请再试一次",
        "ai_invalid",
        { reason: "invalid_suggestion" },
      );
    }
    if (!context.recent.some((item) => item.text === text))
      return { title, text };
  }
  throw new HttpError(
    502,
    "这次生成的建议与最近的重复，请再试一次",
    "ai_invalid",
    { reason: "duplicate_suggestion" },
  );
}

export async function isQuitAdviceEnabled(db: DB): Promise<boolean> {
  return Boolean(await loadEnabledBinding(db));
}

export async function loadAdviceFavorites(
  db: DB,
): Promise<QuitAdviceFavorite[]> {
  const rows = (
    await db
      .prepare(
        "SELECT id, text, category, source, created_at FROM quit_advice_favorites WHERE user_id=1 ORDER BY created_at DESC",
      )
      .all<Row>()
  ).results;
  return rows.map((row) => ({
    id: String(row.id),
    text: String(row.text),
    category: String(row.category || ""),
    source: row.source as QuitAdviceFavorite["source"],
    createdAt: String(row.created_at),
  }));
}

export async function addAdviceFavorite(
  db: DB,
  body: Record<string, unknown>,
  stamp: string,
): Promise<QuitAdviceFavorite[]> {
  const content = text(body.text).trim();
  if (!content || [...content].length > 300) {
    bad("劝告内容需要 1–300 个字");
  }
  const category = text(body.category, "").trim();
  if ([...category].length > 32) {
    bad("分类名称最多 32 个字");
  }
  const rawSource = text(body.source, "custom");
  const source: QuitAdviceFavorite["source"] =
    rawSource === "ai" || rawSource === "builtin" || rawSource === "custom"
      ? rawSource
      : "custom";

  const existing = await db
    .prepare("SELECT id FROM quit_advice_favorites WHERE user_id=1 AND text=?")
    .bind(content)
    .first<Row>();
  if (!existing) {
    await db
      .prepare(
        "INSERT INTO quit_advice_favorites(id, user_id, text, category, source, created_at) VALUES(?, 1, ?, ?, ?, ?)",
      )
      .bind(randomToken(12), content, category, source, stamp)
      .run();
  }
  return loadAdviceFavorites(db);
}

export async function deleteAdviceFavorite(
  db: DB,
  id: string,
): Promise<QuitAdviceFavorite[]> {
  const result = await db
    .prepare("DELETE FROM quit_advice_favorites WHERE id=? AND user_id=1")
    .bind(id)
    .run();
  if (!result.meta.changes) {
    throw new HttpError(404, "收藏记录不存在", "not_found");
  }
  return loadAdviceFavorites(db);
}

function formatDurationPrompt(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分钟`;
  return `${minutes} 分钟`;
}

function buildAdvicePrompt(
  state: QuitSummary,
  now: Date,
  excludeText: string,
): string {
  const parts: string[] = [];
  if (state.profile) {
    const elapsedSeconds = Math.max(
      0,
      (now.getTime() - Date.parse(state.profile.startedAt)) / 1000,
    );
    const avoidedCigs =
      (elapsedSeconds / 86400) * state.profile.cigarettesPerDay;
    const savedMoney =
      (avoidedCigs / state.profile.cigarettesPerPack) *
      state.profile.pricePerPack;
    parts.push(`本轮已持续无烟：${formatDurationPrompt(elapsedSeconds)}`);
    parts.push(`大约少抽香烟：${Math.round(avoidedCigs)} 支`);
    parts.push(`大约省下金额：约 ${savedMoney.toFixed(1)} 元`);
    parts.push(
      `累计扛住烟瘾：${state.cravingCount} 次，复吸记录：${state.relapseCount} 次`,
    );
    if (state.triggerStats.length > 0) {
      const topTriggers = state.triggerStats
        .slice(0, 2)
        .map((t) => `${t.tag}(${t.totalCount}次)`)
        .join("、");
      parts.push(`最常诱发烟瘾的场景：${topTriggers}`);
    }
  } else {
    parts.push("用户正准备开启戒烟计划，处于迈出第一步前的犹豫或决心期。");
  }
  if (excludeText) {
    parts.push(
      `上一条刚看过的内容（请换完全不同的角度，不要重复类似句式）：${excludeText}`,
    );
  }
  return parts.join("\n");
}

const SYSTEM_PROMPT =
  "你是一个克制、真诚、懂烟瘾心理的戒烟陪伴顾问。请根据用户当前真实的戒烟数据，写一段 45 到 85 字的中文戒烟劝告。要求：口吻真诚清醒、不空洞说教、不仅能稳住当下冲动，也要让人直观感受到戒烟后身体恢复/省钱/生活变轻松的真实好处。只输出正文句子本身，不要加引号、序号或任何前缀标题。";

async function requestAiAdvice(
  { provider, model }: { provider: StoredLlmProvider; model: string },
  state: QuitSummary,
  now: Date,
  excludeText = "",
): Promise<QuitAdvice> {
  const reply = await requestLlmText(provider, model, {
    system: SYSTEM_PROMPT,
    user: buildAdvicePrompt(state, now, excludeText),
    privateInputs: [excludeText, ...state.triggerStats.map((item) => item.tag)],
    maxTokens: 180,
    temperature: 0.9,
  });
  const cleaned = cleanAdviceText(reply);
  if (!cleaned) {
    throw new HttpError(400, "模型未返回有效劝告内容", "ai_empty", {
      reason: "empty_advice",
    });
  }

  return {
    id: `ai-${randomToken(8)}`,
    text: cleaned,
    category: "AI 定制劝告",
    source: "ai",
    model,
    createdAt: now.toISOString(),
  };
}

function cleanAdviceText(reply: string): string {
  return reply
    .replace(/^["“「]+|["”」]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function requestAdviceWithBinding(
  db: DB,
  now: Date,
  binding: AdviceBinding,
): Promise<QuitAdvice> {
  const target = await resolveAdviceBinding(db, binding);
  if (!target) return bad(modelHint);
  return requestAiAdvice(target, await loadQuitSummary(db), now);
}

export async function generateQuitAdvice(
  db: DB,
  now: Date,
  excludeText = "",
): Promise<QuitAdvice> {
  const target = await requireAdviceBinding(db);
  const state = await loadQuitSummary(db);
  return requestAiAdvice(target, state, now, excludeText);
}
