import {
  getQuitWarnings,
  type QuitWarningItem,
  type QuitWarningMode,
} from "./api";

export const WARNING_ROTATE_MS = 5 * 60 * 1000;
export const WARNING_PREFETCH_AT_MS = 4 * 60 * 1000;
export const WARNING_BATCH_SIZE = 8;

const STORAGE_KEYS: Record<QuitWarningMode, string> = {
  warning: "four-plans-quit-warnings-v4-warning",
  recovery: "four-plans-quit-warnings-v4-recovery",
};

function proxyUrl(rawUrl: string): string {
  return `/api/quit/warning-image?url=${encodeURIComponent(rawUrl)}`;
}

const INITIAL_PLACEHOLDER_BY_MODE: Record<QuitWarningMode, QuitWarningItem[]> = {
  warning: [
    {
      id: "placeholder-healthy-vs-smoker",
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
      id: "placeholder-anthracosis",
      title: "焦油与炭末黑肺 · Anthracosis",
      category: "炭末沉积",
      summary:
        "吸入烟尘与焦油远超纤毛清理上限，导致炭末永久沉着并诱发肺间质纤维化。",
      detail:
        "肺间质与淋巴管周围沉积的黑色炭末微粒难以被代谢排出，伴随慢性炎症与不可逆肺功能下降。",
      imageUrl: proxyUrl(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/ff/Anthracosis_%284860889071%29.jpg/1280px-Anthracosis_%284860889071%29.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Anthracosis_(4860889071).jpg",
      credit: "Yale Rosen from USA",
      license: "CC BY-SA 2.0",
    },
    {
      id: "placeholder-emphysema-gough",
      title: "肺气肿与肺大泡 · Emphysema - Gough section",
      category: "肺泡破裂空洞",
      summary: "肺泡壁破裂融合形成大量不可逆空腔或肺大泡，造成严重换气不足与憋喘。",
      detail:
        "吸烟是慢性阻塞性肺疾病与肺气肿的最主要诱因，一旦肺泡壁被破坏并形成蜂窝状空洞便无法恢复原状。",
      imageUrl: proxyUrl(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e7/Emphysema-_Gough_section_%285175813629%29.jpg/1280px-Emphysema-_Gough_section_%285175813629%29.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Emphysema-_Gough_section_(5175813629).jpg",
      credit: "Yale Rosen from USA",
      license: "CC BY-SA 2.0",
    },
    {
      id: "placeholder-smoker-vs-nonsmoker",
      title: "健康肺 vs 烟民肺 · Human lungs smoker vs non smoker",
      category: "焦油黑化对比",
      summary: "直观对比健康肺叶与长期吸烟者焦油沉积、炭黑萎缩的肺组织。",
      detail: "每减少一根烟，肺泡就减少一分焦油叠加与炎症刺激。",
      imageUrl: proxyUrl(
        "https://upload.wikimedia.org/wikipedia/commons/a/a1/Human_lungs_smoker_vs_non_smoker.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Human_lungs_smoker_vs_non_smoker.jpg",
      credit: "Mrigank Shail",
      license: "CC BY-SA 4.0",
    },
  ],
  recovery: [
    {
      id: "placeholder-cilia-sem-1",
      title: "呼吸道纤毛再生 · Bronchiolar epithelium 1 - SEM",
      category: "纤毛清扫重启",
      summary:
        "戒烟 1 个月左右，曾被烟雾熏瘫的纤毛重新长出并清扫黏液与焦油残留。",
      detail:
        "支气管上皮表面的密集纤毛是肺部天然清道夫。停止吸烟数周后纤毛恢复整齐摆动，晨咳、痰多和胸闷都会随之明显缓解。",
      imageUrl: proxyUrl(
        "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9e/Bronchiolar_epithelium_1_-_SEM.jpg/760px-Bronchiolar_epithelium_1_-_SEM.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Bronchiolar_epithelium_1_-_SEM.jpg",
      credit: "Louisa Howard, Charles Daghlian",
      license: "Public domain",
    },
    {
      id: "placeholder-normal-lung-nara",
      title: "健康肺叶本来面貌 · NORMAL LUNG",
      category: "守住干净肺叶",
      summary:
        "正常健康肺叶柔软有弹性、血氧交换畅通——戒烟正是在守住这份轻松呼吸。",
      detail:
        "每一小时远离一氧化碳和焦油，血液携氧能力就多恢复一分，肺泡毛细血管循环和全身精力状态也会逐渐回到正常水平。",
      imageUrl: proxyUrl(
        "https://upload.wikimedia.org/wikipedia/commons/thumb/5/59/NORMAL_LUNG_USED_FOR_COMPARISON_WITH_%22BLACK_LUNG.%22_%28FROM_THE_DOCUMERICA-1_EXHIBITION._FOR_OTHER_IMAGES_IN_THIS..._-_NARA_-_553032.jpg/760px-NORMAL_LUNG_USED_FOR_COMPARISON_WITH_%22BLACK_LUNG.%22_%28FROM_THE_DOCUMERICA-1_EXHIBITION._FOR_OTHER_IMAGES_IN_THIS..._-_NARA_-_553032.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/Category:Gross_pathology_of_black_lung_disease",
      credit: "LeRoy Woodson / NARA",
      license: "Public domain",
    },
    {
      id: "placeholder-alveoli-air-sac",
      title: "健康肺泡结构 · Air Sac",
      category: "血氧高效交换",
      summary: "通畅洁净的肺泡囊让吸入的每一口氧气顺畅进入血液，告别浑身沉重疲惫。",
      detail:
        "减少烟雾刺激后，支气管逐渐舒张、肺泡弹性减缓流失，日常快走、爬楼和夜间睡眠的含氧舒适度都会明显提高。",
      imageUrl: proxyUrl(
        "https://upload.wikimedia.org/wikipedia/commons/2/26/Air_Sac.png",
      ),
      sourceUrl: "https://commons.wikimedia.org/wiki/File:Air_Sac.png",
      credit: "Wikimedia Commons",
      license: "CC BY-SA",
    },
    {
      id: "placeholder-cilia-sem-3",
      title: "呼吸道纤毛再生 · Bronchiolar epithelium 3 - SEM",
      category: "纤毛清扫重启",
      summary:
        "戒烟后纤毛微结构逐步恢复生机，气道黏膜清除能力回升，呼吸更顺畅。",
      detail:
        "当烟草刺激消失后，支气管杯状细胞不再过度分泌黏液，再生纤毛能稳定维持呼吸道自净。",
      imageUrl: proxyUrl(
        "https://upload.wikimedia.org/wikipedia/commons/thumb/8/87/Bronchiolar_epithelium_3_-_SEM.jpg/760px-Bronchiolar_epithelium_3_-_SEM.jpg",
      ),
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Bronchiolar_epithelium_3_-_SEM.jpg",
      credit: "Louisa Howard, Charles Daghlian",
      license: "Public domain",
    },
  ],
};

export interface WarningBatchState {
  mode: QuitWarningMode;
  items: QuitWarningItem[];
  totalPoolSize: number;
  switchedAt: number;
  isPlaceholder: boolean;
}

const memoryCurrentByMode: Partial<Record<QuitWarningMode, WarningBatchState>> = {};
const memoryPrefetchedByMode: Partial<
  Record<QuitWarningMode, { items: QuitWarningItem[]; totalPoolSize: number }>
> = {};
const warmingByMode: Partial<Record<QuitWarningMode, Promise<WarningBatchState | null>>> = {};
const prefetchByMode: Partial<Record<QuitWarningMode, Promise<void>>> = {};

export function preloadWarningImages(items: QuitWarningItem[]): Promise<void> {
  if (typeof Image === "undefined") return Promise.resolve();
  return Promise.all(
    items.map(
      (item) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            if (typeof img.decode === "function") {
              img.decode().catch(() => {}).finally(resolve);
            } else {
              resolve();
            }
          };
          img.onerror = () => resolve();
          img.src = item.imageUrl;
        }),
    ),
  ).then(() => undefined);
}

function writeStorage(state: WarningBatchState): void {
  if (state.isPlaceholder) return;
  try {
    localStorage.setItem(
      STORAGE_KEYS[state.mode],
      JSON.stringify({
        items: state.items,
        totalPoolSize: state.totalPoolSize,
        switchedAt: state.switchedAt,
      }),
    );
  } catch {}
}

function readStorage(mode: QuitWarningMode): WarningBatchState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS[mode]);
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
        isPlaceholder: false,
      };
    }
  } catch {}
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
    items: INITIAL_PLACEHOLDER_BY_MODE[mode],
    totalPoolSize: 0,
    switchedAt: Date.now(),
    isPlaceholder: true,
  };
}

