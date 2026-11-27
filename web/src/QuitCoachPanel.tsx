import { useEffect, useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import {
  ApiError,
  clearQuitCoachMemory,
  getQuitCoachState,
  requestQuitRescue,
  saveQuitCoachBaseline,
  submitCoachEpisodeFeedback,
  type QuitCoachEpisode,
  type QuitCoachRescueResponse,
  type QuitCoachState,
  type QuitCoachStrategyFeedback,
  type QuitCoachWindowStats,
} from "./api";
import { EyeTrackerMascot, HoldToConfirmButton } from "./interactions";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const BASELINE_FIELDS = [
  ["motivation", "核心动机"],
  ["rewardGoal", "奖励目标"],
  ["dependencyNote", "依赖备注"],
] as const;
const OUTCOME_WINDOWS = [
  {
    name: "smoked1h",
    effective: "effectiveSmoked1h",
    closed: "window1hClosed",
    label: "第 1 小时",
    duration: HOUR_MS,
  },
  {
    name: "smoked24h",
    effective: "effectiveSmoked24h",
    closed: "window24hClosed",
    label: "前 24 小时",
    duration: DAY_MS,
  },
] as const;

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
          15 分钟回访 · <time dateTime={`PT${seconds}S`}>{time}</time>
        </>
      ) : (
        "15 分钟回访已到期"
      )}
    </span>
  );
}

function CoachStat({
  label,
  coverage,
  children,
}: {
  label: string;
  coverage: number | null;
  children: string;
}) {
  const pct = Math.round((coverage ?? 0) * 100);
  return (
    <div className="quit-coach-stat">
      <div>
        <strong>{label}</strong>
        <span>{coverage === null ? "覆盖率 —" : `覆盖率 ${pct}%`}</span>
      </div>
      <div className="quit-progress-track" aria-hidden="true">
        <div className="quit-progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <span>{children}</span>
    </div>
  );
}

function outcomeSummary(stats: QuitCoachWindowStats): string {
  const rate =
    stats.smokeFreeRate === null
      ? "—"
      : `${Math.round(stats.smokeFreeRate * 100)}%`;
  return `没抽 ${stats.smokeFreeCount} · 已抽 ${stats.smokedCount} · 待确认 ${stats.unknownCount} · 未吸率 ${rate}`;
}

function FollowupForm({
  episode,
  generation,
  busy,
  onSave,
}: {
  episode: QuitCoachEpisode;
  generation: string;
  busy: boolean;
  onSave: (operation: () => Promise<QuitCoachState>) => void;
}) {
  const dueWindows = OUTCOME_WINDOWS.filter(
    (window) => episode[window.effective] === null && episode[window.closed],
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const smoked1h = form.get("smoked1h");
    const smoked24h = form.get("smoked24h");
    const strategyFeedback = form.get(
      "strategyFeedback",
    ) as QuitCoachStrategyFeedback | null;
    if (!strategyFeedback && !smoked1h && !smoked24h) return;
    const reports = {
      generation,
      ...(smoked1h ? { smoked1h: smoked1h === "yes" } : {}),
      ...(smoked24h ? { smoked24h: smoked24h === "yes" } : {}),
    };
    onSave(() =>
      submitCoachEpisodeFeedback(
        episode.episodeId,
        strategyFeedback
          ? {
              ...reports,
              strategyFeedback,
              cravingEased: form.get("cravingEased") === "yes",
            }
          : reports,
      ),
    );
  }

  return (
    <form className="quit-coach-followup" onSubmit={submit}>
      <div className="quit-coach-row-heading">
        <strong>
          {episode.followupDone ? "确认吸烟结果" : "15 分钟回访"} ·{" "}
          {episode.strategyTitle}
        </strong>
        <time dateTime={episode.startedAt}>
          {new Intl.DateTimeFormat("zh-CN", {
            timeZone: "Asia/Shanghai",
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          }).format(episode.startedAtMs)}
        </time>
      </div>
      <div className="quit-coach-fields">
        {!episode.followupDone && (
          <>
            <label>
              烟瘾缓解了吗？
              <select name="cravingEased" defaultValue="" required>
                <option value="" disabled>
                  请选择
                </option>
                <option value="yes">有缓解</option>
                <option value="no">没有缓解</option>
              </select>
            </label>
            <label>
              动作有帮助吗？
              <select name="strategyFeedback" defaultValue="" required>
                <option value="" disabled>
                  请选择
                </option>
                <option value="helped">有帮助</option>
                <option value="did_not_help">没帮助</option>
                <option value="not_tried">没试过</option>
              </select>
            </label>
          </>
        )}
        {dueWindows.map(({ name, label }) => (
          <label key={name}>
            {label}抽烟了吗？
            <select
              name={name}
              defaultValue=""
              required={episode.followupDone && dueWindows.length === 1}
            >
              <option value="">待确认</option>
              <option value="no">没抽</option>
              <option value="yes">抽了</option>
            </select>
          </label>
        ))}
        <button
          type="submit"
          className="button small secondary"
          disabled={busy}
        >
          保存回访
        </button>
      </div>
    </form>
  );
}

