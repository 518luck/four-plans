import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FieldSet, FieldLegend } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useId, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import Modal from "./Modal";
import QuitCoachStats from "./QuitCoachStats";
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

function pendingSmokingWindows(episode: QuitCoachEpisode) {
  return {
    due1h: episode.window1hClosed && episode.effectiveSmoked1h === null,
    due24h: episode.window24hClosed && episode.effectiveSmoked24h === null,
  };
}

type SaveFollowup = (operation: () => Promise<QuitCoachState>) => void;

export default function QuitCoachFollowups({
  title,
  state,
  busy,
  onSave,
}: {
  title: string;
  state: QuitCoachState;
  busy: boolean;
  onSave: SaveFollowup;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const pending = state.pendingFollowups;
  const answered = state.recentEpisodes.filter((item) => item.followupDone);
  const selected =
    pending.find((item) => item.episodeId === selectedId) ??
    answered.find((item) => item.episodeId === selectedId);

  function renderList(episodes: QuitCoachEpisode[]) {
    return (
      <ul className="coach-episode-list">
        {episodes.map((episode) => {
          const { due1h, due24h } = pendingSmokingWindows(episode);
          const feedback = strategyChoices.find(
            ([value]) => value === episode.strategyFeedback,
          )?.[1];
          return (
            <li key={episode.episodeId}>
              <div className="coach-episode-info">
                <time dateTime={episode.startedAt}>
                  {time.format(episode.startedAtMs)}
                </time>
                <strong>{episode.strategyTitle}</strong>
                {episode.triggerKey && <span>{episode.triggerKey}</span>}
              </div>
              {episode.followupDone && (
                <span className="coach-episode-result">
                  {episode.cravingEased !== null &&
                    (episode.cravingEased ? "烟瘾有缓解 · " : "烟瘾没缓解 · ")}
                  {feedback}
                </span>
              )}
              {(!episode.followupDone || due1h || due24h) && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  disabled={busy}
                  onClick={() => setSelectedId(episode.episodeId)}
                >
                  {episode.followupDone ? "补记吸烟情况" : "填写回访"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <>
      <Tabs defaultValue="pending" className="coach-followup-tabs">
        <header className="quit-heading">
          <h1>{title}</h1>
          <TabsList aria-label="回访记录">
            <TabsTrigger value="pending">
              待回访
              {pending.length > 0 && (
                <Badge className="px-1.5">{pending.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="answered">已回访</TabsTrigger>
            <TabsTrigger value="stats">回访统计</TabsTrigger>
          </TabsList>
        </header>
        <TabsContent value="pending">
          <p className="coach-followup-hint">
            使用「帮我缓一缓」15
            分钟后，可以在这里反馈效果。下次会优先推荐你觉得有帮助的方法。
          </p>
          {pending.length ? (
            renderList(pending)
          ) : (
            <p className="quit-followup-status">暂无待回访</p>
          )}
        </TabsContent>
        <TabsContent value="answered">
          {answered.length ? (
            <>
              <p className="coach-followup-hint">
                救急满 1 小时和 24
                小时后，可以补记是否抽烟。补记不会重置戒烟计时。
              </p>
              {renderList(answered)}
            </>
          ) : (
            <p className="quit-followup-status">暂无已回访记录</p>
          )}
        </TabsContent>
        <TabsContent value="stats">
          <QuitCoachStats state={state} />
        </TabsContent>
      </Tabs>
      {selected && (
        <Modal
          title={selected.followupDone ? "补记吸烟情况" : "15 分钟回访"}
          onClose={() => {
            if (!busy) setSelectedId(undefined);
          }}
        >
          <FollowupForm
            episode={selected}
            generation={state.generation}
            busy={busy}
            draft={drafts[selected.episodeId] ?? {}}
            edit={(patch) =>
              setDrafts((current) => ({
                ...current,
                [selected.episodeId]: {
                  ...current[selected.episodeId],
                  ...patch,
                },
              }))
            }
            onSave={(operation) =>
              onSave(async () => {
                const next = await operation();
                setSelectedId(undefined);
                setDrafts((current) => {
                  const remaining = { ...current };
                  delete remaining[selected.episodeId];
                  return remaining;
                });
                return next;
              })
            }
          />
        </Modal>
      )}
    </>
  );
}

function FollowupForm({
  episode,
  generation,
  busy,
  draft,
  edit,
  onSave,
}: {
  episode: QuitCoachEpisode;
  generation: string;
  busy: boolean;
  draft: Draft;
  edit: (patch: Partial<Draft>) => void;
  onSave: SaveFollowup;
}) {
  const [attempted, setAttempted] = useState(false);
  const validationId = useId();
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
  const showValidation = attempted && Boolean(validation);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (validation) {
      setAttempted(true);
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
    onSave(() => updateQuitCoachEpisode(episode.episodeId, answers));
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
    <form className="coach-followup-form" onSubmit={submit}>
      <div className="coach-episode-info">
        <time dateTime={episode.startedAt}>
          {time.format(episode.startedAtMs)}
        </time>
        <strong>{episode.strategyTitle}</strong>
        {episode.strategyAction && <span>{episode.strategyAction}</span>}
      </div>
      <FieldSet
        className="coach-followup-fields"
        aria-label="本次回访"
        disabled={busy}
      >
        {!episode.followupDone && (
          <div className="coach-question-list">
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
                open={Boolean(draft.outcomesOpen)}
                onOpenChange={(open) => edit({ outcomesOpen: open })}
              >
                <CollapsibleTrigger
                  render={<Button variant="ghost" size="sm" />}
                >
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
          aria-describedby={showValidation ? validationId : undefined}
          disabled={busy}
        >
          {episode.followupDone ? "保存补记" : "保存回访"}
        </Button>
      </div>
    </form>
  );
}
