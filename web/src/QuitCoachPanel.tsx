import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bookmark, ChevronDown, LoaderCircle, Wind } from "lucide-react";
import {
  ApiError,
  clearQuitCoachMemory,
  getQuitCoachState,
  requestQuitRescue,
  saveQuitCoachBaseline,
  updateQuitCoachEpisode,
  type QuitCoachEpisode,
  type QuitCoachRescueResponse,
  type QuitCoachState,
} from "./api";
import { HoldToConfirmButton, type BoopFaceUpdate } from "./interactions";
import MascotReplyBubble, { MascotReplyPortal } from "./MascotReplyBubble";
import QuitCoachFollowups, {
  pendingSmokingWindows,
} from "./QuitCoachFollowups";
import QuitCoachStats from "./QuitCoachStats";

const HOUR_MS = 3_600_000;
const OUTCOME_DURATIONS = [HOUR_MS, 24 * HOUR_MS];
const BASELINE_FIELDS = [
  ["motivation", "我为什么想戒烟"],
  ["rewardGoal", "想给自己的奖励"],
  ["dependencyNote", "想记住的吸烟习惯"],
] as const;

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
      {renderHeader(
        <button
          ref={rescueButton}
          type="button"
          className="button quit-rescue-button"
          disabled={busy}
          onClick={rescue}
        >
          {operation === "rescue" ? (
            <LoaderCircle size={16} className="spin" aria-hidden="true" />
          ) : (
            <Wind size={16} aria-hidden="true" />
          )}
          {operation === "rescue"
            ? "正在获取建议"
            : activeEpisode
              ? "换个方法"
              : "帮我缓一缓"}
        </button>,
      )}
      <section className="quit-coach" aria-label="戒烟救急与回访">
        {rescueError && (
          <div className="quit-coach-row-heading quit-coach-error" role="alert">
            <span>{rescueError.message}</span>
            {needsSettings && onOpenSettings ? (
              <button
                type="button"
                className="button small secondary"
                onClick={onOpenSettings}
              >
                模型设置
              </button>
            ) : (
              <button
                type="button"
                className="button small secondary"
                disabled={busy}
                onClick={rescue}
              >
                重试
              </button>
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
          {reply?.kind === "action" && (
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
                      <button
                        type="button"
                        className="quit-chip"
                        key={trigger}
                        onClick={() => recordTrigger(trigger)}
                      >
                        {trigger}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="quit-rescue-skip"
                    onClick={() => setReasonDismissed(true)}
                  >
                    跳过
                  </button>
                </fieldset>
              )}
            </MascotReplyBubble>
          )}
        </MascotReplyPortal>
        {state && (
          <QuitCoachFollowups
            key={state.generation}
            episodes={[...followups.values()].sort(
              (a, b) => b.startedAtMs - a.startedAtMs,
            )}
            generation={state.generation}
            busy={busy}
            onSave={(operation) => void save(operation, "回访已保存")}
          />
        )}
        {state && (
          <div className="quit-coach-extras">
            {state.recentEpisodes.length > 0 && (
              <QuitCoachStats state={state} />
            )}
            <details className="quit-coach-memory">
              <summary>
                <span className="coach-extra-icon">
                  <Bookmark size={17} aria-hidden="true" />
                </span>
                <span>戒烟备忘</span>
                <ChevronDown size={15} aria-hidden="true" />
              </summary>
              <form
                className="quit-coach-fields"
                key={JSON.stringify([state.generation, state.baseline])}
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const baseline = Object.fromEntries(
                    BASELINE_FIELDS.map(([name]) => [
                      name,
                      String(form.get(name) ?? ""),
                    ]),
                  );
                  void save(
                    () => saveQuitCoachBaseline(state.generation, baseline),
                    "戒烟备忘已保存",
                  );
                }}
              >
                {BASELINE_FIELDS.map(([name, label]) => (
                  <label key={name}>
                    {label}
                    <input
                      name={name}
                      maxLength={200}
                      defaultValue={state.baseline[name]}
                    />
                  </label>
                ))}
                <button
                  type="submit"
                  className="button small secondary"
                  disabled={busy}
                >
                  保存备忘
                </button>
              </form>
              <div className="quit-coach-clear">
                <span>清除戒烟备忘和回访记录后，触发原因会重新统计。</span>
                <HoldToConfirmButton
                  label="长按清除记忆"
                  disabled={busy}
                  className="button small danger"
                  onConfirm={() =>
                    save(async () => {
                      const next = await clearQuitCoachMemory();
                      setReply(undefined);
                      return next;
                    }, "教练记忆已清除")
                  }
                />
              </div>
            </details>
          </div>
        )}
        {readError && (
          <div className="quit-coach-row-heading" role="alert">
            <span>{readError}</span>
            <button
              type="button"
              className="button small secondary"
              onClick={() => setReload((value) => value + 1)}
            >
              重新读取
            </button>
          </div>
        )}
      </section>
    </>
  );
}
