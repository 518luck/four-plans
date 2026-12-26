import { DOUBAO_SPEECH_ID, modelKind } from "../../shared/modelCatalog.mjs";
import { logger } from "../../shared/logger";
import { httpErrorFields } from "./http";
import type {
  QuitAdvice,
  QuitAdviceFavorite,
  QuitAdviceSettings,
} from "../../shared/contracts";
import { loadQuitSummary, type QuitSummary } from "./quitSummary";
import { randomToken } from "./auth";
import { bad, HttpError, text, type Row } from "./domain";
import {
  loadLlmProviders,
  requestLlmText,
  type StoredLlmProvider,
} from "./llm";

type DB = Pick<D1Database, "prepare">;
type AdviceBinding = Pick<QuitAdviceSettings, "providerId" | "model">;

const BUILTIN_ADVICE: { category: string; text: string }[] = [
  {
    category: "抗瘾心理",
    text: "强烈想抽烟的冲动通常只会持续 10 到 15 分钟。先去倒杯水或深呼吸十次，浪头过去就赢了。",
  },
  {
    category: "清醒提醒",
    text: "从来没有“就抽这一根”这种事，那根烟只会重新唤醒大脑里沉睡的尼古丁受体，把前几天的忍耐推回原点。",
  },
  {
    category: "算笔明白账",
    text: "少买一包烟省下的钱，不是消失了，而是留在了你的钱包里，可以变成一顿好饭、一件喜欢的物品或一次旅行。",
  },
  {
    category: "身体变化",
    text: "停下香烟后，你的心率、血氧和呼吸道纤毛都在悄悄修复。身体一直在配合你，别在快见效的时候转身离开。",
  },
  {
    category: "抗瘾心理",
    text: "抽烟并不能真正缓解压力，它只是先制造了尼古丁戒断的焦躁，再靠抽烟暂时止住——真正的放松来自离开它。",
  },
  {
    category: "清醒提醒",
    text: "遇到烦躁或卡住的时候，过去习惯顺手点烟，但其实站起来走两分钟、洗把脸，比吸进一口焦油更能让人清醒。",
  },
  {
    category: "生活感受",
    text: "衣服、手指和呼吸里不再有散不掉的烟味，清晨醒来喉咙不再干涩发紧，这就是无烟生活最直接的回报。",
  },
  {
    category: "自我鼓励",
    text: "戒烟不是在忍受失去一个老习惯，而是在夺回对自己注意力和身体的掌控权。你已经比昨天更自由了一点。",
  },
  {
    category: "抗瘾心理",
    text: "无聊、饭后、熬夜时最容易手痒，这不是你意志力差，只是旧的条件反射在敲门，不开门它就会慢慢走掉。",
  },
  {
    category: "身体变化",
    text: "每一小时没有吸入一氧化碳，你的血液就能多携带一份新鲜氧气流向大脑和肌肉，疲惫感也会逐渐减轻。",
  },
  {
    category: "清醒提醒",
    text: "此刻哪怕特别想抽，也先等 5 分钟再做决定。很多冲动在拖延的几分钟里自己就散了。",
  },
  {
    category: "自我鼓励",
    text: "坚持的意义在于，以后每次想到“我连烟都戒掉了”，遇到其他难啃的事时，你都会对自己多一分笃定。",
  },
  {
    category: "真实改变",
    text: "停烟几天后早上醒来，嘴巴不再苦涩发黏，刷牙时也不再一阵阵干呕——光是清晨这一口气，就值回票价。",
  },
  {
    category: "真实改变",
    text: "不再每隔一小时就心神不宁地找打火机和吸烟区，专注力和工作连贯度回来了，时间真正回到了你自己手里。",
  },
  {
    category: "真实改变",
    text: "一两个月后爬楼梯、快走时呼吸会变得深而轻盈，饭菜的香气也会变得鲜明许多，这就是身体给你的直接奖赏。",
  },
  {
    category: "真实改变",
    text: "戒烟省下来的不只是买烟的钱，更是少了反复看呼吸科、买含片和洗外套烟味的隐形开销，睡眠也会安稳许多。",
  },
];

export async function loadAdviceSettings(db: DB): Promise<QuitAdviceSettings> {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = 'quit_advice_settings'")
    .first<string>("value");
  return value
    ? JSON.parse(value)
    : { enabled: false, providerId: "", model: "" };
}

async function resolveAdviceBinding(db: DB, binding: AdviceBinding) {
  if (!binding.providerId) return null;
  const providers = await loadLlmProviders(db);
  const provider = providers.find(({ id }) => id === binding.providerId);
  if (
    !provider?.apiKey ||
    !provider.baseUrl ||
    provider.id === DOUBAO_SPEECH_ID
  )
    return null;
  const model = binding.model || provider.defaultModel;
  return model &&
    modelKind(provider.models.find((m) => m.id === model) ?? { id: model }) ===
      "text"
    ? { provider, model }
    : null;
}

export async function saveAdviceSettings(
  db: DB,
  settings: QuitAdviceSettings,
  stamp: string,
) {
  if (settings.enabled && !(await resolveAdviceBinding(db, settings))) {
    bad("请选择已配置 API Key 的模型供应商，并填写模型");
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
  const target = await loadEnabledBinding(db);
  if (!target) {
    throw new HttpError(
      400,
      "请先在个人设置中启用 AI 戒烟劝告并选择模型",
      "ai_not_configured",
    );
  }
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
      );
    }
    let parsed;
    try {
      parsed = JSON.parse(
        reply.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, ""),
      );
    } catch {
      parsed = null;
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
      );
    }
    if (!context.recent.some((item) => item.text === text))
      return { title, text };
  }
  throw new HttpError(
    502,
    "这次生成的建议与最近的重复，请再试一次",
    "ai_invalid",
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

function pickBuiltinAdvice(
  excludeText: string,
  now: Date,
  fallbackReason?: string,
): QuitAdvice {
  const candidates = BUILTIN_ADVICE.filter((item) => item.text !== excludeText);
  const pool = candidates.length ? candidates : BUILTIN_ADVICE;
  const bytes = crypto.getRandomValues(new Uint32Array(1));
  const picked = pool[bytes[0] % pool.length];
  return {
    id: `builtin-${randomToken(6)}`,
    text: picked.text,
    category: picked.category,
    source: "builtin",
    ...(fallbackReason ? { fallbackReason } : {}),
    createdAt: now.toISOString(),
  };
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
    maxTokens: 180,
    temperature: 0.9,
  });
  const cleaned = cleanAdviceText(reply);
  if (!cleaned) {
    throw new HttpError(400, "模型未返回有效劝告内容", "ai_empty");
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
  if (!target)
    throw new HttpError(400, "请选择已配置 API Key 的模型供应商，并填写模型");
  return requestAiAdvice(target, await loadQuitSummary(db), now);
}

export async function generateQuitAdvice(
  db: DB,
  now: Date,
  excludeText = "",
): Promise<QuitAdvice> {
  const target = await loadEnabledBinding(db);
  if (!target) return pickBuiltinAdvice(excludeText, now);
  const state = await loadQuitSummary(db);
  try {
    return await requestAiAdvice(target, state, now, excludeText);
  } catch (err) {
    logger.error({
      event: "quit.advice_failed",
      ...httpErrorFields(err),
    });
    return pickBuiltinAdvice(
      excludeText,
      now,
      "AI 接口暂不可用，已切换为精选戒烟劝告",
    );
  }
}