export default function QuitCoachPanel({
  triggerPresets,
  refreshVersion,
  onNotify,
  onUnauthorized,
}: {
  triggerPresets: readonly string[];
  refreshVersion: number;
  onNotify: (message: string, error?: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [snapshot, setSnapshot] = useState<{
    state: QuitCoachState;
    clockOffset: number;
  }>();
  const [response, setResponse] = useState<QuitCoachRescueResponse>();
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [readError, setReadError] = useState("");
  const state = snapshot?.state;
  const clockOffset = snapshot?.clockOffset ?? 0;
  const serverMs = state ? Date.parse(state.serverNow) : 0;

  useEffect(() => {
    if (busy) return;
    let active = true;
    void getQuitCoachState()
      .then((next) => {
        if (!active) return;
        setReadError("");
        setSnapshot({
          state: next,
          clockOffset: Date.parse(next.serverNow) - Date.now(),
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else
          setReadError(
            error instanceof Error ? error.message : "暂时无法读取回访",
          );
      });
    return () => {
      active = false;
    };
  }, [busy, reload, refreshVersion, onUnauthorized]);

  useEffect(() => {
    if (!state) return;
    let next = Infinity;
    for (const episode of state.recentEpisodes) {
      if (!episode.followupDone && episode.followupDueAtMs > serverMs) {
        next = Math.min(next, episode.followupDueAtMs);
      }
      for (const window of OUTCOME_WINDOWS) {
        const end = episode.startedAtMs + window.duration;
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
  }, [state, clockOffset, serverMs]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    try {
      await operation();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else
        onNotify(
          error instanceof Error ? error.message : "暂时无法保存回访",
          true,
        );
    } finally {
      setBusy(false);
    }
  }

  function save(operation: () => Promise<QuitCoachState>, notice: string) {
    return run(async () => {
      const next = await operation();
      setSnapshot({
        state: next,
        clockOffset: Date.parse(next.serverNow) - Date.now(),
      });
      onNotify(notice);
    });
  }

  function rescue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    void run(async () => {
      setResponse(
        await requestQuitRescue({
          triggerKey: String(form.get("triggerKey") ?? ""),
          message: String(form.get("message") ?? ""),
        }),
      );
      const message = formElement.elements.namedItem("message");
      if (message instanceof HTMLInputElement) message.value = "";
    });
  }

  const responseEpisode =
    response?.kind === "action" &&
    (!state || response.generation === state.generation)
      ? response.episode
      : undefined;
  const activeEpisode =
    state?.recentEpisodes.find(
      (episode) => episode.episodeId === responseEpisode?.episodeId,
    ) ??
    responseEpisode ??
    state?.recentEpisodes.find(
      (episode) => !episode.followupDone && episode.followupDueAtMs > serverMs,
    );
  const guidance =
    response && response.kind !== "action" ? response : undefined;
  const followups = new Map(
    state?.pendingFollowups.map((episode) => [episode.episodeId, episode]),
  );
  for (const episode of state?.recentEpisodes ?? []) {
    if (
      OUTCOME_WINDOWS.some(
        (window) =>
          episode[window.effective] === null && episode[window.closed],
      )
    )
      followups.set(episode.episodeId, episode);
  }

  return (
    <section className="quit-coach" aria-label="戒烟救急与回访">
      <form className="quit-coach-entry" onSubmit={rescue}>
        <div className="quit-coach-entry-action">
          <EyeTrackerMascot />
          <button type="submit" className="button primary" disabled={busy}>
            {busy && (
              <LoaderCircle size={15} className="spin" aria-hidden="true" />
            )}
            现在很想抽 · 一键救急
          </button>
        </div>
        <div className="quit-coach-context">
          <select name="triggerKey" aria-label="触发原因" defaultValue="">
            <option value="">触发原因（可选）</option>
            {triggerPresets.map((trigger) => (
              <option key={trigger}>{trigger}</option>
            ))}
          </select>
          <input
            name="message"
            aria-label="补充说明（可选）"
            placeholder="补充一句现在的情况（可选）"
            maxLength={500}
            readOnly={busy}
          />
        </div>
      </form>

      {guidance ? (
        <div className={`quit-coach-action is-${guidance.kind}`} role="alert">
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
      ) : activeEpisode && !activeEpisode.followupDone ? (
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
        <>
          {[...followups.values()].map((episode) => (
            <FollowupForm
              key={episode.episodeId}
              episode={episode}
              generation={state.generation}
              busy={busy}
              onSave={(operation) => void save(operation, "回访已保存")}
            />
          ))}
          {state.recentEpisodes.length > 0 && (
            <div className="quit-coach-stats" aria-label="戒烟回访统计">
              <CoachStat
                label="15 分钟回访"
                coverage={state.followupStats.coverageRate}
              >
                {`已答 ${state.followupStats.answeredCount}/${state.followupStats.dueCount} · 缓解 ${state.followupStats.easedCount}`}
              </CoachStat>
              <CoachStat
                label="1 小时结局"
                coverage={state.outcome1h.coverageRate}
              >
                {outcomeSummary(state.outcome1h)}
              </CoachStat>
              <CoachStat
                label="24 小时结局"
                coverage={state.outcome24h.coverageRate}
              >
                {outcomeSummary(state.outcome24h)}
              </CoachStat>
            </div>
          )}
          <details className="quit-coach-memory">
            <summary>基线与记忆</summary>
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
                  "基线已保存",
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
                保存基线
              </button>
            </form>
            <div className="quit-coach-clear">
              <span>清除基线与教练回访，并重新开始统计触发原因。</span>
              <HoldToConfirmButton
                label="长按清除记忆"
                disabled={busy}
                className="button small danger"
                onConfirm={() =>
                  save(async () => {
                    const next = await clearQuitCoachMemory();
                    setResponse(undefined);
                    return next;
                  }, "教练记忆已清除")
                }
              />
            </div>
          </details>
        </>
      )}
    </section>
  );
}
