import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, HeartPulse, X } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { FilterToggleGroup } from "./interactions";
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
  WARNING_BATCH_FRESH_MS,
  WARNING_BATCH_SIZE,
} from "./quitWarningCache";

const MODE_STORAGE_KEY = "four-plans-quit-gallery-mode";
const ROTATION_STORAGE_KEY = "four-plans-quit-gallery-rotation";
const CARD_SCROLL_PIXELS_PER_SECOND = 36;
const ROTATION_MINUTES = 1;
const ROTATION_MS = ROTATION_MINUTES * 60 * 1000;
const PREFETCH_LEAD_MS = ROTATION_MS / 2;

type GalleryRotation = { mode: QuitWarningMode; deadline: number };

function getInitialRotation(): GalleryRotation {
  let mode: QuitWarningMode = "warning";
  try {
    if (localStorage.getItem(MODE_STORAGE_KEY) === "recovery")
      mode = "recovery";
    const saved = JSON.parse(
      sessionStorage.getItem(ROTATION_STORAGE_KEY) ?? "null",
    ) as Partial<GalleryRotation> | null;
    if (
      (saved?.mode === "warning" || saved?.mode === "recovery") &&
      typeof saved.deadline === "number" &&
      Number.isFinite(saved.deadline)
    ) {
      return { mode: saved.mode, deadline: saved.deadline };
    }
  } catch {}
  return { mode, deadline: Date.now() + ROTATION_MS };
}

function getRotationProgress(remainingMs: number) {
  return Math.min(1, Math.max(0, 1 - remainingMs / ROTATION_MS));
}

