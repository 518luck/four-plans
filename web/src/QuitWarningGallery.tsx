import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, HeartPulse, X } from "lucide-react";
import { useReducedMotion } from "motion/react";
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
  WARNING_BATCH_SIZE,
  WARNING_PREFETCH_AT_MS,
  WARNING_ROTATE_MS,
} from "./quitWarningCache";

const MODE_STORAGE_KEY = "four-plans-quit-gallery-mode";
const CARD_SCROLL_PIXELS_PER_SECOND = 36;

/** 肺部正向修复与病变警示双视角图集：带预热缓存、5 分钟同步轮换与无闪烁切换 */
export default function QuitWarningGallery({
  onUnauthorized,
}: {
  onUnauthorized?: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const [mode, setMode] = useState<QuitWarningMode>(() => {
    try {
      return localStorage.getItem(MODE_STORAGE_KEY) === "recovery"
        ? "recovery"
        : "warning";
    } catch {
      return "warning";
    }
  });
  const [batch, setBatch] = useState(() => getInitialWarningBatch(mode));
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [active, setActive] = useState<QuitWarningItem | null>(null);
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const playing = pageVisible && !active;
  const loopingCards = !reducedMotion && batch.items.length >= 4;
  const rotation = useRef({ mode, remainingMs: WARNING_ROTATE_MS });
  const batchRequest = useRef(0);
  const carousel = useRef<HTMLDivElement>(null);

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
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {}
  }, [mode]);

  useEffect(() => {
    const updateVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", updateVisibility);
    return () =>
      document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  const switchBatch = useCallback(async (targetMode: QuitWarningMode) => {
    if (modeRef.current !== targetMode) return;
    const requestId = ++batchRequest.current;
    const isCurrent = () =>
      mountedRef.current &&
      requestId === batchRequest.current &&
      modeRef.current === targetMode;
    const ready = getPrefetchedWarningBatch(targetMode);
    if (ready && ready.items.length > 0) {
      clearPrefetchedWarningBatch(targetMode);
      const updated = setCurrentWarningBatch(
        targetMode,
        ready.items,
        ready.totalPoolSize,
      );
      setBatch(updated);
      setFailedIds({});
      return;
    }

    try {
      const excludeIds =
        batchRef.current.mode === targetMode
          ? batchRef.current.items.map((item) => item.id)
          : [];
      const res = await getQuitWarnings(
        WARNING_BATCH_SIZE,
        excludeIds,
        targetMode,
      );
      if (!isCurrent() || res.items.length === 0) return;
      await preloadWarningImages(res.items);
      if (!isCurrent()) return;
      clearPrefetchedWarningBatch(targetMode);
      const updated = setCurrentWarningBatch(
        targetMode,
        res.items,
        res.totalPoolSize,
      );
      setBatch(updated);
      setFailedIds({});
    } catch (err) {
      if (!isCurrent()) return;
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorizedRef.current?.();
      }
    }
  }, []);

  const handleModeChange = useCallback(
    (nextMode: QuitWarningMode) => {
      if (nextMode === modeRef.current) return;
      modeRef.current = nextMode;
      ++batchRequest.current;
      setMode(nextMode);
      setFailedIds({});
      if (getPrefetchedWarningBatch(nextMode)) {
        void switchBatch(nextMode);
      } else {
        setBatch(getInitialWarningBatch(nextMode));
      }
    },
    [switchBatch],
  );

  useEffect(() => {
    if (
      batch.isPlaceholder ||
      Date.now() - batch.switchedAt >= WARNING_ROTATE_MS
    ) {
      void switchBatch(mode);
    }
  }, [mode, batch.isPlaceholder, batch.switchedAt, switchBatch]);

  // 计时独立于图片缓存。页面回到前台或关闭预览后，接着走完剩余时间。
  useEffect(() => {
    if (rotation.current.mode !== mode) {
      rotation.current = { mode, remainingMs: WARNING_ROTATE_MS };
    }
    if (!playing) return;

    const countdown = rotation.current;
    const startedAt = performance.now();
    const nextMode = mode === "recovery" ? "warning" : "recovery";
    const prefetchTimer = window.setTimeout(
      () => {
        void prefetchNextWarningBatch(
          nextMode,
          getInitialWarningBatch(nextMode).items.map((item) => item.id),
          () => onUnauthorizedRef.current?.(),
        );
      },
      Math.max(
        0,
        countdown.remainingMs - (WARNING_ROTATE_MS - WARNING_PREFETCH_AT_MS),
      ),
    );
    const switchTimer = window.setTimeout(() => {
      if (!document.hidden) handleModeChange(nextMode);
    }, countdown.remainingMs);

    return () => {
      window.clearTimeout(prefetchTimer);
      window.clearTimeout(switchTimer);
      countdown.remainingMs = Math.max(
        0,
        countdown.remainingMs - (performance.now() - startedAt),
      );
    };
  }, [handleModeChange, mode, playing]);

  useEffect(() => {
    carousel.current?.scrollTo({ left: 0, behavior: "instant" });
  }, [batch]);

  useEffect(() => {
    const track = carousel.current;
    if (!track || !playing || !loopingCards) return;

    const first = track.firstElementChild;
    const repeat = track.children[batch.items.length];
    if (!first || !repeat) return;
    const canHover = window.matchMedia("(hover: hover)");
    let loopWidth = 0;
    let frame = 0;
    let lastFrame = 0;
    let lastScroll = track.scrollLeft;
    let position = lastScroll;
    let resumeAfter = 0;

    const measureLoop = () => {
      loopWidth =
        repeat.getBoundingClientRect().left -
        first.getBoundingClientRect().left;
    };

    const slide = (now: number) => {
      frame = window.requestAnimationFrame(slide);
      const elapsed = lastFrame ? Math.min(now - lastFrame, 50) : 0;
      lastFrame = now;
      // Retain the fractional position between frames, even if scrollLeft rounds.
      const currentScroll = track.scrollLeft;
      if (currentScroll !== lastScroll) {
        lastScroll = currentScroll;
        position = currentScroll;
        resumeAfter = now + 800;
      }
      if (
        document.hidden ||
        loopWidth <= 0 ||
        now < resumeAfter ||
        track.contains(document.activeElement) ||
        (canHover.matches && track.matches(":hover"))
      ) {
        return;
      }

      position += (CARD_SCROLL_PIXELS_PER_SECOND * elapsed) / 1000;
      position = ((position % loopWidth) + loopWidth) % loopWidth;
      track.scrollLeft = position;
      lastScroll = track.scrollLeft;
    };

    const resize = new ResizeObserver(measureLoop);
    resize.observe(track);
    measureLoop();
    const visibility = new IntersectionObserver(([entry]) => {
      window.cancelAnimationFrame(frame);
      lastFrame = 0;
      if (entry.isIntersecting) frame = window.requestAnimationFrame(slide);
    });
    visibility.observe(track);
    const pauseForPointer = () => {
      resumeAfter = performance.now() + 800;
    };
    track.addEventListener("pointerdown", pauseForPointer);
    return () => {
      window.cancelAnimationFrame(frame);
      visibility.disconnect();
      resize.disconnect();
      track.removeEventListener("pointerdown", pauseForPointer);
    };
  }, [batch, loopingCards, playing]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);

  const isRecovery = mode === "recovery";
  const cards = loopingCards ? [...batch.items, ...batch.items] : batch.items;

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
                ? `Wikimedia 医学档案库 · 共 ${batch.totalPoolSize} 张 · 每 5 分钟切换分类`
                : "Wikimedia 医学档案库 · 每 5 分钟切换分类"}
            </span>
          </div>
          <div className="quit-warning-actions">
            <JellyTabs
              ariaLabel="图集视角切换"
              value={mode}
              onChange={handleModeChange}
              activeIndicator={
                <span
                  aria-hidden="true"
                  className="quit-warning-tab-progress"
                  data-paused={!playing}
                  style={{ animationDuration: `${WARNING_ROTATE_MS}ms` }}
                />
              }
              items={[
                { value: "recovery", label: "健康与修复" },
                { value: "warning", label: "病变警示" },
              ]}
            />
          </div>
        </div>

        <div
          className="quit-warning-carousel"
          ref={carousel}
          data-looping={loopingCards}
          role="region"
          aria-label="图集图片"
        >
          {cards.map((item, index) => {
            const repeated = index >= batch.items.length;
            return (
              <button
                key={repeated ? `${item.id}-repeat` : item.id}
                type="button"
                className="quit-warning-card"
                aria-hidden={repeated || undefined}
                tabIndex={repeated ? -1 : undefined}
                onMouseDown={
                  repeated ? (event) => event.preventDefault() : undefined
                }
                onClick={() => setActive(item)}
              >
                <div className="quit-warning-media">
                  {failedIds[item.id] ? (
                    <span className="quit-warning-image-error">
                      图片暂时加载失败
                    </span>
                  ) : (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      onError={() =>
                        setFailedIds((prev) => ({ ...prev, [item.id]: true }))
                      }
                    />
                  )}
                </div>
                <div className="quit-warning-body">
                  <span className="quit-warning-cat">{item.category}</span>
                  <strong>{item.title}</strong>
                  <p>{item.summary}</p>
                </div>
              </button>
            );
          })}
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
