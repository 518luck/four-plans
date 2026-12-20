import { memo, useMemo, useState, type ReactNode } from "react";
import {
  BookOpen,
  CalendarCheck,
  Files,
  Plug,
  Search,
  Settings,
  Terminal,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { boardTools, type BoardToolName } from "../../shared/boardTools";
import type {
  ReplyThought,
  ReplyToolCall,
  TraceState,
} from "../../shared/trajectory";
import ChatMarkdown from "./ChatMarkdown";
import type { ReplyFrame } from "./chatStream";
import { skillLabel } from "./trajectory/stream";

const actions = new Map<string, [string, LucideIcon]>([
  ["ls", ["列出附件", Files]],
  ["grep", ["搜索附件", Search]],
  ["read", ["读取附件", BookOpen]],
  ["load_skill", ["加载技能", Settings]],
  ["run_skill", ["运行技能", Terminal]],
  ["read_plans", ["查看近期计划", CalendarCheck]],
  ["create_plan", ["创建计划", CalendarCheck]],
  ["propose_reschedule", ["拟定改期草案", CalendarCheck]],
  ["read_history", ["检索历史", Search]],
  ["read_quit_summary", ["查看戒烟进度", BookOpen]],
]);

function toolAction(name: string): [string, LucideIcon] {
  if (Object.hasOwn(boardTools, name))
    return [boardTools[name as BoardToolName].label, CalendarCheck];
  if (name.startsWith("mcp__")) return ["调用 MCP 工具", Plug];
  return actions.get(name) ?? ["调用工具", Wrench];
}

const states = {
  running: "执行中",
  complete: "已完成",
  failed: "失败",
  interrupted: "已中断",
};

function status(state: TraceState) {
  if (state === "running") return "running";
  if (state !== "complete") return "error";
}

function summarize(calls: ReplyToolCall[]) {
  const counts = new Map<string, number>();
  for (const call of calls) {
    const [action] = toolAction(call.toolName);
    counts.set(action, (counts.get(action) ?? 0) + 1);
  }
  return Array.from(
    counts,
    ([label, count]) => label + " " + count + " 次",
  ).join(" · ");
}

type Step = ReplyToolCall | ReplyThought;
type RenderThought = (step: ReplyThought) => ReactNode;

const ChatToolSummary = memo(function ChatToolSummary({
  steps,
  renderThought,
}: {
  steps: Step[];
  renderThought?: RenderThought;
}) {
  const [expanded, setExpanded] = useState<boolean>();
  const calls = steps.filter((step) => "toolName" in step);
  const title = summarize(calls);
  const [, Icon] = toolAction(calls[0]?.toolName ?? "");
  const hasThoughts = steps.length > calls.length;
  const failed = calls.filter((call) => call.state === "failed").length;
  const running = calls.some((call) => call.state === "running");
  const interrupted = calls.some((call) => call.state === "interrupted");
  const note = [
    failed > 0 && failed + " 次失败",
    interrupted && states.interrupted,
    running && states.running,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <TraceCollapsible open={expanded ?? hasThoughts} onOpenChange={setExpanded}>
      {calls.length > 0 && (
        <TraceCollapsibleTrigger
          className="min-h-7"
          title={note ? title + "，" + note : title}
        >
          <TraceLine
            status={
              failed || interrupted ? "error" : running ? "running" : undefined
            }
          >
            <TraceIcon>
              <Icon />
            </TraceIcon>
            <TraceTitle>{title}</TraceTitle>
            {note && <TraceDescription> · {note}</TraceDescription>}
          </TraceLine>
        </TraceCollapsibleTrigger>
      )}
      <TraceCollapsibleContent className="m-0 border-0 p-0">
        <Trace className={calls.length ? "ai-chat-steps" : "gap-0"}>
          {steps.map((step) => {
            if (!("toolName" in step)) return renderThought?.(step);
            const { id, toolName, state, skillName } = step;
            const [action, ActionIcon] = toolAction(toolName);
            return (
              <TraceLine key={id} status={status(state)}>
                <TraceIcon>
                  <ActionIcon />
                </TraceIcon>
                <TraceTitle title={toolName}>
                  {action}{" "}
                  {skillName
                    ? skillLabel(skillName)
                    : toolName !== "load_skill" &&
                      toolName !== "run_skill" && (
                        <code className="text-xs">{toolName}</code>
                      )}
                </TraceTitle>
                <TraceDescription>{states[state]}</TraceDescription>
              </TraceLine>
            );
          })}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
});

function groupToolCalls(
  calls: ReplyToolCall[] = [],
  thoughts: ReplyThought[] = [],
) {
  const groups = new Map<number, Step[]>();
  let offset = 0;
  function add(step: Step) {
    const group = groups.get(offset);
    if (group) group.push(step);
    else groups.set(offset, [step]);
  }
  let next = 0;
  for (let i = 0; i <= calls.length; i++) {
    while (thoughts[next]?.afterTools === i) add(thoughts[next++]);
    if (i < calls.length) {
      offset = calls[i].replyOffset;
      add(calls[i]);
    }
  }
  return groups;
}

export function ReplyContent({
  text,
  additions,
  streaming,
  calls,
  thoughts,
  renderThought,
}: {
  text: string;
  additions?: ReplyFrame["additions"];
  streaming: boolean;
  calls?: ReplyToolCall[];
  thoughts?: ReplyThought[];
  renderThought?: RenderThought;
}) {
  const groups = useMemo(() => groupToolCalls(calls, thoughts), [calls, thoughts]);
  const parts: ReactNode[] = [];
  let start = 0;
  function markdown(end: number) {
    if (end <= start) return;
    parts.push(
      <ChatMarkdown
        key={start}
        text={text.slice(start, end)}
        streaming={streaming && end === text.length}
        additions={
          start
            ? additions?.map((part) => ({
                ...part,
                start: Math.max(0, part.start - start),
              }))
            : additions
        }
      />,
    );
    start = end;
  }
  // Wait for text playback to reach the call. Equal offsets mean no intervening prose.
  for (const [replyOffset, group] of groups) {
    if (replyOffset > text.length) break;
    markdown(replyOffset);
    parts.push(
      <ChatToolSummary
        key={"steps-" + replyOffset}
        steps={group}
        renderThought={renderThought}
      />,
    );
  }
  markdown(text.length);
  return parts;
}
