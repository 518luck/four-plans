import { useEffect, useRef, useState, type FormEvent } from "react";
import { Bookmark, ChevronDown, LoaderCircle, Wind } from "lucide-react";
import {
  ApiError,
  clearQuitCoachMemory,
  getQuitCoachState,
  requestQuitRescue,
  saveQuitCoachBaseline,
  type QuitCoachEpisode,
  type QuitCoachRescueResponse,
  type QuitCoachState,
} from "./api";
import { HoldToConfirmButton, type BoopFaceUpdate } from "./interactions";
import QuitCoachFollowups, { pendingSmokingWindows } from "./QuitCoachFollowups";
import QuitCoachStats from "./QuitCoachStats";

const EMPTY_DETAILS = { triggerKey: "", message: "" };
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

function RescueCountdown({
  dueAt,
  clockOffset,
}: {
  dueAt: number;
  clockOffset: number;
}) {
  const remainingSeconds = () =>
    Math.max(0, Math.ceil((dueAt - Date.now() - clockOffset) / 1000));
  const [seconds, setSeconds] = useState(remainingSeconds);
  useEffect(() => {
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((dueAt - Date.now() - clockOffset) / 1000),
      );
      setSeconds(left);
      if (!left) window.clearInterval(timer);
    };
    const timer = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(timer);
  }, [dueAt, clockOffset]);

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <span className="quit-coach-countdown" aria-live="off">
      {seconds ? (
        <>
          距离回访还有 <time dateTime={`PT${seconds}S`}>{time}</time>
        </>
      ) : (
        "15 分钟回访已到期"
      )}
    </span>
  );
}

