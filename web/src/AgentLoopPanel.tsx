import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BrainCircuit,
  ChevronRight,
  CircleCheck,
  Layers3,
  MessageCircle,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SquareTerminal,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterToggleGroup } from "./interactions";
import { examples, type LoopExample } from "./agentLoopExamples";
import {
  loopCategories,
  loopPoints,
  loopStages,
  type LoopPoint,
} from "./agentLoopPositions";
import AgentLoopGuide from "./AgentLoopGuide";
import AgentReplayPicker from "./AgentReplayPicker";
import AgentReplayReport, { ReplayDetails } from "./AgentReplayReport";
import { buildReplay, type Replay } from "./agentReplay";
import "./agent-loop.css";

const nodes = [
  {
    id: "context",
    icon: Layers3,
    name: loopStages.context,
    lines: ["指令、历史和本次提问"],
  },
  {
    id: "model",
    icon: BrainCircuit,
    name: "模型判断",
    lines: ["根据上下文直接回复", "或请求调用工具"],
  },
  {
    id: "tools",
    icon: Wrench,
    name: loopStages.tools,
    lines: ["校验参数，按需调用"],
  },
  {
    id: "result",
    icon: SquareTerminal,
    name: loopStages.result,
    lines: ["按调用 ID 匹配结果或错误"],
  },
  { id: "answer", icon: CircleCheck, name: "回复用户", lines: [] },
] as const;

const edges = [
  ["start", "down", "", "", undefined],
  ["model", "right", "", "", "context"],
  ["answer", "up", "无工具调用", "保存回复", "model"],
  ["tools", "down", "工具名和参数", "调用记录", "model"],
  ["result", "left", "", "", "tools"],
  ["context", "up", "加入上下文", "下次请求", "result"],
] as const;

type InspectProps = { onInspect: (point: LoopPoint) => void };

type Mode = keyof typeof examples | "replay";

export default function AgentLoopPanel({
  onInspect,
  onUnauthorized,
}: InspectProps & { onUnauthorized: () => void }) {
  const [scenario, setScenario] = useState<Mode>("skill");
  return (
    <section className="agent-loop">
      <header className="ai-chat-catalog-heading">
        <h1>Agent 循环</h1>
        <FilterToggleGroup<Mode>
          className="segmented-control"
          ariaLabel="选择循环示例或真实回放"
          items={[
            { value: "skill", label: "查阅技能" },
            { value: "plans", label: "查询计划" },
            { value: "direct", label: "直接回答" },
            { value: "replay", label: "真实回放" },
          ]}
          value={scenario}
          onChange={setScenario}
        />
      </header>
      {scenario === "replay" ? (
        <AgentReplayPicker onUnauthorized={onUnauthorized}>
          {(run, answer) => (
            <LoopPlayer
              key={run.id}
              data={buildReplay(run, answer)}
              onInspect={onInspect}
            />
          )}
        </AgentReplayPicker>
      ) : (
        <>
          <LoopPlayer
            key={scenario}
            data={examples[scenario]}
            onInspect={onInspect}
          />
          <AgentLoopGuide />
        </>
      )}
    </section>
  );
}

