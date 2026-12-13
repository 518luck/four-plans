import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, LoaderCircle, Wind } from "lucide-react";
import {
  ApiError,
  getQuitCoachState,
  requestQuitRescue,
  updateQuitCoachEpisode,
  type QuitCoachEpisode,
  type QuitCoachRescueResponse,
  type QuitCoachState,
} from "./api";
import type { BoopFaceUpdate } from "./interactions";
import MascotReplyBubble, { MascotReplyPortal } from "./MascotReplyBubble";
import QuitCoachFollowups, {
  QuitCoachHistory,
  pendingSmokingWindows,
} from "./QuitCoachFollowups";
import QuitCoachStats from "./QuitCoachStats";
import type { QuitView } from "./SidebarQuickRail";

const HOUR_MS = 3_600_000;
const OUTCOME_DURATIONS = [HOUR_MS, 24 * HOUR_MS];
function coachSnapshot(state: QuitCoachState) {
  const serverMs = Date.parse(state.serverNow);
  return {
    state,
    clockOffset: serverMs - Date.now(),
    card: state.recentEpisodes.find(
      (episode) => !episode.followupDone && episode.followupDueAtMs > serverMs,
    ),
  };
}

export default function QuitCoachPanel({
  view,
  title,
  renderHeader,
  replyAnchor,
  onOpenSettings,
  mascotName,
  triggerPresets,
  refreshVersion,
  onMascotChange,
  onNotify,
  onUnauthorized,
}: {
  view: QuitView;
  title: string;
  renderHeader: (action: ReactNode) => ReactNode;
  replyAnchor: HTMLDivElement | null;
  onOpenSettings?: () => void;
  mascotName: string;
  triggerPresets: readonly string[];
  refreshVersion: number;
  onMascotChange: (update: BoopFaceUpdate) => void;
  onNotify: (message: string, error?: boolean) => void;
  onUnauthorized: () => void;
}) {
  const showTracking = view === "quit";
  const [snapshot, setSnapshot] = useState<{
    state?: QuitCoachState;
    clockOffset: number;
    card?: QuitCoachEpisode;
  }>({ clockOffset: 0 });
  const [reply, setReply] = useState<QuitCoachRescueResponse>();
  const [reasonDismissed, setReasonDismissed] = useState(false);
  const [operation, setOperation] = useState<"rescue" | "save">();
  const [reload, setReload] = useState(0);
  const [readError, setReadError] = useState("");
  const [rescueError, setRescueError] = useState<Error>();
  const pendingRead = useRef<AbortController | null>(null);
  const rescueButton = useRef<HTMLButtonElement>(null);
  const busy = operation !== undefined;
  const { state, clockOffset, card } = snapshot;
  const serverMs = state ? Date.parse(state.serverNow) : 0;
  const activeEpisode =
    card &&
    !card.followupDone &&
    card.followupDueAtMs > Date.now() + clockOffset
      ? card
      : undefined;

  useEffect(() => {
    const read = new AbortController();
    pendingRead.current = read;
    void getQuitCoachState(read.signal)
      .then((next) => {
        if (read.signal.aborted) return;
        setReadError("");
        setSnapshot(coachSnapshot(next));
      })
      .catch((error: unknown) => {
        if (read.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else {
          setReadError(
            error instanceof Error ? error.message : "暂时无法读取回访",
          );
          onMascotChange({ action: "failure" });
        }
      });
    return () => read.abort();
  }, [reload, refreshVersion, onMascotChange, onUnauthorized]);

  useEffect(() => {
    let next = card?.followupDueAtMs ?? Infinity;
    for (const episode of state?.recentEpisodes ?? []) {
      if (!episode.followupDone && episode.followupDueAtMs > serverMs)
        next = Math.min(next, episode.followupDueAtMs);
      for (const duration of OUTCOME_DURATIONS) {
        const end = episode.startedAtMs + duration;
        // Coverage also changes when an already-confirmed episode matures.
        if (end > serverMs) next = Math.min(next, end);
      }
    }
    const timer = Number.isFinite(next)
      ? window.setTimeout(
          () => setReload((value) => value + 1),
          Math.max(0, next - Date.now() - clockOffset) + 150,
        )
      : undefined;
    const refreshOnReturn = () => {
      if (!document.hidden) setReload((value) => value + 1);
    };
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refreshOnReturn);
    };
  }, [state, card, clockOffset, serverMs]);

  useEffect(() => {
    if (operation !== "rescue") return;
    onMascotChange({ waiting: true });
    return () => onMascotChange({ waiting: false });
  }, [operation, onMascotChange]);

  async function run(kind: "rescue" | "save", task: () => Promise<void>) {
    setOperation(kind);
    try {
      await task();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else {
        if (
          error instanceof ApiError &&
          (error.status === 409 || error.status === 404)
        ) {
          setReply(undefined);
          setReload((value) => value + 1);
        }
        onMascotChange({ action: "failure" });
        if (kind === "rescue") {
          setRescueError(
            error instanceof Error ? error : new Error("获取建议失败，请重试"),
          );
        } else {
          onNotify(
            error instanceof Error ? error.message : "暂时无法保存回访",
            true,
          );
        }
      }
    } finally {
      setOperation(undefined);
    }
  }

  function save(operation: () => Promise<QuitCoachState>, notice: string) {
    return run("save", async () => {
      const next = await operation();
      pendingRead.current?.abort();
      setReadError("");
      setSnapshot(coachSnapshot(next));
      onMascotChange({ action: "success" });
      onNotify(notice);
    });
  }

  function rescue() {
    if (busy) return;
    setRescueError(undefined);
    setReply(undefined);
    setReasonDismissed(false);
    void run("rescue", async () => {
      const next = await requestQuitRescue(
        activeEpisode
          ? {
              replaceEpisodeId: activeEpisode.episodeId,
              currentStrategyKey: activeEpisode.strategyKey,
            }
          : undefined,
      );
      if (next.kind === "action") {
        setSnapshot((current) => ({ ...current, card: next.episode }));
        setReload((value) => value + 1);
      }
      setReply(next);
      onMascotChange({
        action:
          next.kind === "urgent" || next.kind === "medication"
            ? "wary"
            : "affirm",
      });
    });
  }

  function recordTrigger(triggerKey: string) {
    if (busy || reply?.kind !== "action") return;
    const { episode, generation } = reply;
    void save(async () => {
      const next = await updateQuitCoachEpisode(episode.episodeId, {
        generation,
        triggerKey,
      });
      setReasonDismissed(true);
      return next;
    }, "已记下这次的原因");
  }

  const choosingReason =
    reply?.kind === "action" && !reply.episode.triggerKey && !reasonDismissed;
  useEffect(() => {
    if (!choosingReason) return;
    return () => {
      if (document.activeElement === document.body)
        rescueButton.current?.focus({ preventScroll: true });
    };
  }, [choosingReason]);

  const followups = new Map(
    state?.pendingFollowups.map((episode) => [episode.episodeId, episode]),
  );
  for (const episode of state?.recentEpisodes ?? []) {
    const { due1h, due24h } = pendingSmokingWindows(episode);
    if (due1h || due24h) followups.set(episode.episodeId, episode);
  }

  const guidance = reply?.kind !== "action" ? reply : undefined;

  const needsSettings =
    rescueError instanceof ApiError && rescueError.code === "ai_not_configured";

  return (
    <>
      {!showTracking ? (
        <header className="quit-heading">
          <h1>{title}</h1>
        </header>
      ) : (
        renderHeader(
          <Button
            ref={rescueButton}
            type="button"
            variant="ghost"
            className="quit-rescue-button"
            disabled={busy}
            onClick={rescue}
          >
            {operation === "rescue" ? (
              <Spinner data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Wind data-icon="inline-start" aria-hidden="true" />
            )}
            <span>
              {operation === "rescue"
                ? "正在获取建议"
                : activeEpisode
                  ? "换个方法"
                  : "帮我缓一缓"}
              <small aria-hidden="true">试一个缓解烟瘾的方法</small>
            </span>
            <ChevronRight data-icon="inline-end" />
          </Button>,
        )
      )}
      <section
        className="quit-coach"
        aria-label="戒烟救急"
        hidden={!showTracking || (!rescueError && !reply)}
      >
        {rescueError && (
          <div className="quit-coach-row-heading quit-coach-error" role="alert">
            <span>{rescueError.message}</span>
            {needsSettings && onOpenSettings ? (
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={onOpenSettings}
              >
                模型设置
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                type="button"
                disabled={busy}
                onClick={rescue}
              >
                重试
              </Button>
            )}
          </div>
        )}
        {guidance && (
          <div className="quit-coach-guidance" role="alert">
            <strong>{guidance.title}</strong>
            <p>{guidance.message}</p>
            <div className="quit-coach-references">
              {guidance.references?.map(({ url, title }) => (
                <a key={url} href={url} target="_blank" rel="noreferrer">
                  {title}
                </a>
              ))}
            </div>
          </div>
        )}
        <MascotReplyPortal anchor={replyAnchor}>
          {showTracking && reply?.kind === "action" && (
            <MascotReplyBubble
              name={mascotName}
              text={reply.comfort.text}
              pending={false}
              onDismiss={() => setReply(undefined)}
            >
              {choosingReason && (
                <fieldset className="quit-rescue-reasons" disabled={busy}>
                  <legend>刚才是什么让你想抽烟？</legend>
                  <div className="quit-trigger-chips">
                    {triggerPresets.map((trigger) => (
                      <Button
                        variant="ghost"
                        type="button"
                        className="quit-chip"
                        key={trigger}
                        onClick={() => recordTrigger(trigger)}
                      >
                        {trigger}
                      </Button>
                    ))}
                  </div>
                  <Button
                    variant="ghost"
                    type="button"
                    className="quit-rescue-skip"
                    onClick={() => setReasonDismissed(true)}
                  >
                    跳过
                  </Button>
                </fieldset>
              )}
            </MascotReplyBubble>
          )}
        </MascotReplyPortal>
      </section>
      {!showTracking && !state && !readError && (
        <div className="quit-loading" role="status">
          <LoaderCircle size={22} className="spin" aria-hidden="true" />
          正在读取{title}…
        </div>
      )}
      {state && (
        <section
          className="quit-coach"
          aria-label="戒烟回访"
          hidden={showTracking}
        >
          {followups.size > 0 ? (
            <QuitCoachFollowups
              key={state.generation}
              episodes={[...followups.values()].sort(
                (a, b) => b.startedAtMs - a.startedAtMs,
              )}
              generation={state.generation}
              busy={busy}
              onSave={(operation) => void save(operation, "回访已保存")}
            />
          ) : (
            <p className="quit-followup-status">
              {state.recentEpisodes.length > 0
                ? "暂无待回访"
                : "还没有回访记录"}
            </p>
          )}
          {state.recentEpisodes.length > 0 && (
            <div className="quit-coach-extras">
              <QuitCoachStats state={state} />
            </div>
          )}
          <QuitCoachHistory episodes={state.recentEpisodes} />
        </section>
      )}
      {readError && (
        <div className="quit-coach-row-heading" role="alert">
          <span>{readError}</span>
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => setReload((value) => value + 1)}
          >
            重新读取
          </Button>
        </div>
      )}
    </>
  );
}