export default function QuitCoachPanel({
  triggerPresets,
  refreshVersion,
  onMascotChange,
  onNotify,
  onUnauthorized,
}: {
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
  const [guidance, setGuidance] = useState<QuitCoachRescueResponse>();
  const [operation, setOperation] = useState<"rescue" | "save">();
  const [reload, setReload] = useState(0);
  const [rescueDetails, setRescueDetails] = useState(EMPTY_DETAILS);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [readError, setReadError] = useState("");
  const pendingRead = useRef<AbortController | null>(null);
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

  useEffect(() => () => onMascotChange({ typing: false }), [onMascotChange]);

  async function run(kind: "rescue" | "save", task: () => Promise<void>) {
    setOperation(kind);
    try {
      await task();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else {
        if (error instanceof ApiError && error.status === 409)
          setReload((value) => value + 1);
        onMascotChange({ action: "failure" });
        onNotify(
          error instanceof Error ? error.message : "暂时无法保存回访",
          true,
        );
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

  function rescue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    void run("rescue", async () => {
      const next = await requestQuitRescue(
        activeEpisode
          ? {
              ...rescueDetails,
              replaceEpisodeId: activeEpisode.episodeId,
              currentStrategyKey: activeEpisode.strategyKey,
            }
          : rescueDetails,
      );
      if (next.kind === "action") {
        setSnapshot((current) => ({ ...current, card: next.episode }));
        setGuidance(undefined);
        setReload((value) => value + 1);
      } else {
        setGuidance(next);
      }
      onMascotChange({
        action:
          next.kind === "urgent" || next.kind === "medication"
            ? "wary"
            : "affirm",
      });
      setRescueDetails(EMPTY_DETAILS);
      setDetailsOpen(false);
      onMascotChange({ typing: false });
    });
  }

  const followups = new Map(
    state?.pendingFollowups.map((episode) => [episode.episodeId, episode]),
  );
  for (const episode of state?.recentEpisodes ?? []) {
    const { due1h, due24h } = pendingSmokingWindows(episode);
    if (due1h || due24h) followups.set(episode.episodeId, episode);
  }

  const rescueButton = (
    <button type="submit" className="button primary" disabled={busy}>
      {operation === "rescue" && (
        <LoaderCircle size={16} className="spin" aria-hidden="true" />
      )}
      {operation === "rescue"
        ? "正在获取建议"
        : activeEpisode
          ? "换个方法"
          : "帮我缓一缓"}
    </button>
  );

  return (
    <section className="quit-coach" aria-label="戒烟救急与回访">
      <div
        className={`quit-coach-workspace${followups.size ? " has-followups" : ""}`}
      >
        <div className="quit-coach-rescue">
          <form className="quit-coach-entry" onSubmit={rescue}>
            <div className="quit-rescue-intro">
              <span className="quit-rescue-icon" aria-hidden="true">
                <Wind size={24} strokeWidth={1.7} />
              </span>
              <div>
                <h2>现在想抽烟？</h2>
                <p>先试个小动作，15 分钟后再看看。</p>
              </div>
            </div>
            <div className="quit-rescue-controls">
              {!detailsOpen && rescueButton}
              <button
                type="button"
                className="quit-rescue-disclosure"
                aria-expanded={detailsOpen}
                aria-controls="quit-rescue-details"
                disabled={busy}
                onClick={() => setDetailsOpen(!detailsOpen)}
              >
                {detailsOpen
                  ? "收起补充情况"
                  : rescueDetails.triggerKey || rescueDetails.message.trim()
                    ? "已补充情况"
                    : "补充情况"}{" "}
                <ChevronDown size={15} aria-hidden="true" />
              </button>
            </div>
            <fieldset
              id="quit-rescue-details"
              className="quit-rescue-details"
              hidden={!detailsOpen}
              disabled={busy}
              aria-label="补充情况（可选）"
            >
              <label>
                触发原因（可选）
                <select
                  name="triggerKey"
                  value={rescueDetails.triggerKey}
                  onChange={(event) =>
                    setRescueDetails({
                      ...rescueDetails,
                      triggerKey: event.currentTarget.value,
                    })
                  }
                >
                  <option value="">选择原因</option>
                  {triggerPresets.map((trigger) => (
                    <option key={trigger}>{trigger}</option>
                  ))}
                </select>
              </label>
              <label>
                补充说明（可选）
                <input
                  name="message"
                  value={rescueDetails.message}
                  placeholder="说说刚刚发生了什么"
                  maxLength={500}
                  onFocus={(event) =>
                    onMascotChange({
                      typing: event.currentTarget.value.trim() !== "",
                    })
                  }
                  onChange={(event) => {
                    const message = event.currentTarget.value;
                    setRescueDetails({ ...rescueDetails, message });
                    onMascotChange({ typing: message.trim() !== "" });
                  }}
                  onBlur={() => onMascotChange({ typing: false })}
                />
              </label>
            </fieldset>
            {detailsOpen && rescueButton}
          </form>
          {guidance ? (
            <div
              className={`quit-coach-action is-${guidance.kind}`}
              role="alert"
            >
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
          ) : activeEpisode ? (
            <div className="quit-coach-action" role="status">
              <div className="quit-coach-row-heading">
                <strong>{activeEpisode.strategyTitle}</strong>
                <RescueCountdown
                  dueAt={activeEpisode.followupDueAtMs}
                  clockOffset={clockOffset}
                />
              </div>
              <p>{activeEpisode.strategyAction}</p>
              {state?.baseline.motivation && (
                <small>我的戒烟动机 · {state.baseline.motivation}</small>
              )}
            </div>
          ) : null}
        </div>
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
      </div>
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

      {state && (
        <div className="quit-coach-extras">
          {state.recentEpisodes.length > 0 && <QuitCoachStats state={state} />}
          <details className="quit-coach-memory">
            <summary>
              <Bookmark size={16} aria-hidden="true" />
              戒烟备忘
              <ChevronDown
                className="quit-coach-memory-chevron"
                size={15}
                aria-hidden="true"
              />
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
                    setGuidance(undefined);
                    return next;
                  }, "教练记忆已清除")
                }
              />
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
