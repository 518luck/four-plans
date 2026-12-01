import { useRef, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import {
  submitCoachEpisodeFeedback,
  type QuitCoachEpisode,
  type QuitCoachState,
  type QuitCoachStrategyFeedback,
} from "./api";
import "./quit-coach-followups.css";

type YesNo = "yes" | "no";
type Draft = {
  cravingEased?: YesNo;
  strategyFeedback?: QuitCoachStrategyFeedback;
  smoked1h?: YesNo | "";
  smoked24h?: YesNo | "";
  outcomesOpen?: boolean;
};

const time = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const cravingChoices = [
  ["yes", "有缓解"],
  ["no", "没缓解"],
] as const;
const strategyChoices = [
  ["helped", "有帮助"],
  ["did_not_help", "没帮助"],
  ["not_tried", "没试过"],
] as const;
const smokingChoices = [
  ["no", "没抽"],
  ["yes", "抽了"],
  ["", "暂不确定"],
] as const;

function Choices<T extends string>({
  name,
  question,
  options,
  value,
  onChange,
}: {
  name: string;
  question: string;
  options: readonly (readonly [T, string])[];
  value?: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="coach-question">
      <legend>{question}</legend>
      <div className="coach-choices">
        {options.map(([id, label]) => (
          <label key={id}>
            <input
              type="radio"
              name={name}
              value={id}
              checked={value === id}
              onChange={() => onChange(id)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function pendingSmokingWindows(episode: QuitCoachEpisode) {
  return {
    due1h: episode.window1hClosed && episode.effectiveSmoked1h === null,
    due24h: episode.window24hClosed && episode.effectiveSmoked24h === null,
  };
}

export default function QuitCoachFollowups({
  episodes,
  generation,
  busy,
  onSave,
}: {
  episodes: readonly QuitCoachEpisode[];
  generation: string;
  busy: boolean;
  onSave: (operation: () => Promise<QuitCoachState>) => void;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [attemptedId, setAttemptedId] = useState<string>();
  const history = useRef<HTMLDetailsElement>(null);
  const episode =
    episodes.find((item) => item.episodeId === selectedId) ?? episodes[0];
  if (!episode) return null;

  const id = episode.episodeId;
  const draft = drafts[id] ?? {};
  const { due1h, due24h } = pendingSmokingWindows(episode);
  const smoked1h = due1h && draft.smoked1h;
  const smoked24h = due24h && draft.smoked24h;
  const reportedWindows =
    Number(Boolean(smoked1h)) + Number(Boolean(smoked24h));
  let validation = "";
  if (!episode.followupDone && (!draft.cravingEased || !draft.strategyFeedback))
    validation = "请同时回答烟瘾是否缓解、动作是否有帮助。";
  else if (episode.followupDone && !smoked1h && !smoked24h)
    validation = "请至少确认一个时间段是否抽烟。";
  else if (smoked1h === "yes" && smoked24h === "no")
    validation = "前 1 小时已经抽烟，前 24 小时的回答也需包含这次记录。";

  function edit(patch: Partial<Draft>) {
    setSelectedId(id);
    setDrafts((current) => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (validation) {
      setAttemptedId(id);
      return;
    }
    const reports = {
      generation,
      ...(smoked1h ? { smoked1h: smoked1h === "yes" } : {}),
      ...(smoked24h ? { smoked24h: smoked24h === "yes" } : {}),
    };
    const answers =
      !episode.followupDone && draft.cravingEased && draft.strategyFeedback
        ? {
            ...reports,
            cravingEased: draft.cravingEased === "yes",
            strategyFeedback: draft.strategyFeedback,
          }
        : reports;
    onSave(async () => {
      const state = await submitCoachEpisodeFeedback(id, answers);
      setAttemptedId(undefined);
      setDrafts((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      return state;
    });
  }

  const smokingQuestions = (
    <>
      {due1h && (
        <Choices
          name="smoked1h"
          question="前 1 小时抽烟了吗？"
          options={smokingChoices}
          value={draft.smoked1h}
          onChange={(smoked1h) => edit({ smoked1h })}
        />
      )}
      {due24h && (
        <Choices
          name="smoked24h"
          question="前 24 小时抽烟了吗？"
          options={smokingChoices}
          value={draft.smoked24h}
          onChange={(smoked24h) => edit({ smoked24h })}
        />
      )}
    </>
  );

  return (
    <section className="coach-followups" aria-label="待回访">
      <header className="coach-followup-header">
        <div>
          <h3>{episode.followupDone ? "吸烟情况回访" : "15 分钟回访"}</h3>
          <p>
            {episode.strategyTitle} ·{" "}
            <time dateTime={episode.startedAt}>
              {time.format(episode.startedAtMs)}
            </time>
          </p>
        </div>
        {episodes.length > 1 && (
          <details className="coach-followup-history" ref={history}>
            <summary>
              其他待回访（{episodes.length - 1}）
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <ul>
              {episodes
                .filter((item) => item.episodeId !== id)
                .map((item) => (
                  <li key={item.episodeId}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(item.episodeId);
                        setAttemptedId(undefined);
                        if (history.current) {
                          history.current.open = false;
                          history.current.querySelector("summary")?.focus();
                        }
                      }}
                    >
                      <span>{item.strategyTitle}</span>
                      <time dateTime={item.startedAt}>
                        {time.format(item.startedAtMs)}
                      </time>
                    </button>
                  </li>
                ))}
            </ul>
          </details>
        )}
      </header>
      <form onSubmit={submit}>
        <fieldset
          className="coach-followup-fields"
          aria-label="本次回访"
          disabled={busy}
        >
          {!episode.followupDone && (
            <>
              <Choices
                name="cravingEased"
                question="烟瘾缓解了吗？"
                options={cravingChoices}
                value={draft.cravingEased}
                onChange={(cravingEased) => edit({ cravingEased })}
              />
              <Choices
                name="strategyFeedback"
                question="动作有帮助吗？"
                options={strategyChoices}
                value={draft.strategyFeedback}
                onChange={(strategyFeedback) => edit({ strategyFeedback })}
              />
            </>
          )}
          {episode.followupDone
            ? smokingQuestions
            : (due1h || due24h) && (
                <details
                  className="coach-followup-outcomes"
                  key={id}
                  open={Boolean(draft.outcomesOpen)}
                  onToggle={(event) => {
                    const open = event.currentTarget.open;
                    setDrafts((current) =>
                      Boolean(current[id]?.outcomesOpen) === open
                        ? current
                        : {
                            ...current,
                            [id]: { ...current[id], outcomesOpen: open },
                          },
                    );
                  }}
                >
                  <summary>
                    补记吸烟情况
                    {reportedWindows
                      ? `（已选 ${reportedWindows} 项）`
                      : "（可选）"}
                    <ChevronDown size={14} aria-hidden="true" />
                  </summary>
                  <div className="coach-followup-fields">
                    {smokingQuestions}
                  </div>
                </details>
              )}
        </fieldset>
        <div className="coach-followup-submit">
          <button
            type="submit"
            className="button small secondary"
            disabled={busy}
          >
            保存回访
          </button>
          {attemptedId === id && validation && <p role="alert">{validation}</p>}
        </div>
      </form>
    </section>
  );
}
