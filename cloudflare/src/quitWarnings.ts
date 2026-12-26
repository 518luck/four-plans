import { readUpstreamJson, upstreamDetails, upstreamError } from "./upstream";
import type {
  QuitWarningItem,
  QuitWarningMode,
  QuitWarningsResponse,
} from "../../shared/contracts";
import { logger } from "../../shared/logger";
import { HttpError } from "./domain";
import { httpErrorFields } from "./http";

const WIKIMEDIA_API = "https://commons.wikimedia.org/w/api.php";
const USER_AGENT =
  "FourPlansApp/1.0 (https://github.com/four-plans; quit-smoking-warning-gallery)";

const ALLOWED_IMAGE_HOSTS = new Set([
  "upload.wikimedia.org",
  "thumb.wikimedia.org",
]);

const CACHE_TTL_MS = 20 * 60 * 1000;

interface WarningSourceSpec {
  category: string;
  tag: string;
  summary: string;
  detailNote: string;
  /** 分类名或单文件清单 */
  type: "category" | "titles";
  query: string;
}

const WARNING_SOURCE_SPECS: WarningSourceSpec[] = [
  {
    category: "健康肺 vs 烟民肺",
    tag: "焦油黑化对比",
    summary: "直观对比健康肺叶与长期吸烟者焦油沉积、炭黑萎缩的肺组织。",
    detailNote:
      "香烟燃烧产生的焦油和一氧化碳会持续附着在肺泡与支气管壁上，长期累积令肺组织发黑变硬并损失呼吸弹性。",
    type: "titles",
    query:
      "File:Healthy lung-smokers lung.jpg|File:Human lungs smoker vs non smoker.jpg",
  },
  {
    category: "焦油与炭末黑肺",
    tag: "炭末沉积",
    summary:
      "吸入烟尘与焦油远超纤毛清理上限，导致炭末永久沉着并诱发肺间质纤维化。",
    detailNote:
      "肺间质与淋巴管周围沉积的黑色炭末微粒难以被代谢排出，伴随慢性炎症与不可逆肺功能下降。",
    type: "category",
    query: "Category:Gross_pathology_of_black_lung_disease",
  },
  {
    category: "肺气肿与肺大泡",
    tag: "肺泡破裂空洞",
    summary:
      "肺泡壁破裂融合形成大量不可逆空腔或肺大泡，造成严重换气不足与憋喘。",
    detailNote:
      "吸烟是慢性阻塞性肺疾病与肺气肿的最主要诱因，一旦肺泡壁被破坏并形成蜂窝状空洞便无法恢复原状。",
    type: "category",
    query: "Category:Gross_pathology_of_pulmonary_emphysema",
  },
  {
    category: "吸烟相关性肺鳞癌",
    tag: "重度病变警示",
    summary: "烟草致癌物反复刺激支气管黏膜，易诱发大气道附近实体恶性肿瘤。",
    detailNote:
      "多环芳烃与亚硝胺等致癌物长期损伤支气管上皮，肺鳞癌与长期吸烟密切相关；越早戒烟，风险下降越显著。",
    type: "category",
    query: "Category:Gross_pathology_of_squamous-cell_carcinoma_of_the_lung",
  },
];