export function setCurrentWarningBatch(
  mode: QuitWarningMode,
  items: QuitWarningItem[],
  totalPoolSize: number,
  switchedAt = Date.now(),
): WarningBatchState {
  const next: WarningBatchState = {
    mode,
    items,
    totalPoolSize,
    switchedAt,
    isPlaceholder: false,
  };
  memoryCurrentByMode[mode] = next;
  writeStorage(next);
  return next;
}

export function warmQuitWarnings(
  mode: QuitWarningMode = "warning",
): Promise<WarningBatchState | null> {
  const existing = memoryCurrentByMode[mode] || readStorage(mode);
  if (existing && !existing.isPlaceholder) {
    memoryCurrentByMode[mode] = existing;
    void preloadWarningImages(existing.items);
    if (Date.now() - existing.switchedAt < WARNING_ROTATE_MS) {
      return Promise.resolve(existing);
    }
  }
  const inflight = warmingByMode[mode];
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const excludeIds = existing?.items.map((x) => x.id) || [];
      const res = await getQuitWarnings(WARNING_BATCH_SIZE, excludeIds, mode);
      if (res.items.length === 0) return null;
      await preloadWarningImages(res.items);
      return setCurrentWarningBatch(mode, res.items, res.totalPoolSize, Date.now());
    } catch {
      return null;
    } finally {
      delete warmingByMode[mode];
    }
  })();
  warmingByMode[mode] = task;
  return task;
}

