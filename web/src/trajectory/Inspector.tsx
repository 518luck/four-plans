import { errorFields, logger } from "../../../shared/logger.ts";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Copy, X } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import ChatMarkdown from "../ChatMarkdown";
import { readPreference, savePreference } from "../localPreferences";
import { JsonTree, type JsonTreeLabels, type JsonTreeProps } from "./JsonTree";
import {
  extensionName,
  kinds,
  type TrajectoryCellProps as Cell,
} from "./layout";
import { codeProgram } from "./code-program";
import { Kind } from "./Kind";
import css from "./TrajectoryTable.module.css";

const wrapPreference = "four-plans.trajectory.jsonStringWrapping";
const jsonTreeLabels: JsonTreeLabels = {
  copyValue: "复制值",
  copyJson: "复制 JSON",
  copyPath: "复制路径",
  copyPrettyJson: "复制格式化 JSON",
  copyCompactJson: "复制压缩 JSON",
  copied: "已复制",
  copyFailed: "复制失败",
  collapseNode: "收起",
  expandNode: "展开",
  copyButtonTitle: (action) => `复制：${action}`,
};
const jsonStringWrapping: NonNullable<JsonTreeProps["stringWrapping"]> = {
  label: "自动换行",
  getDefault: () => readPreference(wrapPreference) === "true",
  setDefault: (wrapped) => {
    savePreference(wrapPreference, String(wrapped));
  },
};

