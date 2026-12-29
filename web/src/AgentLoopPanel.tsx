import { useEffect, useState } from "react";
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
  ["start", "down", ""],
  ["model", "right", ""],
  ["answer", "up", "无工具调用"],
  ["tools", "down", "工具名和参数"],
  ["result", "left", ""],
  ["context", "up", "加入上下文"],
];

type InspectProps = { onInspect: (point: LoopPoint) => void };

export default function AgentLoopPanel({ onInspect }: InspectProps) {
  const [scenario, setScenario] = useState<keyof typeof examples>("skill");
  return (
    <section className="agent-loop">
      <header className="ai-chat-catalog-heading">
        <h1>Agent 循环</h1>
        <FilterToggleGroup<keyof typeof examples>
          className="segmented-control"
          ariaLabel="选择循环示例"
          items={[
            { value: "skill", label: "查阅技能" },
            { value: "plans", label: "查询计划" },
            { value: "direct", label: "直接回答" },
          ]}
          value={scenario}
          onChange={setScenario}
        />
      </header>
      <LoopDemo key={scenario} {...examples[scenario]} onInspect={onInspect} />
      <AgentLoopGuide />
    </section>
  );
}

function LoopDemo({
  question,
  frames,
  direct,
  onInspect,
}: LoopExample & InspectProps) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const frame = frames[index];
  const last = index === frames.length - 1;
  const incoming = index === 0 ? "start" : frame.node;
  const visited = frames.slice(0, index + 1);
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
    <div className="loop-demo">
      <div
        role="group"
        aria-label="Agent 循环图，选择节点查看步骤"
        className="loop-map"
        data-direct={direct}
      >
        <span className="loop-start">
          <MessageCircle aria-hidden="true" />
          用户提问
        </span>
        {nodes.map(({ id, icon: Icon, name, lines }) => {
          const points = loopPoints.filter((point) => point.stage === id);
          const next = frames.findIndex(
            (step, i) => i >= index && step.node === id,
          );
          const target =
            next < 0 ? frames.findIndex((step) => step.node === id) : next;
          return (
            <div
              key={id}
              className="loop-node"
              data-node={id}
              role="group"
              aria-label={name}
            >
              <button
                type="button"
                className="loop-step"
                aria-current={id === frame.node ? "step" : undefined}
                disabled={target < 0}
                onClick={() => seek(target)}
              >
                <strong>
                  <Icon aria-hidden="true" />
                  {name}
                </strong>
                {lines.map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </button>
              {points.length > 0 && (
                <div className="loop-markers">{points.map(marker)}</div>
              )}
            </div>
          );
        })}
        {edges.map(([to, direction, label]) => (
          <span
            key={to}
            className={`loop-edge ${direction}`}
            data-to={to}
            data-active={incoming === to}
          >
            {label && <span>{label}</span>}
          </span>
        ))}
        <RefreshCw className="loop-center" aria-hidden="true" />
        <div className="loop-outside">
          {loopPoints.filter((point) => point.stage === "outside").map(marker)}
          <span>主动关心、日记、飞书提醒和戒烟劝告</span>
        </div>
      </div>
      <div className="loop-player flex min-w-0 flex-col wrap-anywhere">
        <div className="loop-question border-b border-border pb-4">
          <span className="shrink-0 text-xs text-muted-foreground">
            示例提问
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
              {frames.map((_, i) => (
                <i
                  key={i}
                  className={
                    i <= index
                      ? "h-1 flex-1 rounded bg-primary"
                      : "h-1 flex-1 rounded bg-border"
                  }
                />
              ))}
            </span>
          </div>
          <h2 className="pt-3 pb-1.5 text-[17px] font-semibold">
            {frame.title}
          </h2>
          <p className="leading-relaxed text-secondary-foreground">
            {frame.detail}
          </p>
          <div className="mt-3 rounded-md bg-muted p-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap">
            {frame.sample}
          </div>
        </div>
        <div className="loop-totals flex gap-5 text-xs text-secondary-foreground tabular-nums">
          <span>
            <BrainCircuit aria-hidden="true" /> 模型请求
            <b>{visited.filter((step) => step.node === "model").length}</b> 次
          </span>
          <span>
            <Wrench aria-hidden="true" /> 工具调用
            <b>{visited.filter((step) => step.node === "tools").length}</b> 次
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
  );
}
