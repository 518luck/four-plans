import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  HeartPulse,
  LoaderCircle,
  Maximize2,
  RefreshCw,
  X,
} from "lucide-react";
import { JellyTabs } from "./interactions";
import {
  ApiError,
  getQuitWarnings,
  type QuitWarningItem,
  type QuitWarningMode,
} from "./api";
import {
  clearPrefetchedWarningBatch,
  getInitialWarningBatch,
  getPrefetchedWarningBatch,
  prefetchNextWarningBatch,
  preloadWarningImages,
  setCurrentWarningBatch,
  WARNING_PREFETCH_AT_MS,
  WARNING_ROTATE_MS,
} from "./quitWarningCache";

const BLUR_STORAGE_KEY = "four-plans-quit-warning-blur";
const MODE_STORAGE_KEY = "four-plans-quit-gallery-mode";

/** 肺部正向修复与病变警示双视角图集：带预热缓存、5 分钟同步轮换与无闪烁切换 */
export default function QuitWarningGallery({
  onUnauthorized,
}: {
  onUnauthorized?: () => void;
}) {
  const [mode, setMode] = useState<QuitWarningMode>(() => {
    try {
      return localStorage.getItem(MODE_STORAGE_KEY) === "recovery"
        ? "recovery"
        : "warning";
    } catch {
      return "warning";
    }
  });
  const [masked, setMasked] = useState(() => {
    try {
      return localStorage.getItem(BLUR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const [batch, setBatch] = useState(() => getInitialWarningBatch(mode));
  const [refreshing, setRefreshing] = useState(false);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [active, setActive] = useState<QuitWarningItem | null>(null);

  const batchRef = useRef(batch);
  batchRef.current = batch;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const onUnauthorizedRef = useRef(onUnauthorized);
  onUnauthorizedRef.current = onUnauthorized;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(BLUR_STORAGE_KEY, masked ? "1" : "0");
    } catch {}
  }, [masked]);

  useEffect(() => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {}
  }, [mode]);

  const switchBatch = useCallback(
    async (targetMode: QuitWarningMode, isManual = false) => {
      const ready = getPrefetchedWarningBatch(targetMode);
      if (ready && ready.items.length > 0) {
        clearPrefetchedWarningBatch(targetMode);
        const updated = setCurrentWarningBatch(
          targetMode,
          ready.items,
          ready.totalPoolSize,
        );
        if (modeRef.current === targetMode) {
          setBatch(updated);
          setFailedIds({});
        }
        return;
      }

      if (isManual) setRefreshing(true);

      try {
        const excludeIds =
          batchRef.current.mode === targetMode
            ? batchRef.current.items.map((item) => item.id)
            : [];
        const res = await getQuitWarnings(4, excludeIds, targetMode);
        if (!mountedRef.current || res.items.length === 0) return;
        await preloadWarningImages(res.items);
        if (!mountedRef.current) return;
        clearPrefetchedWarningBatch(targetMode);
        const updated = setCurrentWarningBatch(
          targetMode,
          res.items,
          res.totalPoolSize,
        );
        if (modeRef.current === targetMode) {
          setBatch(updated);
          setFailedIds({});
        }
      } catch (err) {
        if (!mountedRef.current) return;
        if (err instanceof ApiError && err.status === 401) {
          onUnauthorizedRef.current?.();
        }
      } finally {
        if (mountedRef.current) {
          setRefreshing(false);
        }
      }
    },
    [],
  );

  // 切换模式时立刻读取该模式的缓存批，并按需静默预备
  const handleModeChange = (nextMode: QuitWarningMode) => {
    setMode(nextMode);
    const cached = getInitialWarningBatch(nextMode);
    setBatch(cached);
    setFailedIds({});
  };

  useEffect(() => {
    if (batch.isPlaceholder) {
      void prefetchNextWarningBatch(
        mode,
        batch.items.map((x) => x.id),
        () => onUnauthorizedRef.current?.(),
      ).then(() => {
        const next = getPrefetchedWarningBatch(mode);
        if (mountedRef.current && next && modeRef.current === mode) {
          setBatch((prev) =>
            prev.mode === mode
              ? { ...prev, totalPoolSize: next.totalPoolSize }
              : prev,
          );
        }
      });
      return;
    }
    if (Date.now() - batch.switchedAt >= WARNING_ROTATE_MS) {
      void switchBatch(mode, false);
    }
  }, [mode, batch.isPlaceholder, batch.switchedAt, switchBatch]);

  // 页面可见且未打开大图预览时：第 4 分钟提前预加载，第 5 分钟无缝切换
  useEffect(() => {
    let prefetchTimer: number | undefined;
    let switchTimer: number | undefined;

    const clearTimers = () => {
      window.clearTimeout(prefetchTimer);
      window.clearTimeout(switchTimer);
    };

    const scheduleTimers = () => {
      clearTimers();
      if (!batch.items.length || !batch.switchedAt || document.hidden || active) {
        return;
      }
      const elapsed = Date.now() - batch.switchedAt;

      if (!getPrefetchedWarningBatch(mode)) {
        const prefetchWait = Math.max(0, WARNING_PREFETCH_AT_MS - elapsed);
        prefetchTimer = window.setTimeout(() => {
          if (!document.hidden && !active) {
            void prefetchNextWarningBatch(
              mode,
              batchRef.current.items.map((x) => x.id),
              () => onUnauthorizedRef.current?.(),
            );
          }
        }, prefetchWait);
      }

      const switchWait = Math.max(0, WARNING_ROTATE_MS - elapsed);
      switchTimer = window.setTimeout(() => {
        if (!document.hidden && !active) {
          void switchBatch(mode, false);
        }
      }, switchWait);
    };

    const onVisibility = () => {
      if (document.hidden) {
        clearTimers();
        return;
      }
      if (
        !active &&
        batch.switchedAt > 0 &&
        Date.now() - batch.switchedAt >= WARNING_ROTATE_MS
      ) {
        void switchBatch(mode, false);
        return;
      }
      scheduleTimers();
    };

    scheduleTimers();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimers();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active, batch, mode, switchBatch]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);

  const isRecovery = mode === "recovery";
  const isMasked = !isRecovery && masked;

  return (
    <>
      <section className="quit-flat-section" aria-label="肺部恢复与警示图集">
        <div className="quit-section-header quit-warning-header">
          <div className="quit-section-title">
            {isRecovery ? (
              <HeartPulse size={16} />
            ) : (
              <AlertTriangle size={16} />
            )}
            <h2>{isRecovery ? "肺部修复与健康图景" : "肺部损伤与病变警示"}</h2>
            <span className="quit-section-count">
              {batch.totalPoolSize > 0
                ? `Wikimedia 医学档案库 · 共 ${batch.totalPoolSize} 张 · 每 5 分钟切换`
                : "Wikimedia 医学档案库 · 每 5 分钟切换"}
            </span>
          </div>
          <div className="quit-warning-actions">
            <JellyTabs
              ariaLabel="图集视角切换"
              value={mode}
              onChange={handleModeChange}
              items={[
                { value: "recovery", label: "健康与修复" },
                { value: "warning", label: "病变警示" },
              ]}
            />
            <button
              type="button"
              className="button small secondary"
              disabled={refreshing}
              onClick={() => void switchBatch(mode, true)}
            >
              {refreshing ? (
                <LoaderCircle className="spin" size={13} />
              ) : (
                <RefreshCw size={13} />
              )}
              换一批
            </button>
            <button
              type="button"
              className="button small secondary quit-warning-mask"
              disabled={isRecovery}
              aria-pressed={isMasked}
              title={isRecovery ? "柔焦遮挡仅用于病变警示图片" : undefined}
              onClick={() => setMasked((v) => !v)}
            >
              <EyeOff size={13} aria-hidden="true" />
              柔焦遮挡
            </button>
          </div>
        </div>

        <div className="quit-warning-grid">
          {batch.items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="quit-warning-card"
              onClick={() => setActive(item)}
            >
              <div
                className={`quit-warning-media${isMasked ? " is-masked" : ""}`}
              >
                {failedIds[item.id] ? (
                  <span className="quit-warning-mask-tip">图片暂时加载失败</span>
                ) : (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    onError={() =>
                      setFailedIds((prev) => ({ ...prev, [item.id]: true }))
                    }
                  />
                )}
                {isMasked && !failedIds[item.id] ? (
                  <span className="quit-warning-mask-tip">
                    <Eye size={14} />
                    点击查看警示实图
                  </span>
                ) : !failedIds[item.id] ? (
                  <span className="quit-warning-zoom-tip" aria-hidden="true">
                    <Maximize2 size={13} />
                  </span>
                ) : null}
              </div>
              <div className="quit-warning-body">
                <span className="quit-warning-cat">{item.category}</span>
                <strong>{item.title}</strong>
                <p>{item.summary}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {active && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={active.title}
          onClick={() => setActive(null)}
        >
          <div
            className="quit-warning-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="quit-warning-modal-head">
              <div>
                <span className="quit-warning-modal-tag">
                  {active.category}
                </span>
                <h3>{active.title}</h3>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="关闭大图预览"
                onClick={() => setActive(null)}
              >
                <X size={18} />
              </button>
            </header>
            <div className="quit-warning-modal-img">
              <img src={active.imageUrl} alt={active.title} />
            </div>
            <p className="quit-warning-modal-detail">{active.detail}</p>
            <footer className="quit-warning-modal-foot">
              <span>
                图片作者与授权：{active.credit}（{active.license}）
              </span>
              <a href={active.sourceUrl} target="_blank" rel="noreferrer">
                查看 Wikimedia 原始档案
              </a>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}
