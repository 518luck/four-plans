import { memo, useMemo, useState, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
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
import type {
  ReplyThought,
  ReplyToolCall,
  TraceState,
} from "../../shared/trajectory";
import { skillTitle } from "../../shared/systemSkills";
import ChatMarkdown, { blockAdditions } from "./ChatMarkdown";
import type { ReplyFrame } from "./chatStream";
import { toolAction } from "./chatToolPresentation";

const states = {
  running: "执行中",
  failed: "失败",
  interrupted: "已中断",
};

function status(state: TraceState) {
  if (state === "running") return "running";
  if (state !== "complete") return "error";
}

function ToolStepLine({ step }: { step: ReplyToolCall }) {
  const { toolName, state, skillName, label, summary } = step;
  const [action, ActionIcon] = toolAction(toolName, skillName, label);
  return (
    <TraceLine status={status(state)}>
      <TraceIcon>
        <ActionIcon />
      </TraceIcon>
      <TraceTitle title={toolName}>
        {action}
        {skillName && <> {skillTitle(skillName)}</>}
        {summary && (
          <>
            {" · "}
            <span title={summary}>{summary}</span>
          </>
        )}
      </TraceTitle>
      {state !== "complete" && (
        <TraceDescription>{states[state]}</TraceDescription>
      )}
    </TraceLine>
  );
}

function quoteArgument(argument: string) {
  if (argument === "") return "''";
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(argument)) return argument;
  return "'" + argument.replaceAll("'", "'\\''") + "'";
}

function displayCommand(argv: string[]) {
  const [program, flag, script] = argv;
  // Show the shell script itself for the common `bash -lc "…"` wrapper instead
  // of re-quoting its quotes and semicolons.
  if (
    argv.length === 3 &&
    /^(?:.*\/)?(?:bash|sh|dash|ash|ksh|zsh)$/.test(program ?? "") &&
    /^-[a-zA-Z]*c[a-zA-Z]*$/.test(flag ?? "") &&
    script !== undefined
  )
    return script;
  return argv.map(quoteArgument).join(" ");
}

function DisplayedCommand({ argv }: { argv: string[] }) {
  const line = displayCommand(argv);
  return <code>{line}</code>;
}

function RunSkillTerminal({ step }: { step: ReplyToolCall }) {
  const { state, commands, output } = step;
  const [copied, setCopied] = useState(false);
  const text = output?.trim() ?? "";
  const status =
    state === "running" ? "running" : state === "complete" ? "complete" : "error";
  const copyText = text || (commands ?? []).map(displayCommand).join("\n");
  async function copy() {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be denied; the output remains selectable.
    }
  }
  return (
    <div className="ai-chat-terminal" data-status={status}>
      {!!commands?.length && (
        <div className="ai-chat-terminal-head">
          <span className="ai-chat-terminal-dot" aria-hidden="true" />
          <div className="ai-chat-terminal-commands">
            {commands.map((argv, index) => (
              <div className="ai-chat-terminal-command" key={index}>
                {index === 0 && (
                  <span className="ai-chat-terminal-prompt">workspace</span>
                )}
                <DisplayedCommand argv={argv} />
              </div>
            ))}
          </div>
          <button
            type="button"
            className="ai-chat-terminal-copy"
            aria-label={copied ? "已复制" : "复制命令输出"}
            onClick={() => void copy()}
          >
            {copied ? "已复制" : "复制"}
          </button>
        </div>
      )}
      {text && (
        <pre
          className="ai-chat-terminal-output"
          aria-label="命令输出"
          tabIndex={0}
        >
          {text}
        </pre>
      )}
    </div>
  );
}

function summarize(calls: ReplyToolCall[]) {
  const counts = new Map<string, number>();
  for (const call of calls) {
    const [action] = toolAction(call.toolName, call.skillName, call.label);
    counts.set(action, (counts.get(action) ?? 0) + 1);
  }
  return Array.from(
    counts,
    ([label, count]) => label + " " + count + " 次",
  ).join(" · ");
}

type Step = ReplyToolCall | ReplyThought;
type RenderThought = (step: ReplyThought) => ReactNode;

function ReplyError({ error }: { error: string }) {
  return (
    <TraceLine status="error" role="alert" className="min-h-7 text-xs">
      <TraceIcon>
        <CircleAlert className="size-3.5" />
      </TraceIcon>
      <span className="min-w-0 wrap-anywhere">{error}</span>
    </TraceLine>
  );
}

const ChatToolSummary = memo(function ChatToolSummary({
  steps,
  renderThought,
  error,
}: {
  steps: Step[];
  renderThought?: RenderThought;
  error?: string;
}) {
  const [expanded, setExpanded] = useState<boolean>();
  const calls = steps.filter((step) => "toolName" in step);
  const title = summarize(calls);
  const [, Icon] = toolAction(
    calls[0]?.toolName ?? "",
    calls[0]?.skillName,
    calls[0]?.label,
  );
  const hasThoughts = steps.length > calls.length;
  const open = expanded ?? hasThoughts;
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
    <TraceCollapsible open={open} onOpenChange={setExpanded}>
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
            const { id, toolName, output, commands } = step;
            if (
              toolName !== "run_skill" ||
              (!output?.trim() && !commands?.length)
            )
              return <ToolStepLine key={id} step={step} />;
            return (
              <div key={id} className="ai-chat-tool-step">
                <ToolStepLine step={step} />
                <RunSkillTerminal step={step} />
              </div>
            );
          })}
          {open && error && <ReplyError error={error} />}
        </Trace>
      </TraceCollapsibleContent>
      {!open && error && <ReplyError error={error} />}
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
  error,
}: {
  text: string;
  additions?: ReplyFrame["additions"];
  streaming: boolean;
  calls?: ReplyToolCall[];
  thoughts?: ReplyThought[];
  renderThought?: RenderThought;
  error?: string;
}) {
  const groups = useMemo(
    () => groupToolCalls(calls, thoughts),
    [calls, thoughts],
  );
  const parts: ReactNode[] = [];
  let start = 0;
  function markdown(end: number) {
    if (end <= start) return;
    parts.push(
      <ChatMarkdown
        key={start}
        prose
        text={text.slice(start, end)}
        streaming={streaming && end === text.length}
        additions={blockAdditions(additions, start, end)}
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
        error={replyOffset === text.length ? error : undefined}
      />,
    );
  }
  markdown(text.length);
  if (error && !groups.has(text.length))
    parts.push(<ReplyError key="error" error={error} />);
  return parts;
}