export function getPrefetchedWarningBatch(mode: QuitWarningMode) {
  return memoryPrefetchedByMode[mode] || null;
}

export function clearPrefetchedWarningBatch(mode: QuitWarningMode) {
  delete memoryPrefetchedByMode[mode];
}

export function prefetchNextWarningBatch(
  mode: QuitWarningMode,
  excludeIds: string[],
  onUnauthorized?: () => void,
): Promise<void> {
  if (memoryPrefetchedByMode[mode]) return Promise.resolve();
  const inflight = prefetchByMode[mode];
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const res = await getQuitWarnings(WARNING_BATCH_SIZE, excludeIds, mode);
      if (res.items.length === 0) return;
      await preloadWarningImages(res.items);
      memoryPrefetchedByMode[mode] = {
        items: res.items,
        totalPoolSize: res.totalPoolSize,
      };
    } catch (err) {
      if (
        err &&
        typeof err === "object" &&
        "status" in err &&
        err.status === 401
      ) {
        onUnauthorized?.();
      }
    } finally {
      delete prefetchByMode[mode];
    }
  })();

  prefetchByMode[mode] = task;
  return task;
}

export function clearQuitWarningCache(): void {
  delete memoryCurrentByMode.warning;
  delete memoryCurrentByMode.recovery;
  delete memoryPrefetchedByMode.warning;
  delete memoryPrefetchedByMode.recovery;
  delete warmingByMode.warning;
  delete warmingByMode.recovery;
  delete prefetchByMode.warning;
  delete prefetchByMode.recovery;
  try {
    localStorage.removeItem(STORAGE_KEYS.warning);
    localStorage.removeItem(STORAGE_KEYS.recovery);
  } catch {}
}