function LoopPlayer({
  data,
  onInspect,
}: InspectProps & { data: LoopExample | Replay }) {
  const { question, frames, direct } = data;
  const replay = "run" in data ? data : undefined;
  const panel = useRef<HTMLDivElement>(null);
  const [details, setDetails] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const frame = frames[index];
  const last = index === frames.length - 1;
  const incoming = index === 0 ? "start" : frame.node;
  const current = replay?.frames[index];
  const terminal = replay && replay.run.state !== "complete";
  const unrecorded = replay && !replay.frames.some((f) => f.node === "model");
  const visited = frames.slice(0, index + 1);
  const toolCount = visited.reduce(
    (count, f, i) =>
      count +
      (f.node === "tools" ? (replay?.frames[i].records.length ?? 1) : 0),
    0,
  );
  const modelCount = visited.filter((step) => step.node === "model").length;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      setIndex(index + 1);
      if (index + 2 === frames.length) setPlaying(false);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [playing, index, frames]);

  function seek(next: number) {
    setPlaying(false);
    setIndex(next);
  }

  function jump(next: number) {
    seek(next);
    if (replay) panel.current?.scrollIntoView({ block: "nearest" });
  }

  function marker(point: LoopPoint) {
    const { name, icon: Icon } = loopCategories[point.category];
    return (
      <button
        type="button"
        key={point.category}
        className="loop-marker"
        data-category={point.category}
        aria-haspopup="dialog"
        aria-label={`${point.label} · 查看${name}`}
        title={`查看${name}在「${loopStages[point.stage]}」的作用`}
        onClick={() => {
          setPlaying(false);
          onInspect(point);
        }}
      >
        <Icon aria-hidden="true" />
        {point.label}
        {point.stage === "outside" && <ChevronRight aria-hidden="true" />}
      </button>
    );
  }

  return (
    <>
      <div className="loop-demo" data-replay={!!replay}>
        <div
          role="group"
          aria-label="Agent 循环图，选择节点查看步骤"
          className="loop-map"
          data-direct={direct}
        >
          <span className="loop-start">
            <MessageCircle aria-hidden="true" />
            {replay?.source ?? "用户提问"}
          </span>
          {nodes.map(({ id, icon: Icon, name, lines }) => {
            const points = replay
              ? replay.jumps
                  .filter((j) => j.node === id)
                  .map((j) => {
                    const Icon = loopCategories[j.category].icon;
                    return (
                      <button
                        key={j.category}
                        className="loop-marker"
                        type="button"
                        data-category={j.category}
                        onClick={() => jump(j.index)}
                        aria-label={`跳到第 ${j.index + 1} 步 · ${j.label}`}
                      >
                        <Icon aria-hidden="true" />
                        {j.label}
                      </button>
                    );
                  })
              : loopPoints.filter((point) => point.stage === id).map(marker);
            const heading = replay
              ? {
                  answer: terminal ? "轮次状态" : "正式回复",
                  tools: "请求工具",
                  result: "工具结果",
                  model: "模型请求",
                  context: "请求上下文",
                }[id]
              : name;
            const next = frames.findIndex(
              (step, i) => i >= index && step.node === id,
            );
            const target =
              replay && id === "answer"
                ? frames.length - 1
                : next < 0
                  ? frames.findIndex((step) => step.node === id)
                  : next;
            const subtitles = replay
              ? [
                  target < 0
                    ? "未记录"
                    : {
                        model: "查看当次模型和输出",
                        context: "查看输入变化",
                        tools: "查看工具名和参数",
                        result: "查看返回内容或错误",
                        answer: "",
                      }[id],
                ]
              : lines;
            return (
              <div
                key={id}
                className="loop-node"
                data-node={id}
                role="group"
                aria-label={heading}
              >
                <button
                  type="button"
                  className="loop-step"
                  aria-current={id === frame.node ? "step" : undefined}
                  disabled={target < 0}
                  onClick={() => jump(target)}
                >
                  <strong>
                    <Icon aria-hidden="true" />
                    {heading}
                  </strong>
                  {subtitles.filter(Boolean).map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                </button>
                {points.length > 0 && (
                  <div className="loop-markers">{points}</div>
                )}
              </div>
            );
          })}
          {edges.map(([to, direction, demoLabel, realLabel, from]) => {
            const label = replay
              ? terminal && to === "answer"
                ? "终止状态"
                : realLabel
              : demoLabel;
            const linked =
              !replay ||
              (index === 0
                ? frame.node === "context"
                : frames[index - 1].node === from);
            return (
              <span
                key={to}
                className={`loop-edge ${direction}`}
                data-to={to}
                data-active={
                  incoming === to && linked && !(terminal && to === "answer")
                }
              >
                {label && <span>{label}</span>}
              </span>
            );
          })}
          <RefreshCw className="loop-center" aria-hidden="true" />
          <div className="loop-outside">
            {replay ? (
              <span>只读回放 · 点节点和标签查看本轮记录，不会重新执行</span>
            ) : (
              <>
                {loopPoints
                  .filter((point) => point.stage === "outside")
                  .map(marker)}
                <span>主动关心、日记、飞书提醒和戒烟劝告</span>
              </>
            )}
          </div>
        </div>
        <div
          ref={panel}
          className="loop-player flex min-w-0 flex-col wrap-anywhere"
        >
          <div className="loop-question border-b border-border pb-4">
            <span className="shrink-0 text-xs text-muted-foreground">
              {replay ? "本轮输入" : "示例提问"}
            </span>
            <p className="pt-1 text-base font-medium">{question}</p>
          </div>
          <div
            className="loop-detail flex-1"
            aria-live="polite"
            aria-atomic="true"
          >
            <div className="flex items-center gap-3 text-xs text-primary tabular-nums">
              <span>
                第 {index + 1} / {frames.length} 步
              </span>
              <span aria-hidden="true" className="flex flex-1 gap-1">
                {frames.length > 22 ? (
                  <span className="h-1 flex-1 overflow-hidden rounded bg-border">
                    <span
                      className="block h-full bg-primary"
                      style={{
                        width: `${((index + 1) * 100) / frames.length}%`,
                      }}
                    />
                  </span>
                ) : (
                  frames.map((_, i) => (
                    <i
                      key={i}
                      className={
                        i <= index
                          ? "h-1 flex-1 rounded bg-primary"
                          : "h-1 flex-1 rounded bg-border"
                      }
                    />
                  ))
                )}
              </span>
            </div>
            <h2 className="pt-3 pb-1.5 text-[17px] font-semibold">
              {frame.title}
            </h2>
            <p className="loop-description leading-relaxed text-secondary-foreground">
              {frame.detail}
            </p>
            <div
              key={index}
              className="loop-sample mt-3 rounded-md bg-muted p-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap"
            >
              {frame.sample}
            </div>
            {replay && (
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => {
                  setPlaying(false);
                  setDetails(true);
                }}
              >
                查看本步记录 <ChevronRight />
              </Button>
            )}
          </div>
          <div className="loop-totals flex gap-5 text-xs text-secondary-foreground tabular-nums">
            <span>
              <BrainCircuit aria-hidden="true" /> 模型请求
              {unrecorded ? (
                "未记录"
              ) : (
                <>
                  <b>{modelCount}</b> 次
                </>
              )}
            </span>
            <span>
              <Wrench aria-hidden="true" /> {replay ? "工具请求" : "工具调用"}
              {replay && direct ? (
                "未记录"
              ) : (
                <>
                  <b>{toolCount}</b> 次
                </>
              )}
            </span>
          </div>
          <div className="loop-controls flex items-center gap-2">
            <Button
              className="mr-auto"
              variant="ghost"
              size="sm"
              onClick={() => {
                if (last) setIndex(0);
                setPlaying(!playing);
              }}
            >
              {last ? <RotateCcw /> : playing ? <Pause /> : <Play />}
              {last ? "重播" : playing ? "暂停" : "播放"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!index}
              onClick={() => seek(index - 1)}
            >
              <ArrowLeft /> 上一步
            </Button>
            <Button size="sm" disabled={last} onClick={() => seek(index + 1)}>
              下一步 <ArrowRight />
            </Button>
          </div>
        </div>
      </div>
      {replay && (
        <AgentReplayReport replay={replay} index={index} seek={jump} />
      )}
      {details && current && (
        <ReplayDetails
          frame={current}
          question={question}
          onClose={() => setDetails(false)}
        />
      )}
    </>
  );
}
