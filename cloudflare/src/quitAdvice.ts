import type {
  QuitAdvice,
  QuitAdviceFavorite,
  QuitAdviceProtocol,
  QuitAdviceSettings,
  QuitState,
} from "../../shared/contracts";
import { randomToken } from "./auth";
import { bad, HttpError, text, type Row } from "./domain";

type DB = Pick<D1Database, "prepare" | "batch">;

type StoredAdviceConfig = {
  enabled: boolean;
  protocol: QuitAdviceProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
};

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

function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "****";
  return `${key.slice(0, 3)}****${key.slice(-4)}`;
}

function normalizeEndpoint(
  rawUrl: string,
  suffix: string,
  versionedPath: RegExp,
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new HttpError(400, "请填写有效的模型 API 地址");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpError(400, "模型 API 地址仅支持 http 或 https");
  }
  const path = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = path.endsWith(suffix)
    ? path
    : `${path}${versionedPath.test(path) ? "" : "/v1"}${suffix}`;
  return parsed.toString();
}

function normalizeOpenAiEndpoint(rawUrl: string): string {
  return normalizeEndpoint(
    rawUrl,
    "/chat/completions",
    /\/(?:v\d+(?:beta)?|openai)$/,
  );
}

function normalizeAnthropicEndpoint(rawUrl: string): string {
  return normalizeEndpoint(rawUrl, "/messages", /\/v\d+$/);
}

export function normalizeAdviceEndpoint(
  rawUrl: string,
  protocol: QuitAdviceProtocol,
): string {
  return protocol === "anthropic"
    ? normalizeAnthropicEndpoint(rawUrl)
    : normalizeOpenAiEndpoint(rawUrl);
}

export function parseAdviceProtocol(
  value: unknown,
  fallback: QuitAdviceProtocol = "openai",
): QuitAdviceProtocol {
  if (value === undefined) return fallback;
  if (value === "openai" || value === "anthropic") return value;
  throw new HttpError(400, "请选择有效的模型接口协议");
}

export async function loadAdviceConfig(db: DB): Promise<StoredAdviceConfig> {
  const rows = (
    await db
      .prepare(
        "SELECT key, value FROM settings WHERE key IN ('quit_ai_enabled', 'quit_ai_protocol', 'quit_ai_base_url', 'quit_ai_model', 'quit_ai_api_key')",
      )
      .all<Row>()
  ).results;
  const config: StoredAdviceConfig = {
    enabled: false,
    protocol: "openai",
    baseUrl: "",
    model: "",
    apiKey: "",
  };
  for (const row of rows) {
    const k = String(row.key);
    const v = String(row.value);
    if (k === "quit_ai_enabled") config.enabled = v === "true";
    if (k === "quit_ai_protocol")
      config.protocol = v === "anthropic" ? v : "openai";
    if (k === "quit_ai_base_url") config.baseUrl = v;
    if (k === "quit_ai_model") config.model = v;
    if (k === "quit_ai_api_key") config.apiKey = v;
  }
  return config;
}

export function toPublicAdviceSettings(
  config: StoredAdviceConfig,
): QuitAdviceSettings {
  return {
    enabled: config.enabled,
    protocol: config.protocol,
    baseUrl: config.baseUrl,
    model: config.model,
    hasApiKey: !!config.apiKey,
    apiKeyMasked: config.apiKey ? maskApiKey(config.apiKey) : undefined,
  };
}

export async function saveAdviceConfig(
  db: DB,
  config: StoredAdviceConfig,
  stamp: string,
): Promise<void> {
  const settings = {
    quit_ai_enabled: config.enabled ? "true" : "false",
    quit_ai_protocol: config.protocol,
    quit_ai_base_url: config.baseUrl,
    quit_ai_model: config.model,
    quit_ai_api_key: config.apiKey,
  };
  await db.batch(
    Object.entries(settings).map(([key, value]) =>
      db
        .prepare(
          "INSERT INTO settings(key, value, updated_at) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
        )
        .bind(key, value, stamp),
    ),
  );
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

function buildAdvicePrompt(state: QuitState, now: Date, excludeText: string): string {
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
    parts.push(`累计扛住烟瘾：${state.cravingCount} 次，复吸记录：${state.relapseCount} 次`);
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
    parts.push(`上一条刚看过的内容（请换完全不同的角度，不要重复类似句式）：${excludeText}`);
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

function joinAdviceTextBlocks(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((block: { type?: unknown; text?: unknown } | null) =>
      block?.type === "text" && typeof block.text === "string"
        ? block.text
        : "",
    )
    .join("");
}

export async function requestAiAdvice(
  config: StoredAdviceConfig,
  state: QuitState,
  now: Date,
  excludeText = "",
): Promise<QuitAdvice> {
  const endpoint = normalizeAdviceEndpoint(config.baseUrl, config.protocol);
  const anthropic = config.protocol === "anthropic";
  const userMessage = {
    role: "user",
    content: buildAdvicePrompt(state, now, excludeText),
  };
  const body = { model: config.model, max_tokens: 180 };
  const headers = new Headers({ "Content-Type": "application/json" });
  if (anthropic) {
    headers.set("x-api-key", config.apiKey);
    headers.set("anthropic-version", "2023-06-01");
  } else {
    headers.set("Authorization", `Bearer ${config.apiKey}`);
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(
      anthropic
        ? { ...body, system: SYSTEM_PROMPT, messages: [userMessage] }
        : {
            ...body,
            temperature: 0.9,
            messages: [{ role: "system", content: SYSTEM_PROMPT }, userMessage],
          },
    ),
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    throw new HttpError(
      400,
      `模型接口返回错误 (HTTP ${response.status})${errBody ? `: ${errBody.slice(0, 120)}` : ""}`,
      "ai_failed",
    );
  }

  const data = (await response.json().catch(() => null)) as {
    content?: unknown;
    choices?: Array<{ message?: { content?: unknown } }>;
  } | null;
  const content = anthropic
    ? data?.content
    : data?.choices?.[0]?.message?.content;
  const rawContent =
    !anthropic && typeof content === "string"
      ? content
      : joinAdviceTextBlocks(content);
  const cleaned = rawContent
    .trim()
    .replace(/^["“「]+|["”」]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) {
    throw new HttpError(400, "模型未返回有效劝告内容", "ai_empty");
  }

  return {
    id: `ai-${randomToken(8)}`,
    text: cleaned,
    category: "AI 定制劝告",
    source: "ai",
    model: config.model,
    createdAt: now.toISOString(),
  };
}

export async function generateQuitAdvice(
  db: DB,
  state: QuitState,
  now: Date,
  excludeText = "",
): Promise<QuitAdvice> {
  const config = await loadAdviceConfig(db);
  if (!config.enabled || !config.baseUrl || !config.model || !config.apiKey) {
    return pickBuiltinAdvice(excludeText, now);
  }
  try {
    return await requestAiAdvice(config, state, now, excludeText);
  } catch (err) {
    console.error(
      "quit advice ai failed",
      err instanceof Error ? err.message : "unknown",
    );
    return pickBuiltinAdvice(
      excludeText,
      now,
      "AI 接口暂不可用，已切换为精选戒烟劝告",
    );
  }
}
