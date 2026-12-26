import { errorFields, logger } from "../../shared/logger.ts";
import {
  getQuitWarnings,
  type QuitWarningItem,
  type QuitWarningMode,
} from "./api.ts";

export const WARNING_BATCH_FRESH_MS = 5 * 60 * 1000;
const WARNING_BATCH_SIZE = 8;

const STORAGE_KEYS: Record<QuitWarningMode, string> = {
  warning: "four-plans-quit-warnings-v4-warning",
  recovery: "four-plans-quit-warnings-v4-recovery",
};

function proxyUrl(rawUrl: string): string {
  return `/api/quit/warning-image?url=${encodeURIComponent(rawUrl)}`;
}

// 首次进入时先展示这四张，随后在末尾补齐随机图片。
const STARTER_ITEMS: Record<QuitWarningMode, QuitWarningItem[]> = {
  warning: [
    {
      id: "wm-25313425",
      title: "健康肺 vs 烟民肺 · Healthy lung-smokers lung",
      category: "焦油黑化对比",
      summary: "直观对比健康肺叶与长期吸烟者焦油沉积、炭黑萎缩的肺组织。",
      detail:
        "香烟燃烧产生的焦油和一氧化碳会持续附着在肺泡与支气管壁上，长期累积令肺组织发黑变硬并损失呼吸弹性。",
      imageUrl: proxyUrl(
        "https://upload.wikimedia.org/wikipedia/commons/c/c6/Healthy_lung-smokers_lung.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Healthy_lung-smokers_lung.jpg",
      credit: "United States: NIH, National Institute on Drug Abuse",
      license: "Public domain",
    },
    {
      id: "wm-31127958",
      title: "焦油与炭末黑肺 · Anthracosis",
      category: "炭末沉积",
      summary:
        "吸入烟尘与焦油远超纤毛清理上限，导致炭末永久沉着并诱发肺间质纤维化。",
      detail:
        "肺间质与淋巴管周围沉积的黑色炭末微粒难以被代谢排出，伴随慢性炎症与不可逆肺功能下降。",
      imageUrl: proxyUrl(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/ff/Anthracosis_%284860889071%29.jpg/960px-Anthracosis_%284860889071%29.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Anthracosis_(4860889071).jpg",
      credit: "Yale Rosen from USA",
      license: "CC BY-SA 2.0",
    },
    {
      id: "wm-825643",
      title: "肺气肿与肺大泡 · Centrilobular emphysema 865 lores",
      category: "肺泡破裂空洞",
      summary:
        "肺泡壁破裂融合形成大量不可逆空腔或肺大泡，造成严重换气不足与憋喘。",
      detail:
        "吸烟是慢性阻塞性肺疾病与肺气肿的最主要诱因，一旦肺泡壁被破坏并形成蜂窝状空洞便无法恢复原状。",
      imageUrl: proxyUrl(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ac/Centrilobular_emphysema_865_lores.jpg/960px-Centrilobular_emphysema_865_lores.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Centrilobular_emphysema_865_lores.jpg",
      credit: "Dr. Edwin P. Ewing, Jr.",
      license: "Public domain",
    },
    {
      id: "wm-4336279",
      title:
        "吸烟相关性肺鳞癌 · Squamous cell carcinoma involving a subsegmental bro…",
      category: "重度病变警示",
      summary: "烟草致癌物反复刺激支气管黏膜，易诱发大气道附近实体恶性肿瘤。",
      detail:
        "多环芳烃与亚硝胺等致癌物长期损伤支气管上皮，肺鳞癌与长期吸烟密切相关；越早戒烟，风险下降越显著。",
      imageUrl: proxyUrl(
        "https://upload.wikimedia.org/wikipedia/commons/8/89/Squamous_cell_carcinoma_involving_a_subsegmental_bronchus.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Squamous_cell_carcinoma_involving_a_subsegmental_bronchus.jpg",
      credit: "The Armed Forces Institute of Pathology (AFIP)",
      license: "Public domain",
    },
  ],
  recovery: [
    {
      id: "wm-1253494",
      title: "呼吸道纤毛再生 · Bronchiolar epithelium 1 - SEM",
      category: "纤毛清扫重启",
      summary:
        "戒烟 1 个月左右，曾被烟雾熏瘫的纤毛重新长出并清扫黏液与焦油残留。",
      detail:
        "支气管上皮表面的密集纤毛是肺部天然清道夫。停止吸烟数周后纤毛恢复整齐摆动，晨咳、痰多和胸闷都会随之明显缓解。",
      imageUrl: proxyUrl(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/78/Bronchiolar_epithelium_1_-_SEM.jpg/960px-Bronchiolar_epithelium_1_-_SEM.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Bronchiolar_epithelium_1_-_SEM.jpg",
      credit: "Louisa Howard, Charles Daghlian",
      license: "Public domain",
    },
    {
      id: "wm-17113399",
      title: "健康肺叶本来面貌 · NORMAL LUNG",
      category: "守住干净肺叶",
      summary:
        "正常健康肺叶柔软有弹性、血氧交换畅通——戒烟正是在守住这份轻松呼吸。",
      detail:
        "每一小时远离一氧化碳和焦油，血液携氧能力就多恢复一分，肺泡毛细血管循环和全身精力状态也会逐渐回到正常水平。",
      imageUrl: proxyUrl(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/9/9d/NORMAL_LUNG_USED_FOR_COMPARISON_WITH_%22BLACK_LUNG.%22_%28FROM_THE_DOCUMERICA-1_EXHIBITION._FOR_OTHER_IMAGES_IN_THIS..._-_NARA_-_553032.jpg/960px-NORMAL_LUNG_USED_FOR_COMPARISON_WITH_%22BLACK_LUNG.%22_%28FROM_THE_DOCUMERICA-1_EXHIBITION._FOR_OTHER_IMAGES_IN_THIS..._-_NARA_-_553032.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:NORMAL_LUNG_USED_FOR_COMPARISON_WITH_%22BLACK_LUNG.%22_(FROM_THE_DOCUMERICA-1_EXHIBITION._FOR_OTHER_IMAGES_IN_THIS..._-_NARA_-_553032.jpg",
      credit: "LeRoy Woodson",
      license: "Public domain",
    },
    {
      id: "wm-19552242",
      title: "健康肺泡结构 · Air Sac",
      category: "血氧高效交换",
      summary:
        "通畅洁净的肺泡囊让吸入的每一口氧气顺畅进入血液，告别浑身沉重疲惫。",
      detail:
        "减少烟雾刺激后，支气管逐渐舒张、肺泡弹性减缓流失，日常快走、爬楼和夜间睡眠的含氧舒适度都会明显提高。",
      imageUrl: proxyUrl(
        "https://upload.wikimedia.org/wikipedia/commons/5/5e/Air_Sac.png",
      ),
      sourceUrl: "https://commons.wikimedia.org/wiki/File:Air_Sac.png",
      credit: "Yoshina",
      license: "CC BY-SA 3.0",
    },
    {
      id: "wm-35760592",
      title: "认识肺部结构 · 3d model of lungs airways ribs",
      category: "肺叶与胸膜",
      summary: "从肺叶、肺段到胸膜，看看双肺在胸腔里的结构。",
      detail:
        "右肺有三个肺叶，左肺有两个肺叶。肺叶还可划分为肺段，每个肺段都有通向它的支气管分支。",
      imageUrl: proxyUrl(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/15/3d_model_of_lungs_airways_ribs.jpg/960px-3d_model_of_lungs_airways_ribs.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:3d_model_of_lungs_airways_ribs.jpg",
      credit: "Eboelen ( talk ) ( Uploads )",
      license: "CC0",
    },
  ],
};

export interface WarningBatchState {
  mode: QuitWarningMode;
  items: QuitWarningItem[];
  totalPoolSize: number;
  switchedAt: number;
  isStarter: boolean;
}

const memoryCurrentByMode: Partial<Record<QuitWarningMode, WarningBatchState>> =
  {};
const memoryPrefetchedByMode: Partial<
  Record<QuitWarningMode, { items: QuitWarningItem[]; totalPoolSize: number }>
> = {};
const prefetchByMode: Partial<
  Record<QuitWarningMode, Promise<QuitWarningItem[] | undefined>>
> = {};

function writeStorage(state: WarningBatchState): void {
  try {
    globalThis.localStorage?.setItem(
      STORAGE_KEYS[state.mode],
      JSON.stringify({
        items: state.items,
        totalPoolSize: state.totalPoolSize,
        switchedAt: state.switchedAt,
      }),
    );
  } catch (error) {
    logger.warn({
      event: "quit.gallery_cache_write_failed",
      ...errorFields(error),
    });
  }
}

function readStorage(mode: QuitWarningMode): WarningBatchState | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEYS[mode]);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WarningBatchState>;
    if (
      Array.isArray(parsed.items) &&
      parsed.items.length > 0 &&
      typeof parsed.switchedAt === "number"
    ) {
      return {
        mode,
        items: parsed.items,
        totalPoolSize: Number(parsed.totalPoolSize || parsed.items.length),
        switchedAt: parsed.switchedAt,
        isStarter: false,
      };
    }
  } catch (error) {
    logger.warn({
      event: "quit.gallery_cache_read_failed",
      ...errorFields(error),
    });
  }
  return null;
}

export function getInitialWarningBatch(
  mode: QuitWarningMode = "warning",
): WarningBatchState {
  const mem = memoryCurrentByMode[mode];
  if (mem && mem.items.length > 0) {
    return mem;
  }
  const stored = readStorage(mode);
  if (stored) {
    memoryCurrentByMode[mode] = stored;
    return stored;
  }
  return {
    mode,
    items: STARTER_ITEMS[mode],
    totalPoolSize: 0,
    switchedAt: Date.now(),
    isStarter: true,
  };
}

export function takePrefetchedWarningBatch(mode: QuitWarningMode) {
  const ready = memoryPrefetchedByMode[mode];
  if (!ready) return;
  delete memoryPrefetchedByMode[mode];
  const next: WarningBatchState = {
    mode,
    ...ready,
    switchedAt: Date.now(),
    isStarter: false,
  };
  memoryCurrentByMode[mode] = next;
  writeStorage(next);
  return next;
}

// 手动切换、自动轮换和首次进入复用同一份请求。图片由可见卡片单独加载。
export function prefetchNextWarningBatch(mode: QuitWarningMode) {
  const ready = memoryPrefetchedByMode[mode];
  if (ready) return Promise.resolve(ready.items);
  const inflight = prefetchByMode[mode];
  if (inflight) return inflight;

  const current = getInitialWarningBatch(mode);
  const starter = current.isStarter ? current.items : [];
  const excludeIds = current.items.map((item) => item.id);
  const task = getQuitWarnings(
    WARNING_BATCH_SIZE - starter.length,
    excludeIds,
    mode,
  )
    .then(({ items, totalPoolSize }) => {
      if (prefetchByMode[mode] !== task || !items.length) return;
      // 上游图库不足一批时可能返回已展示的条目。
      const fresh = items.filter(
        (item) => !starter.some((seed) => seed.id === item.id),
      );
      const batch = [...starter, ...fresh];
      memoryPrefetchedByMode[mode] = { items: batch, totalPoolSize };
      return batch;
    })
    .finally(() => {
      if (prefetchByMode[mode] === task) delete prefetchByMode[mode];
    });

  prefetchByMode[mode] = task;
  return task;
}

export function clearQuitWarningCache(): void {
  delete memoryCurrentByMode.warning;
  delete memoryCurrentByMode.recovery;
  delete memoryPrefetchedByMode.warning;
  delete memoryPrefetchedByMode.recovery;
  delete prefetchByMode.warning;
  delete prefetchByMode.recovery;
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEYS.warning);
    globalThis.localStorage?.removeItem(STORAGE_KEYS.recovery);
  } catch (error) {
    logger.warn({
      event: "quit.gallery_cache_clear_failed",
      ...errorFields(error),
    });
  }
}
