import { ChevronRight, Layers3 } from "lucide-react";
import type { TraceRecord } from "../../shared/trajectory";
import { loopCategories } from "./agentLoopPositions";
import {
  callCategory,
  callLabel,
  contextMetrics,
  guardStates,
  inputTokens,
  metric,
  traceStates,
  type Replay,
} from "./agentReplay";
import Modal from "./Modal";

type Frame = Replay["frames"][number];

function Field({ label, text }: { label: string; text?: string }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <h4 className="text-xs font-medium text-muted-foreground">{label}</h4>
      <div className="max-h-72 overflow-auto rounded-lg bg-muted p-3 text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere">
        {text || "未记录"}
      </div>
    </div>
  );
}

function RequestContext({
  frame,
  question,
}: {
  frame: Frame;
  question: string;
}) {
  const { system, priorSystem, results } = frame;
  const tools = system?.tools;
  const before = priorSystem?.tools;
  const removed = before?.filter((name) => tools && !tools.includes(name));
  const added = tools?.filter((name) => before && !before.includes(name));
  return (
    <>
      {frame.input && <Field label="本次输入统计" text={frame.sample} />}
      <Field label="本轮提问" text={question} />
      <Field
        label="最近一次记录的角色指令"
        text={system?.prompt === "" ? "空" : system?.prompt}
      />
      <Field
        label="最近一次记录的工具声明"
        text={tools && (tools.join("、") || "空目录")}
      />
      {!!removed?.length && (
        <Field label="移除声明" text={removed.join("、")} />
      )}
      {!!added?.length && <Field label="新增声明" text={added.join("、")} />}
      {frame.records
        .filter((r) => r.kind === "context")
        .map((r) => (
          <Field key={r.id} label="上下文记录" text={r.text} />
        ))}
      {!!results?.length && (
        <>
          <h3 className="font-semibold">上次主请求后的工具记录</h3>
          <p className="text-xs text-muted-foreground">
            下方为当时的展示文本。模型实际收到的内容可能经过裁剪或折叠。
          </p>
          {results.map((t) => (
            <Field
              key={t.id}
              label={callLabel(t) + " · " + traceStates[t.state]}
              text={t.text || t.error}
            />
          ))}
        </>
      )}
    </>
  );
}

function RecordDetail({
  record: r,
  result,
}: {
  record: TraceRecord;
  result: boolean;
}) {
  if (r.kind === "tool" || r.kind === "subtool")
    return (
      <div className="grid gap-3">
        <h3 className="font-semibold">{callLabel(r)}</h3>
        <span className="text-xs text-muted-foreground">
          调用 ID · {r.callId || "未记录"}
        </span>
        {result ? (
          <>
            <Field
              label={"返回内容 · " + traceStates[r.state]}
              text={r.text || r.error}
            />
            <span>
              重复检查 · {r.watchdog ? guardStates[r.watchdog] : "未记录"}
            </span>
          </>
        ) : (
          <>
            <span>
              执行前重复检查 ·{" "}
              {r.watchdog
                ? r.watchdog === "blocked"
                  ? guardStates.blocked
                  : guardStates.passed
                : "未记录"}
            </span>
            <Field label="调用参数" text={r.args} />
            <Field label="当时的工具定义" text={r.schema} />
          </>
        )}
      </div>
    );
  return (
    <>
      <h3 className="font-semibold">
        {r.model || "模型未记录"} · {traceStates[r.state]}
      </h3>
      {r.kind !== "message" && (
        <>
          <Field label="扩展指令" text={r.instruction} />
          <Field label="扩展输入" text={r.prompt} />
        </>
      )}
      <Field label="本次输出" text={r.text} />
      {r.error && <Field label="错误" text={r.error} />}
      <p>
        输入 {metric(inputTokens(r))} · 输出 {metric(r.usage?.output)} Token
      </p>
    </>
  );
}

export function ReplayDetails({
  frame,
  question,
  onClose,
}: {
  frame: Frame;
  question: string;
  onClose: () => void;
}) {
  return (
    <Modal title={frame.title} onClose={onClose}>
      <div className="grid min-w-0 gap-4 p-5 wrap-anywhere">
        <p className="text-xs leading-relaxed text-muted-foreground">
          按已保存的记录展示，长内容可能被截断，敏感字段可能被隐藏。主请求的完整系统提示、历史正文和
          Skill 目录未按步保存。
        </p>
        {frame.results ? (
          <RequestContext frame={frame} question={question} />
        ) : frame.records.length ? (
          frame.records.map((r) => (
            <RecordDetail
              key={r.id}
              record={r}
              result={frame.node === "result"}
            />
          ))
        ) : (
          <>
            <Field label="本轮提问" text={question} />
            <Field label={frame.detail} text={frame.sample} />
          </>
        )}
      </div>
    </Modal>
  );
}

