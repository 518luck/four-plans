import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Bookmark,
  LoaderCircle,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ApiError,
  addQuitAdviceFavorite,
  deleteQuitAdviceFavorite,
  fetchQuitAdvice,
  type QuitAdvice,
  type QuitAdviceFavorite,
} from "./api";

const AUTO_REFRESH_MS = 5 * 60 * 1000;

export default function QuitAdviceCard({
  favorites,
  aiEnabled,
  refreshTrigger = 0,
  onFavoritesChange,
  onOpenSettings,
  onNotify,
  onUnauthorized,
}: {
  favorites: QuitAdviceFavorite[];
  aiEnabled: boolean;
  refreshTrigger?: number;
  onFavoritesChange: (favorites: QuitAdviceFavorite[]) => void;
  onOpenSettings?: () => void;
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
}) {
  const reduced = useReducedMotion();
  const [advice, setAdvice] = useState<QuitAdvice | null>(null);
  const [loading, setLoading] = useState(aiEnabled);
  const [error, setError] = useState("");
  const [favBusy, setFavBusy] = useState(false);
  const [customText, setCustomText] = useState("");
  const lastLoadedAt = useRef(0);
  const currentTextRef = useRef("");
  currentTextRef.current = advice?.text || "";
  const requestSeq = useRef(0);
  const onUnauthorizedRef = useRef(onUnauthorized);
  onUnauthorizedRef.current = onUnauthorized;

  const loadAdvice = useCallback(async (exclude = "") => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError("");
    try {
      const next = await fetchQuitAdvice(exclude);
      if (seq !== requestSeq.current) return;
      setAdvice(next);
      lastLoadedAt.current = Date.now();
    } catch (err) {
      if (seq !== requestSeq.current) return;
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorizedRef.current();
        return;
      }
      setAdvice(null);
      setError(err instanceof Error ? err.message : "暂时无法获取戒烟劝告");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (aiEnabled) void loadAdvice(currentTextRef.current);
    else {
      setAdvice(null);
      setLoading(false);
    }
    return () => {
      requestSeq.current++;
    };
  }, [aiEnabled, refreshTrigger, loadAdvice]);

  useEffect(() => {
    if (!aiEnabled || loading || !advice) return;
    let timer: number | undefined;
    const scheduleNext = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const remaining = lastLoadedAt.current + AUTO_REFRESH_MS - Date.now();
      timer = window.setTimeout(
        () => {
          if (!document.hidden) void loadAdvice(advice.text);
        },
        Math.max(0, remaining),
      );
    };
    scheduleNext();
    document.addEventListener("visibilitychange", scheduleNext);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", scheduleNext);
    };
  }, [aiEnabled, loadAdvice, loading, advice]);

  const matchedFavorite = advice
    ? favorites.find((item) => item.text === advice.text)
    : undefined;

  async function toggleFavoriteCurrent() {
    if (!advice || favBusy) return;
    setFavBusy(true);
    try {
      if (matchedFavorite) {
        const res = await deleteQuitAdviceFavorite(matchedFavorite.id);
        onFavoritesChange(res.favorites);
        onNotify("已取消收藏");
      } else {
        const res = await addQuitAdviceFavorite({
          text: advice.text,
          category: advice.category,
          source: advice.source,
        });
        onFavoritesChange(res.favorites);
        onNotify("已收藏这条劝告");
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      onNotify(err instanceof Error ? err.message : "操作失败", true);
    } finally {
      setFavBusy(false);
    }
  }

  async function handleAddCustom(event: FormEvent) {
    event.preventDefault();
    const trimmed = customText.trim();
    if (!trimmed || favBusy) return;
    setFavBusy(true);
    try {
      const res = await addQuitAdviceFavorite({
        text: trimmed,
        category: "写给自己",
        source: "custom",
      });
      onFavoritesChange(res.favorites);
      setCustomText("");
      onNotify("已添加到收藏");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      onNotify(err instanceof Error ? err.message : "添加失败", true);
    } finally {
      setFavBusy(false);
    }
  }

  async function handleRemoveFavorite(id: string) {
    if (favBusy) return;
    setFavBusy(true);
    try {
      const res = await deleteQuitAdviceFavorite(id);
      onFavoritesChange(res.favorites);
      onNotify("已移除收藏");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      onNotify(err instanceof Error ? err.message : "移除失败", true);
    } finally {
      setFavBusy(false);
    }
  }

  return (
    <Collapsible
      className="quit-advice-strip"
      render={<section aria-label="戒烟劝告" />}
    >
      <div className="quit-advice-quote">
        <div className="quit-advice-top">
          <div className="quit-advice-badges">
            <span className="quit-advice-source">
              <Sparkles size={12} />
              {advice ? `清醒提醒 · ${advice.model}` : "清醒提醒"}
            </span>
            {aiEnabled && advice && (
              <span className="quit-advice-hint">每 5 分钟更新</span>
            )}
          </div>
          <div className="quit-advice-actions">
            {(!aiEnabled || error) && onOpenSettings && (
              <Button
                variant="ghost"
                type="button"
                className="quit-link-btn"
                onClick={onOpenSettings}
              >
                <SlidersHorizontal size={12} />
                模型设置
              </Button>
            )}
            {aiEnabled && (
              <>
                <Button
                  variant="ghost"
                  type="button"
                  className={`quit-text-action${matchedFavorite ? " is-active" : ""}`}
                  disabled={!advice || favBusy}
                  onClick={() => void toggleFavoriteCurrent()}
                >
                  <Bookmark
                    size={12}
                    fill={matchedFavorite ? "currentColor" : "none"}
                  />
                  {matchedFavorite ? "已收藏" : "收藏"}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  className="quote-refresh"
                  disabled={loading}
                  aria-label={error ? "重试" : "换一条"}
                  title={error ? "重试" : "换一条"}
                  onClick={() => void loadAdvice(currentTextRef.current)}
                >
                  {loading ? (
                    <LoaderCircle
                      size={12}
                      className="spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <RefreshCw size={12} aria-hidden="true" />
                  )}
                </Button>
              </>
            )}
            <CollapsibleTrigger
              render={<Button variant="ghost" />}
              type="button"
              className="quit-text-action"
            >
              <Bookmark size={12} />
              收藏夹 ({favorites.length})
            </CollapsibleTrigger>
          </div>
        </div>

        {!aiEnabled ? (
          <p className="quit-advice-text is-muted">
            请在「个人设置 → 模型供应商 →
            默认模型」中启用戒烟劝告，并确认所选模型可用。
          </p>
        ) : error ? (
          <p className="quit-advice-text is-muted" role="alert">
            {error}
          </p>
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            {loading && !advice ? (
              <motion.p
                key="loading"
                className="quit-advice-text is-muted"
                initial={reduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduced ? undefined : { opacity: 0 }}
              >
                正在为你准备一句劝告…
              </motion.p>
            ) : advice ? (
              <motion.p
                key={advice.id}
                className="quit-advice-text"
                initial={reduced ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
              >
                {advice.text}
              </motion.p>
            ) : null}
          </AnimatePresence>
        )}
      </div>

      <CollapsibleContent>
        <div className="quit-advice-favorites">
          <form
            className="quit-advice-custom-form"
            onSubmit={(e) => void handleAddCustom(e)}
          >
            <Input
              type="text"
              maxLength={300}
              placeholder="写一句提醒自己的话并收藏，例如：绝对不抽第一口"
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
            />
            <Button
              size="sm"
              type="submit"
              disabled={favBusy || !customText.trim()}
            >
              <Plus size={13} />
              添加收藏
            </Button>
          </form>

          {!favorites.length ? (
            <div className="quit-sub-empty">
              还没有收藏的劝告，刷到触动自己的句子点「收藏」就会留在这里。
            </div>
          ) : (
            <div className="quit-favorites-list">
              {favorites.map((item) => (
                <div key={item.id} className="quit-favorite-item">
                  <div className="quit-favorite-content">
                    <span className="quit-favorite-tag">
                      {item.category ||
                        (item.source === "ai"
                          ? "AI 定制"
                          : item.source === "custom"
                            ? "写给自己"
                            : "精选")}
                    </span>
                    <p>{item.text}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    type="button"
                    className="danger-hover"
                    disabled={favBusy}
                    aria-label="取消收藏"
                    title="取消收藏"
                    onClick={() => void handleRemoveFavorite(item.id)}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
