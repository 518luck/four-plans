import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { FieldSet, FieldLegend } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useId, useRef, useState, type FormEvent } from "react";
import { ChevronDown, Timer } from "lucide-react";
import {
  updateQuitCoachEpisode,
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
  const idPrefix = useId();
  return (
    <FieldSet className="coach-question">
      <FieldLegend variant="label">{question}</FieldLegend>
      <RadioGroup
        className="coach-choices"
        name={name}
        aria-label={question}
        value={value ?? null}
        onValueChange={(next) => {
          const option = options.find(([id]) => id === next);
          if (option) onChange(option[0]);
        }}
      >
        {options.map(([id, label], index) => (
          <Label key={id} htmlFor={`${idPrefix}-${index}`}>
            <RadioGroupItem id={`${idPrefix}-${index}`} value={id} />
            {label}
          </Label>
        ))}
      </RadioGroup>
    </FieldSet>
  );
}

export function pendingSmokingWindows(episode: QuitCoachEpisode) {
  return {
    due1h: episode.window1hClosed && episode.effectiveSmoked1h === null,
    due24h: episode.window24hClosed && episode.effectiveSmoked24h === null,
  };
}

export function QuitCoachHistory({
  episodes,
}: {
  episodes: readonly QuitCoachEpisode[];
}) {
  const answered = episodes.filter((episode) => episode.followupDone);
  if (answered.length === 0) return null;

  return (
    <section className="quit-followup-history" aria-label="已回访">
      <h2>已回访</h2>
      <ul>
        {answered.map((episode) => {
          const feedback = strategyChoices.find(
            ([id]) => id === episode.strategyFeedback,
          )?.[1];
          return (
            <li key={episode.episodeId}>
              <div>
                <strong>{episode.strategyTitle}</strong>
                <time dateTime={episode.startedAt}>
                  {time.format(episode.startedAtMs)}
                </time>
              </div>
              <div>
                {episode.cravingEased !== null && (
                  <span>
                    {episode.cravingEased ? "烟瘾有缓解" : "烟瘾没缓解"}
                  </span>
                )}
                {feedback && (
                  <span>
                    {episode.strategyFeedback === "not_tried"
                      ? "未尝试动作"
                      : `动作${feedback}`}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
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
  const history = useRef<HTMLButtonElement>(null);
  const [otherEpisodesOpen, setOtherEpisodesOpen] = useState(false);
  const validationId = useId();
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
  if (!episode.followupDone && !draft.cravingEased)
    validation = draft.strategyFeedback
      ? "请选择烟瘾是否缓解。"
      : "请回答烟瘾是否缓解，以及动作是否有帮助。";
  else if (!episode.followupDone && !draft.strategyFeedback)
    validation = "请选择动作是否有帮助。";
  else if (episode.followupDone && !smoked1h && !smoked24h)
    validation = "请至少确认一个时间段是否抽烟。";
  else if (smoked1h === "yes" && smoked24h === "no")
    validation = "前 1 小时已经抽烟，前 24 小时的回答也需包含这次记录。";
  const showValidation = attemptedId === id && Boolean(validation);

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
      const state = await updateQuitCoachEpisode(id, answers);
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
    <div className="coach-question-list">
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
    </div>
  );

  return (
    <section className="coach-followups" aria-label="待回访">
      <header className="coach-followup-header">
        <div className="coach-followup-heading">
          <h2>
            <Timer size={20} strokeWidth={1.8} aria-hidden="true" />
            {episode.followupDone ? "吸烟情况回访" : "15 分钟回访"}
          </h2>
          <p>
            {episode.strategyTitle} ·{" "}
            <time dateTime={episode.startedAt}>
              {time.format(episode.startedAtMs)}
            </time>
          </p>
        </div>
        {episodes.length > 1 && (
          <Collapsible
            className="coach-followup-history"
            open={otherEpisodesOpen}
            onOpenChange={setOtherEpisodesOpen}
          >
            <CollapsibleTrigger
              ref={history}
              render={<Button variant="ghost" />}
            >
              其他待回访（{episodes.length - 1}）
              <ChevronDown size={14} aria-hidden="true" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul>
                {episodes
                  .filter((item) => item.episodeId !== id)
                  .map((item) => (
                    <li key={item.episodeId}>
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => {
                          setSelectedId(item.episodeId);
                          setAttemptedId(undefined);
                          setOtherEpisodesOpen(false);
                          history.current?.focus();
                        }}
                      >
                        <span>{item.strategyTitle}</span>
                        <time dateTime={item.startedAt}>
                          {time.format(item.startedAtMs)}
                        </time>
                      </Button>
                    </li>
                  ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        )}
      </header>
      <form onSubmit={submit}>
        <FieldSet
          className="coach-followup-fields"
          aria-label="本次回访"
          disabled={busy}
        >
          {!episode.followupDone && (
            <div className="coach-question-list is-feedback">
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
            </div>
          )}
          {episode.followupDone
            ? smokingQuestions
            : (due1h || due24h) && (
                <Collapsible
                  className="coach-followup-outcomes"
                  key={id}
                  open={Boolean(draft.outcomesOpen)}
                  onOpenChange={(open) => {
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
                  <CollapsibleTrigger render={<Button variant="ghost" />}>
                    补记吸烟情况
                    {reportedWindows
                      ? `（已选 ${reportedWindows} 项）`
                      : "（可选）"}
                    <ChevronDown size={14} aria-hidden="true" />
                  </CollapsibleTrigger>
                  <CollapsibleContent>{smokingQuestions}</CollapsibleContent>
                </Collapsible>
              )}
        </FieldSet>
        <div className="coach-followup-submit">
          {showValidation && (
            <p id={validationId} role="alert">
              {validation}
            </p>
          )}
          <Button
            size="sm"
            type="submit"
            className="coach-followup-save"
            aria-describedby={showValidation ? validationId : undefined}
            disabled={busy}
          >
            保存回访
          </Button>
        </div>
      </form>
    </section>
  );
}