const RECOVERY_SOURCE_SPECS: WarningSourceSpec[] = [
  {
    category: "呼吸道纤毛再生",
    tag: "纤毛清扫重启",
    summary:
      "戒烟 1 个月左右，曾被烟雾熏瘫的纤毛重新长出并清扫黏液与焦油残留。",
    detailNote:
      "支气管上皮表面的密集纤毛是肺部天然清道夫。停止吸烟数周后纤毛恢复整齐摆动，晨咳、痰多和胸闷都会随之明显缓解。",
    type: "category",
    query: "Category:Bronchiolar_cilia",
  },
  {
    category: "健康肺叶本来面貌",
    tag: "守住干净肺叶",
    summary:
      "正常健康肺叶柔软有弹性、血氧交换畅通——戒烟正是在守住这份轻松呼吸。",
    detailNote:
      "每一小时远离一氧化碳和焦油，血液携氧能力就多恢复一分，肺泡毛细血管循环和全身精力状态也会逐渐回到正常水平。",
    type: "titles",
    query:
      'File:NORMAL LUNG USED FOR COMPARISON WITH "BLACK LUNG." (FROM THE DOCUMERICA-1 EXHIBITION. FOR OTHER IMAGES IN THIS... - NARA - 553032.jpg|File:NORMAL LUNG, SHOWN FOR COMPARISON WITH LUNG AFFECTED BY BLACK-LUNG DISEASE. (FROM THE SITES EXHIBITION. FOR OTHER... - NARA - 553850.jpg|File:Ciliated epithelium from the human windpipe. Wellcome M0011238.jpg',
  },
  {
    category: "健康肺泡结构",
    tag: "血氧高效交换",
    summary:
      "通畅洁净的肺泡囊让吸入的每一口氧气顺畅进入血液，告别浑身沉重疲惫。",
    detailNote:
      "减少烟雾刺激后，支气管逐渐舒张、肺泡弹性减缓流失，日常快走、爬楼和夜间睡眠的含氧舒适度都会明显提高。",
    type: "category",
    query: "Category:Pulmonary_alveoli",
  },
  {
    category: "认识肺部结构",
    tag: "肺叶与胸膜",
    summary: "从肺叶、肺段到胸膜，看看双肺在胸腔里的结构。",
    detailNote:
      "右肺有三个肺叶，左肺有两个肺叶。肺叶还可划分为肺段，每个肺段都有通向它的支气管分支。",
    type: "titles",
    query: [
      "File:2312 Gross Anatomy of the Lungs.jpg",
      "File:2313 The Lung Pleurea.jpg",
      "File:Human Lungs (NIH BioArt 231 - 630887).png",
      "File:3d model of lungs airways ribs.jpg",
      "File:Bronchopulmonary segments.png",
      "File:Lung structure normal.jpg",
    ].join("|"),
  },
  {
    category: "空气经过的路径",
    tag: "气管与支气管",
    summary: "从鼻腔到肺部，看看空气经过哪些通道。",
    detailNote:
      "气管分成通往左右肺的两条主支气管。支气管在肺内继续分叉，形成更细的气道。",
    type: "titles",
    query: [
      "File:Respiratory system zh.svg",
      "File:2301 Major Respiratory Organs.jpg",
      "File:3D Medical Animation Bronchus Description.jpg",
      "File:3D Medical Animation Bronchial Airways terminating ends.jpg",
      "File:Arbor bronchialis.PNG",
      "File:Bronchi (PSF).jpg",
    ].join("|"),
  },
  {
    category: "吸气和呼气",
    tag: "胸廓与横膈膜",
    summary: "看看吸气和呼气时，胸廓和横膈膜怎么动。",
    detailNote:
      "平静吸气时，横膈膜收缩下移，胸腔容积增大。平静呼气时，横膈膜放松，肺的弹性回缩让空气排出。",
    type: "titles",
    query: [
      "File:2316 Inspiration and Expiration.jpg",
      "File:3D Medical Animation Diaphragm Structure.jpg",
      "File:Lung and diaphragm.jpg",
      "File:Breathing at rest.jpg",
      "File:Muscles involved in forceful breathing in and out.jpg",
      "File:Ribcage during inhalation.jpg",
    ].join("|"),
  },
  {
    category: "氧气怎样进入血液",
    tag: "肺循环与气体交换",
    summary: "顺着肺血管和肺泡，了解血液怎么带走氧气。",
    detailNote:
      "血液经肺动脉到达肺泡周围的毛细血管，在这里吸收氧气并释放二氧化碳，再经肺静脉回到心脏。",
    type: "titles",
    query: [
      "File:2119 Pulmonary Circuit.jpg",
      "File:Pulmonary Blood Circulation.png",
      "File:Illu pulmonary circuit.jpg",
      "File:An annotated diagram of an alveolus.svg",
      "File:Gas exchange.jpg",
      "File:Circulation of blood in lungs-extract.jpg",
    ].join("|"),
  },
];