type Target = {
  label: string;
  index: number;
  category: keyof typeof loopCategories;
};
function events(frames: Frame[]) {
  const list: Target[] = [];
  frames.forEach((frame, index) => {
    if (frame.node === "result") {
      for (const tool of frame.records) {
        list.push({
          index,
          category: callCategory(tool),
          label: callLabel(tool) + " · " + traceStates[tool.state],
        });
        if (tool.watchdog)
          list.push({
            index,
            category: "extension",
            label: `重复检查 · ${tool.toolName || "名称未记录"} · ${guardStates[tool.watchdog]}`,
          });
      }
    } else if (
      frame.records.some(
        (r) => r.kind === "generate_title" || r.kind === "compacted",
      )
    ) {
      list.push({ index, category: "extension", label: frame.title });
    }
  });
  return list;
}

export default function AgentReplayReport({
  replay,
  index,
  seek,
}: {
  replay: Replay;
  index: number;
  seek: (index: number) => void;
}) {
  const frames = replay.frames;
  const requests = frames.flatMap((frame, i) =>
    frame.input
      ? [
          {
            i,
            values: contextMetrics(frame.input, frame.previous),
            tokens: inputTokens(frame.input),
          },
        ]
      : [],
  );
  const active = requests.filter((item) => item.i <= index).at(-1);
  const entries = events(frames);
  const maxTokens = requests.reduce(
    (max, r) => Math.max(max, r.tokens ?? 0),
    0,
  );
  const records = replay.run.records;
  const missing = [
    !records.some((r) => r.kind === "compacted") && "上下文压缩",
    !records.some((r) => r.kind === "generate_title") && "自动标题",
    !records.some((r) => r.watchdog) && "重复检查",
  ].filter(Boolean);
  return (
    <section className="loop-report grid min-w-0 gap-5">
      <div>
        <h2 className="mb-2 text-base font-semibold">上下文变化</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          点一行查看这次主请求。色条按本轮最大输入 Token
          数缩放，含缓存。括号内为相对上次的变化。完整系统提示和历史正文未按步保存。
        </p>
        {requests.length ? (
          <div className="loop-requests mt-3">
            <div aria-hidden="true">
              <span>主请求</span>
              {Object.keys(requests[0].values).map((label) => (
                <span key={label}>{label}</span>
              ))}
            </div>
            {requests.map(({ i, values, tokens }, n) => {
              return (
                <button
                  type="button"
                  key={i}
                  onClick={() => seek(i)}
                  aria-current={active?.i === i ? "true" : undefined}
                >
                  <strong>
                    <Layers3 aria-hidden="true" className="size-4" />第 {n + 1}{" "}
                    次
                  </strong>
                  {Object.entries(values).map(([label, value]) => (
                    <span key={label} data-label={label}>
                      {value}
                      {label === "输入 Token" &&
                        tokens != null &&
                        maxTokens > 0 && (
                          <i
                            className="mt-1 block h-1 rounded bg-primary/60"
                            style={{ width: (100 * tokens) / maxTokens + "%" }}
                          />
                        )}
                    </span>
                  ))}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="mt-3">主请求未记录</p>
        )}
      </div>
      <div>
        <h2 className="mb-2 text-base font-semibold">本轮调用与扩展</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          只列本轮记录，未记录不代表未发生。工具声明不代表实际调用。界面上的工具调用摘要未单独记录。
          {missing.length > 0 && <>未记录的扩展包括{missing.join("、")}。</>}
        </p>
        {Object.entries(loopCategories).map(
          ([category, { name, icon: Icon }]) => {
            const items = entries.filter((item) => item.category === category);
            return (
              <div key={category} className="loop-event-row loop-legend">
                <span
                  data-category={category}
                  className="flex items-center gap-1.5"
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {category === "tool" ? "其他工具" : name}
                </span>
                <div className="flex min-w-0 flex-wrap gap-2">
                  {!items.length && (
                    <small className="text-xs text-muted-foreground">
                      未记录
                    </small>
                  )}
                  {items.map((item, n) => (
                    <button
                      type="button"
                      key={n}
                      onClick={() => seek(item.index)}
                      aria-current={item.index === index ? "true" : undefined}
                    >
                      第 {item.index + 1} 步 · {item.label}
                      <ChevronRight
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            );
          },
        )}
      </div>
    </section>
  );
}