function Payload({
  text,
  title,
  plain = false,
  lines = false,
}: {
  text: string;
  title?: string;
  plain?: boolean;
  lines?: boolean;
}) {
  const [status, setStatus] = useState("");
  const [expansion, setExpansion] = useState<{
    text: string;
    version: number;
    expanded: boolean;
  }>();
  let json: object | undefined;
  if (!plain && /^[\s]*[\[{]/.test(text)) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed !== null && typeof parsed === "object")
        json = parsed as object;
    } catch {
      /* Truncated and non-JSON results stay readable. */
    }
  }
  const tree = json !== undefined && !lines;
  const activeExpansion = useMemo(
    () =>
      expansion?.text === text
        ? { version: expansion.version, expanded: expansion.expanded }
        : undefined,
    [expansion, text],
  );
  const expand = (expanded: boolean) =>
    setExpansion((current) => ({
      text,
      version: (current?.version ?? 0) + 1,
      expanded,
    }));
  const actions = (
    <div className={css.actions}>
      {tree && (
        <>
          <Button size="xs" variant="ghost" onClick={() => expand(true)}>
            全部展开
          </Button>
          <Button size="xs" variant="ghost" onClick={() => expand(false)}>
            全部收缩
          </Button>
        </>
      )}
      <Button
        size="xs"
        variant="ghost"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setStatus("已复制");
          } catch (error) {
            logger.warn({
              event: "clipboard.copy_failed",
              ...errorFields(error, [text]),
            });
            setStatus("复制失败");
          }
        }}
      >
        <Copy />
        {status || "复制"}
      </Button>
    </div>
  );
  return (
    <>
      {title !== undefined && (
        <div className={css.payloadTitle}>
          <h4>{title}</h4>
          {actions}
        </div>
      )}
      <div className={css.payload}>
        {title === undefined && actions}
        {lines ? (
          <div className={css.raw}>
            {text.split(/\r?\n/).map((line, i) => (
              <span key={i} className={css.codeLine}>
                {line}
              </span>
            ))}
          </div>
        ) : json !== undefined && !lines ? (
          <JsonTree
            data={json}
            label="JSON 内容"
            labels={jsonTreeLabels}
            collapsedStringLines={12}
            stringWrapping={jsonStringWrapping}
            expansion={activeExpansion}
          />
        ) : (
          <div className={css.raw}>{text}</div>
        )}
      </div>
    </>
  );
}
function Fields({ items }: { items: Record<string, ReactNode> }) {
  return (
    <dl className={css.overview}>
      {Object.entries(items)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}
function Timing({ cell }: { cell: Cell }) {
  const [unix, setUnix] = useState(false);
  const { startedAt, firstTokenAt, endedAt, usage, timeSeconds } = cell;
  const generation =
    endedAt !== undefined && firstTokenAt !== undefined
      ? endedAt - firstTokenAt
      : undefined;
  const ms = (v: number) => Math.round(v).toLocaleString() + " 毫秒";
  return (
    <Fields
      items={{
        开始时间:
          startedAt === undefined ? (
            "未记录"
          ) : (
            <button
              className={css.link}
              title={unix ? "显示本地时间" : "显示 Unix 时间戳"}
              onClick={() => setUnix(!unix)}
            >
              {unix
                ? startedAt
                : new Date(startedAt).toLocaleString("zh-CN", {
                    year: "numeric",
                    month: "2-digit",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                    fractionalSecondDigits: 3,
                  })}
            </button>
          ),
        总时长:
          timeSeconds === null
            ? cell.state === "running"
              ? "等待中"
              : "未记录"
            : ms(timeSeconds * 1000),
        ...(cell.kind === "message"
          ? {
              "首 token 延迟":
                startedAt !== undefined && firstTokenAt !== undefined
                  ? ms(firstTokenAt - startedAt)
                  : "首 token 时间不可用",
              生成: generation !== undefined ? ms(generation) : "—",
              吞吐量:
                usage && generation && generation > 0
                  ? ((usage.output * 1000) / generation).toFixed(1) + " tok/s"
                  : "—",
            }
          : {}),
      }}
    />
  );
}
function Usage({ value }: { value: Cell["usage"] }) {
  if (!value) return <p className={css.hint}>未报告用量</p>;
  const { input, output, cacheRead, cacheWrite, reasoning } = value;
  return (
    <Fields
      items={{
        合计: value.totalTokens + " tok",
        输入: input + cacheRead + cacheWrite + " tok",
        缓存读取: cacheRead,
        缓存写入: cacheWrite,
        其他: input,
        输出: output + " tok",
        推理: reasoning,
        内容: reasoning !== undefined ? output - reasoning : undefined,
      }}
    />
  );
}

interface Props {
  cell: Cell;
  cells: Cell[];
  request: boolean;
  live?: string;
  choose: (cell: Cell, request?: boolean, jump?: boolean) => void;
  close: () => void;
  width?: number;
  setWidth: (width?: number) => void;
}

function tabsFor(cell: Cell, request: boolean) {
  if (extensionName(cell.kind))
    return ["概述", "提示词", "输入", "输出", "参数", "用量", "计时"];
  if (request) return ["概述", "选项", "用量", "计时"];
  if (cell.kind === "system")
    return [
      ...(cell.text.includes("更新") ? ["更新"] : []),
      "系统提示词",
      "工具",
    ];
  if (cell.toolName)
    return [
      "概述",
      ...(cell.args !== undefined ? [codeProgram(cell) ? "代码" : "参数"] : []),
      ...(cell.text || cell.error || cell.state !== "running" ? ["结果"] : []),
      "Schema",
      "计时",
    ];
  return ["概述", "预览", "原始内容", ...(cell.source ? ["来源"] : [])];
}
export function Inspector({
  cell,
  cells,
  request,
  choose,
  close,
  width,
  setWidth,
  live,
}: Props) {
  const recent = useRef<string[]>([]);
  const [selected, setSelected] = useState("");
  const [last, setLast] = useState("");
  const drag = useRef<{ x: number; width: number }>(null);
  const tabs = tabsFor(cell, request);
  const key = cell.id + (request ? "-request" : "");
  const tab = tabs.includes(selected) ? selected : tabs[0];
  if (key !== last) {
    setLast(key);
    setSelected(
      request
        ? "概述"
        : (recent.current.find((name) => tabs.includes(name)) ?? tabs[0]),
    );
  }
  function activate(name: string) {
    recent.current = [name, ...recent.current.filter((v) => v !== name)];
    setSelected(name);
  }
  function resize(el: HTMLElement, n: number) {
    const available = el.parentElement!.parentElement!.clientWidth;
    setWidth(Math.max(320, Math.min(720, available - 280, n)));
  }
  const { state, text, thinking, usage } = cell;
  const status = {
    complete: "已完成",
    running: "等待中",
    failed: "失败",
    interrupted: "已中断",
  }[state];
  const group = cells.filter(
    (row) => row.run === cell.run && row.step === cell.step,
  );
  const parent = group.find((row) => row.kind === "message");
  const calls = group.filter(
    (row) =>
      row.toolName &&
      (cell.toolName ? row.parentCallId === cell.callId : !row.parentCallId),
  );
  const parentTool = cell.parentCallId
    ? group.find((row) => row.callId === cell.parentCallId)
    : undefined;
  const values = cells
    .slice(0, cell.index + 1)
    .filter((c) => c.usage)
    .map((c) => c.usage!);
  const total = values.reduce<Cell["usage"]>(
    (a, v) => ({
      input: (a?.input ?? 0) + v.input,
      output: (a?.output ?? 0) + v.output,
      cacheRead: (a?.cacheRead ?? 0) + v.cacheRead,
      cacheWrite: (a?.cacheWrite ?? 0) + v.cacheWrite,
      totalTokens: (a?.totalTokens ?? 0) + v.totalTokens,
    }),
    undefined,
  );
  const link = (item: Cell, label: string, asRequest = false) => (
    <button
      className={css.link}
      key={item.id}
      onClick={() => choose(item, asRequest, true)}
    >
      {label} ↗
    </button>
  );
  const basic = (
    <Fields
      items={{
        状态: (
          <span className={cell.isError ? css.error : undefined}>{status}</span>
        ),
        调用: extensionName(cell.kind),
        触发条件:
          cell.kind === "generate_title"
            ? "普通聊天首轮回答完成"
            : cell.kind === "compacted"
              ? (cell.compaction?.trigger ?? "历史消息达到压缩阈值")
              : undefined,
        本批输入: cell.compaction && cell.compaction.batch + " 条消息或片段",
        计划保留:
          cell.compaction && "最近 " + cell.compaction.retained + " 条原文",
        执行方式: extensionName(cell.kind) ? "系统自动执行" : undefined,
        提供方: cell.provider,
        模型: cell.model,
        错误: cell.error,
        错误名: cell.errorName,
        错误码: cell.errorCode,
        ...(request && !cell.requestOnly
          ? { 结果: link(cell, kinds[cell.kind]) }
          : {}),
        ...(!request && cell.toolName
          ? {
              助手消息: parent && link(parent, "第 " + cell.step + " 步"),
              父工具: parentTool && link(parentTool, parentTool.toolName!),
              子调用: calls.length
                ? calls.map((item) => link(item, item.toolName!))
                : undefined,
              工具调用: cell.toolName,
              "调用 ID": cell.callId,
            }
          : {}),
        ...(!request && cell.request
          ? { 请求: link(cell, "请求 #" + cell.request, true) }
          : {}),
        ...(!request && cell.kind === "message" && calls.length
          ? { 工具调用: calls.map((item) => link(item, item.toolName!)) }
          : {}),
      }}
    />
  );
  const output = (
    <>
      {thinking && (
        <details className={css.thinking}>
          <summary>思考</summary>
          <ChatMarkdown text={thinking} />
        </details>
      )}
      {text ? (
        <div className={css.markdown}>
          <ChatMarkdown text={text} />
        </div>
      ) : (
        <p className={css.hint}>
          {state === "running"
            ? "等待中"
            : calls.length
              ? "（仅工具调用）"
              : "无内容"}
        </p>
      )}
    </>
  );
  const options = cell.options ? (
    <Payload text={JSON.stringify(cell.options, null, 2)} />
  ) : (
    <p className={css.hint}>未记录选项</p>
  );
  const counts = (
    <>
      <h4>本次请求</h4>
      <Usage value={usage} />
      <h4>会话累计（已加载请求）</h4>
      <Usage value={total} />
    </>
  );
  const timing = <Timing cell={cell} />;
  function content() {
    switch (tab) {
      case "提示词":
        return <Payload text={cell.instruction ?? "未记录提示词"} plain />;
      case "输入":
        return <Payload text={cell.prompt ?? "未记录输入"} />;
      case "选项":
        return options;
      case "用量":
        return counts;
      case "计时":
        return timing;
      case "代码": {
        const program = codeProgram(cell);
        return (
          program && (
            <>
              <h4>{program.language ?? "纯文本"}</h4>
              <Payload text={program.source} plain lines />
              <h4>原始 JSON</h4>
              <Payload text={program.rawInput} plain />
            </>
          )
        );
      }
      case "参数":
        if (extensionName(cell.kind)) return options;
        return (
          <>
            <p className={css.hint}>按调用时的参数序列化显示</p>
            <Payload text={cell.args ?? "未捕获参数"} />
          </>
        );
      case "Schema":
        return <Payload text={cell.schema ?? "Schema 不可用"} />;
      case "结果":
        return (
          <>
            <h4>原始结果</h4>
            {live !== undefined ? (
              <Payload text={live} />
            ) : (
              <p className={css.hint}>原始结果仅在实时工具调用中可用</p>
            )}
            <h4>渲染结果</h4>
            <Payload
              text={
                text ||
                cell.error ||
                (state === "running" ? "执行中…" : "无输出")
              }
              plain={cell.isError}
            />
          </>
        );
      case "预览":
        return output;
      case "输出":
        return (
          <Payload
            text={
              text || cell.error || (state === "running" ? "执行中…" : "无输出")
            }
            plain
          />
        );
      case "原始内容":
        return (
          <>
            {thinking && (
              <>
                <h4>思考</h4>
                <Payload text={thinking} plain />
              </>
            )}
            <Payload text={text} plain />
            {calls.map((c) => (
              <div key={c.id}>
                {link(c, c.toolName!)}
                <Payload text={c.args ?? ""} plain />
              </div>
            ))}
          </>
        );
      case "来源":
        return <Fields items={{ 来源: cell.source }} />;
      case "系统提示词":
        return (
          <>
            <p className={css.hint}>仅显示本次启用的角色指令</p>
            <Payload text={cell.prompt || "无角色指令"} plain />
          </>
        );
      case "更新":
        return <p className={css.hint}>{cell.changes ?? cell.text}</p>;
      case "工具":
        return (
          <Payload text={cell.tools?.join("\n") || "本次请求没有工具"} plain />
        );
      default:
        return (
          <>
            {basic}
            {extensionName(cell.kind) ? (
              !cell.error && (
                <Payload
                  text={text || (state === "running" ? "执行中…" : "无输出")}
                  plain
                />
              )
            ) : request ? (
              <>
                <h4>选项</h4>
                {options}
                {counts}
              </>
            ) : cell.toolName ? (
              <>
                <Payload title="参数" text={cell.args ?? ""} />
                <Payload
                  title="结果"
                  text={
                    text ||
                    cell.error ||
                    (state === "running" ? "执行中…" : "无输出")
                  }
                  plain={cell.isError}
                />
              </>
            ) : (
              output
            )}
            <h4>计时</h4>
            {timing}
            {!request && usage && <Usage value={usage} />}
          </>
        );
    }
  }
  return (
    <aside
      className={css.details}
      aria-label="事件详情"
      style={{ width }}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      <div
        className={css.detailsResizeHandle}
        tabIndex={0}
        role="separator"
        aria-label="调整事件详情宽度"
        aria-orientation="vertical"
        title="拖动调整大小，双击恢复默认值"
        onDoubleClick={() => setWidth()}
        onPointerDown={(e) => {
          drag.current = {
            x: e.clientX,
            width: e.currentTarget.parentElement!.offsetWidth,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          e.preventDefault();
        }}
        onPointerMove={(e) => {
          if (drag.current)
            resize(
              e.currentTarget,
              drag.current.width + drag.current.x - e.clientX,
            );
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            resize(
              e.currentTarget,
              e.currentTarget.parentElement!.offsetWidth +
                (e.key === "ArrowLeft" ? 16 : -16),
            );
          }
        }}
      />
      <div className={css.detailsHeader}>
        <div className={css.detailsTitle}>
          {request ? (
            <>
              <span className={css.requestDetailsDot} />
              <span className={css.requestDetailsName}>
                请求 #{cell.request}
              </span>
            </>
          ) : (
            <>
              <Kind cell={cell} />
              {extensionName(cell.kind) && (
                <span>
                  {cell.kind === "generate_title"
                    ? "自动生成标题"
                    : "上下文自动压缩"}
                </span>
              )}
            </>
          )}
          <span className={css.detailsLocation}>
            第 {cell.turn} 轮{cell.step > 0 ? " · 第 " + cell.step + " 步" : ""}
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          className={css.close}
          aria-label="关闭详情"
          onClick={close}
        >
          <X />
        </Button>
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) => activate(String(v))}
        className="min-h-0 flex-1 gap-0"
      >
        <TabsList variant="line" className={css.detailTabs}>
          {tabs.map((name) => (
            <TabsTrigger value={name} key={name} className={css.detailTab}>
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab} key={key + tab} className={css.detailBody}>
          {content()}
        </TabsContent>
      </Tabs>
    </aside>
  );
}