interface CachedPool {
  items: QuitWarningItem[];
  fetchedAt: number;
}

const memoryCacheByMode: Partial<Record<QuitWarningMode, CachedPool>> = {};

function stripHtml(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanTitle(fileTitle: string): string {
  return fileTitle
    .replace(/^File:/i, "")
    .replace(/\.(jpe?g|png|webp|gif)$/i, "")
    .replace(/\s*\(\d+\)\s*$/g, "")
    .replace(/\s*-\s*NARA\s*-\s*\d+\s*$/i, "")
    .trim();
}

function buildProxyUrl(rawImageUrl: string): string {
  return `/api/quit/warning-image?url=${encodeURIComponent(rawImageUrl)}`;
}

interface WikimediaPage {
  pageid?: number;
  title?: string;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    mime?: string;
    width?: number;
    height?: number;
    extmetadata?: {
      ImageDescription?: { value?: string };
      Artist?: { value?: string };
      LicenseShortName?: { value?: string };
    };
  }>;
}

async function fetchSourceSpec(
  spec: WarningSourceSpec,
): Promise<QuitWarningItem[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "760",
  });
  if (spec.type === "category") {
    params.set("generator", "categorymembers");
    params.set("gcmtitle", spec.query);
    params.set("gcmtype", "file");
    params.set("gcmlimit", "24");
  } else {
    params.set("titles", spec.query);
  }

  const response = await fetch(`${WIKIMEDIA_API}?${params.toString()}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new HttpError(502, "Wikimedia API 请求失败", "upstream_unavailable", {
      ...(await upstreamError(response)),
      reason: "http_error",
    });
  }
  const { data: payload, raw } = await readUpstreamJson<{
    query?: { pages?: Record<string, WikimediaPage> };
    error?: unknown;
  }>(response, 502, "Wikimedia API 回执无效", "upstream_unavailable");
  if (payload?.error)
    throw new HttpError(502, "Wikimedia API 请求失败", "upstream_unavailable", {
      ...upstreamDetails(response, raw),
      reason: "rejected",
    });
  const pages = Object.values(payload.query?.pages || {});
  const items: QuitWarningItem[] = [];

  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info || !page.title) continue;
    if (!info.mime || !info.mime.startsWith("image/")) continue;
    // 跳过体积极小的图标或非真实照片
    if ((info.width || 0) < 260 || (info.height || 0) < 200) continue;

    const rawImgUrl = info.thumburl || info.url;
    if (!rawImgUrl) continue;
    try {
      const parsed = new URL(rawImgUrl);
      if (!ALLOWED_IMAGE_HOSTS.has(parsed.hostname)) continue;
    } catch {
      continue;
    }

    const rawDesc = stripHtml(info.extmetadata?.ImageDescription?.value);
    const artist =
      stripHtml(info.extmetadata?.Artist?.value) || "Wikimedia Commons";
    const license =
      stripHtml(info.extmetadata?.LicenseShortName?.value) || "Open License";
    const shortTitle = cleanTitle(page.title);

    items.push({
      id: `wm-${page.pageid || encodeURIComponent(page.title)}`,
      title: `${spec.category} · ${shortTitle.slice(0, 52)}${shortTitle.length > 52 ? "…" : ""}`,
      category: spec.tag,
      summary: spec.summary,
      detail: rawDesc
        ? `${spec.detailNote}\n\nWikimedia 图档说明：${rawDesc}`
        : spec.detailNote,
      imageUrl: buildProxyUrl(rawImgUrl),
      sourceUrl:
        info.descriptionurl ||
        `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`,
      credit: artist,
      license,
    });
  }
  return items;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const rand = crypto.getRandomValues(new Uint32Array(1))[0];
    const j = rand % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** 从 Wikimedia Commons 获取真实医学图库池（按风险警示/健康恢复区分内存短缓存） */
async function loadWarningPool(mode: QuitWarningMode): Promise<CachedPool> {
  const nowMs = Date.now();
  const existing = memoryCacheByMode[mode];
  if (
    existing &&
    existing.items.length > 0 &&
    nowMs - existing.fetchedAt < CACHE_TTL_MS
  ) {
    return existing;
  }

  const specs =
    mode === "recovery" ? RECOVERY_SOURCE_SPECS : WARNING_SOURCE_SPECS;
  const settled = await Promise.allSettled(specs.map(fetchSourceSpec));
  const deduped = new Map<string, QuitWarningItem>();
  for (const result of settled) {
    if (result.status !== "fulfilled") continue;
    for (const item of result.value) {
      if (!deduped.has(item.id)) {
        deduped.set(item.id, item);
      }
    }
  }

  const items = Array.from(deduped.values());
  // 没有图片可用时，第一个来源的失败随 API 错误记录，避免重复。
  const unavailable = !items.length && !existing?.items.length;
  const firstFailure = unavailable
    ? settled.find((result) => result.status === "rejected")
    : undefined;
  for (const [sourceIndex, result] of settled.entries()) {
    if (result.status === "rejected" && result !== firstFailure)
      logger.warn({
        event: "quit.gallery_source_failed",
        sourceIndex,
        ...httpErrorFields(result.reason),
      });
  }
  if (unavailable) {
    throw new HttpError(
      502,
      "暂时无法从 Wikimedia 医学图库获取图片，请稍后重试",
      "upstream_unavailable",
      firstFailure
        ? { cause: firstFailure.reason }
        : { reason: "empty_gallery" },
    );
  }
  if (!items.length && existing) return existing;

  const next = { items, fetchedAt: nowMs };
  memoryCacheByMode[mode] = next;
  return next;
}

/** 按类别尽量分散抽取不重复的一组警示/恢复图片 */
export async function pickQuitWarnings(options: {
  mode?: QuitWarningMode;
  limit?: number;
  excludeIds?: string[];
}): Promise<QuitWarningsResponse> {
  const mode: QuitWarningMode =
    options.mode === "recovery" ? "recovery" : "warning";
  const limit = Math.min(8, Math.max(1, options.limit ?? 4));
  const excludeSet = new Set(options.excludeIds || []);
  const pool = await loadWarningPool(mode);

  let candidates = pool.items.filter((item) => !excludeSet.has(item.id));
  if (candidates.length < limit) {
    candidates = pool.items;
  }

  const shuffled = shuffle(candidates);
  const picked: QuitWarningItem[] = [];
  const usedCategories = new Set<string>();
  const remaining: QuitWarningItem[] = [];

  for (const item of shuffled) {
    if (picked.length < limit && !usedCategories.has(item.category)) {
      picked.push(item);
      usedCategories.add(item.category);
    } else {
      remaining.push(item);
    }
  }
  for (const item of remaining) {
    if (picked.length >= limit) break;
    picked.push(item);
  }

  return {
    mode,
    items: picked,
    totalPoolSize: pool.items.length,
    fetchedAt: new Date(pool.fetchedAt).toISOString(),
  };
}

/** 严格限制白名单域名的边缘图片代理，加速国内访问 Wikimedia 图像 */
export async function proxyQuitWarningImage(
  rawUrl: string | null,
): Promise<Response> {
  if (!rawUrl) {
    throw new HttpError(400, "缺少图片地址");
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HttpError(400, "图片地址格式无效");
  }
  if (
    parsed.protocol !== "https:" ||
    !ALLOWED_IMAGE_HOSTS.has(parsed.hostname)
  ) {
    throw new HttpError(
      403,
      "仅允许代理 Wikimedia 医学图库图片",
      "forbidden_host",
    );
  }

  const upstream = await fetch(parsed.toString(), {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(10000),
  });
  if (!upstream.ok) {
    throw new HttpError(
      502,
      `加载警示图片失败 (HTTP ${upstream.status})`,
      "upstream_error",
      {
        ...(await upstreamError(upstream)),
        reason: "http_error",
      },
    );
  }
  const contentType = upstream.headers.get("content-type") || "image/jpeg";
  if (!contentType.startsWith("image/")) {
    throw new HttpError(502, "上游返回非图片资源", "invalid_media", {
      ...(await upstreamError(upstream)),
      reason: "invalid_media",
    });
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=86400",
    },
  });
}