/** 肺部正向修复与病变警示图集，定时轮换并提前加载下一类图片。 */
export default function QuitWarningGallery({
  onUnauthorized,
}: {
  onUnauthorized?: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const [rotation, setRotation] = useState(getInitialRotation);
  const { mode, deadline } = rotation;
  const rotationRef = useRef(rotation);
  const [batch, setBatch] = useState(() => getInitialWarningBatch(mode));
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [active, setActive] = useState<QuitWarningItem | null>(null);
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const [rotationProgress, setRotationProgress] = useState(() =>
    getRotationProgress(deadline - Date.now()),
  );
  const playing = pageVisible && !active;
  const loopingCards = !reducedMotion && batch.items.length >= 4;
  const batchRequest = useRef(0);
  const carousel = useRef<HTMLDivElement>(null);
  const previewOpenedWithPointer = useRef(false);
  const previewOpenedAt = useRef<number | null>(null);

  const batchRef = useRef(batch);
  batchRef.current = batch;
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
      sessionStorage.setItem(ROTATION_STORAGE_KEY, JSON.stringify(rotation));
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {}
  }, [mode, rotation]);

  useEffect(() => {
    const updateVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", updateVisibility);
    return () =>
      document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  const switchBatch = useCallback(async (targetMode: QuitWarningMode) => {
    if (rotationRef.current.mode !== targetMode) return;
    const requestId = ++batchRequest.current;
    const isCurrent = () =>
      mountedRef.current &&
      requestId === batchRequest.current &&
      rotationRef.current.mode === targetMode;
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

  const updateRotationState = useCallback((next: GalleryRotation) => {
    rotationRef.current = next;
    setRotation(next);
  }, []);

  const handleModeChange = useCallback(
    (nextMode: QuitWarningMode) => {
      if (nextMode === rotationRef.current.mode) return;
      ++batchRequest.current;
      updateRotationState({
        mode: nextMode,
        deadline: Date.now() + ROTATION_MS,
      });
      setRotationProgress(0);
      setFailedIds({});
      if (getPrefetchedWarningBatch(nextMode)) {
        void switchBatch(nextMode);
      } else {
        setBatch(getInitialWarningBatch(nextMode));
      }
    },
    [switchBatch, updateRotationState],
  );

  useEffect(() => {
    if (
      batch.isPlaceholder ||
      Date.now() - batch.switchedAt >= WARNING_BATCH_FRESH_MS
    ) {
      void switchBatch(mode);
    }
  }, [mode, batch.isPlaceholder, batch.switchedAt, switchBatch]);

  // 切到后台或离开戒烟页都保留本轮截止时间，回来时立即检查。
  useEffect(() => {
    if (active) return;

    const latestDeadline = Date.now() + ROTATION_MS;
    if (deadline > latestDeadline) {
      updateRotationState({ mode, deadline: latestDeadline });
      return;
    }

    const nextMode = mode === "recovery" ? "warning" : "recovery";
    let timer: number;
    let prefetchStarted = false;

    const updateRotation = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;

      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        handleModeChange(nextMode);
        return;
      }

      setRotationProgress(getRotationProgress(remainingMs));
      if (!prefetchStarted && remainingMs <= PREFETCH_LEAD_MS) {
        prefetchStarted = true;
        void prefetchNextWarningBatch(
          nextMode,
          getInitialWarningBatch(nextMode).items.map((item) => item.id),
          () => onUnauthorizedRef.current?.(),
        );
      }
      timer = window.setTimeout(updateRotation, Math.min(1000, remainingMs));
    };
    document.addEventListener("visibilitychange", updateRotation);
    updateRotation();

    return () => {
      document.removeEventListener("visibilitychange", updateRotation);
      window.clearTimeout(timer);
    };
  }, [active, deadline, handleModeChange, mode, updateRotationState]);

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
    let hovering = false;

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
      const focused = document.activeElement;
      const keyboardFocus =
        !previewOpenedWithPointer.current &&
        focused?.matches(":focus-visible") &&
        track.contains(focused);
      if (
        document.hidden ||
        loopWidth <= 0 ||
        now < resumeAfter ||
        keyboardFocus ||
        hovering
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
    // A stationary pointer over the track after closing a preview shouldn't pause it again.
    const updateHover = (event: PointerEvent) => {
      hovering = canHover.matches && event.pointerType !== "touch";
    };
    const clearHover = () => {
      hovering = false;
    };
    const restoreKeyboardPause = (event: KeyboardEvent) => {
      if (event.key === "Tab") previewOpenedWithPointer.current = false;
    };
    track.addEventListener("pointerdown", pauseForPointer);
    track.addEventListener("pointermove", updateHover);
    track.addEventListener("pointerleave", clearHover);
    document.addEventListener("keydown", restoreKeyboardPause, true);
    return () => {
      window.cancelAnimationFrame(frame);
      visibility.disconnect();
      resize.disconnect();
      track.removeEventListener("pointerdown", pauseForPointer);
      track.removeEventListener("pointermove", updateHover);
      track.removeEventListener("pointerleave", clearHover);
      document.removeEventListener("keydown", restoreKeyboardPause, true);
    };
  }, [batch, loopingCards, playing]);

  const isRecovery = mode === "recovery";
  const cards = loopingCards ? [...batch.items, ...batch.items] : batch.items;

  function closePreview() {
    if (previewOpenedAt.current !== null) {
      const pausedMs = Date.now() - previewOpenedAt.current;
      const current = rotationRef.current;
      updateRotationState({
        ...current,
        deadline: current.deadline + pausedMs,
      });
      previewOpenedAt.current = null;
    }
    setActive(null);
  }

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
              Wikimedia 医学档案库
              {batch.totalPoolSize > 0 && ` · 共 ${batch.totalPoolSize} 张`}
              {` · 每 ${ROTATION_MINUTES} 分钟切换分类`}
            </span>
          </div>
          <div className="quit-warning-actions">
            <FilterToggleGroup
              ariaLabel="图集视角切换"
              value={mode}
              onChange={handleModeChange}
              activeIndicator={
                <span
                  aria-hidden="true"
                  className="quit-warning-tab-progress"
                  style={{ transform: `scaleX(${rotationProgress})` }}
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
              <Button
                variant="ghost"
                key={repeated ? `${item.id}-repeat` : item.id}
                type="button"
                className="quit-warning-card"
                aria-hidden={repeated || undefined}
                tabIndex={repeated ? -1 : undefined}
                onMouseDown={
                  repeated ? (event) => event.preventDefault() : undefined
                }
                onClick={(event) => {
                  previewOpenedWithPointer.current = event.detail > 0;
                  previewOpenedAt.current = Date.now();
                  setActive(item);
                }}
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
                  <Badge variant="secondary">{item.category}</Badge>
                  <strong>{item.title}</strong>
                  <p>{item.summary}</p>
                </div>
              </Button>
            );
          })}
        </div>
      </section>

      {active && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) closePreview();
          }}
        >
          <DialogContent className="quit-warning-modal" showCloseButton={false}>
            <header className="quit-warning-modal-head">
              <div>
                <span className="quit-warning-modal-tag">
                  {active.category}
                </span>
                <DialogTitle>{active.title}</DialogTitle>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label="关闭大图预览"
                onClick={closePreview}
              >
                <X size={18} />
              </Button>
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
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
