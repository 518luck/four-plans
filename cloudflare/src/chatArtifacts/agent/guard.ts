import type { AgentTool, ToolResult } from "../../agent/messages";
import { errorFields, logger } from "../../../../shared/logger";
import {
  CHAT_HOST_ARTIFACT_DEFAULT_TITLES,
  CHAT_HOST_ARTIFACT_ID as CHAT_ARTIFACT_ID,
  CHAT_HOST_ARTIFACT_TITLE_MAX,
  isChatHostArtifactType,
  type ChatHostArtifactType,
} from "../../../../shared/chatHostArtifacts";

/**
 * Agent-side scope for the Open Artifacts Host's native `Artifact` tool.
 *
 * The upstream remote MCP endpoint authenticates a user, not a four-plans chat
 * session: its `Artifact` tool can open every artifact that user may open, and
 * `publish`, `delete`, `share` and `call` share one tool name. `connectMcpTools`
 * therefore exposes more than the current chat session owns. Wrap the tool
 * returned by the existing MCP client with this guard, so a chat turn may only
 * read, create or partially rewrite an artifact linked to its session, and
 * every write names the exact target files with their expected sha256.
 */

const SHA256 = /^[0-9a-f]{64}$/i;
const TYPE_URL = /^open-artifacts:\/\/type\/([^/?#]+)$/;
const CREATE_KEYS = ["action", "type_url", "title", "open"];
const TYPE_READ_KEYS = ["action", "type_url", "path"];
const CALL_KEYS = ["action", "url", "name", "args"];
const WORKBOOK_CALLS = new Set(["read", "update", "batch", "refresh"]);
const CHECK_CALLS = new Set(["check"]);
const CREATE_HINT =
  '新建设计、幻灯片或电子表格请直接调用 Artifact {action:"publish", type_url:"open-artifacts://type/design|slides|sheets", title:"名称"}；不要调用 quickstart、list 或 open。';

/** The artifact fields the portal writes when the agent creates an artifact. */
export interface HostArtifactBinding {
  artifactId: string;
  type: ChatHostArtifactType;
  title: string;
}

export interface ArtifactSessionScope {
  /** The current ordinary chat session; undefined for tasks without one. */
  sessionId?: string;
  /** Whether the artifact is linked to that session in `ai_chat_host_artifacts`. */
  isBound(artifactId: string): boolean | Promise<boolean>;
  /** Associates an artifact the Host created for this turn with the session. */
  bind?(artifact: HostArtifactBinding): void | Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses the artifact references the Host accepts into its id. */
export function artifactIdOfUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (CHAT_ARTIFACT_ID.test(text)) return text;
  const link = /^open-artifacts?:\/\/artifact\/([^/?#]+)/.exec(text);
  if (link) return CHAT_ARTIFACT_ID.test(link[1]) ? link[1] : null;
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const match = /^\/a\/([^/?#]+)/.exec(url.pathname);
    return match && CHAT_ARTIFACT_ID.test(match[1]) ? match[1] : null;
  } catch {
    return null;
  }
}

/** Parses the type references an agent may create or read instructions for. */
export function artifactTypeOfTypeUrl(
  value: unknown,
): ChatHostArtifactType | null {
  if (typeof value !== "string") return null;
  const match = TYPE_URL.exec(value.trim());
  return match && isChatHostArtifactType(match[1]) ? match[1] : null;
}

function hostArtifactTitle(value: unknown, type: ChatHostArtifactType): string {
  const title = typeof value === "string" ? value.trim() : "";
  return (title || CHAT_HOST_ARTIFACT_DEFAULT_TITLES[type]).slice(
    0,
    CHAT_HOST_ARTIFACT_TITLE_MAX,
  );
}

function refused(message: string): ToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

function resultText(result: ToolResult): string {
  return result.content
    .filter(
      (item): item is { type: "text"; text: string } => item.type === "text",
    )
    .map((item) => item.text)
    .join("\n");
}

/** Reads the new artifact id out of the upstream create result. */
export function createdHostArtifact(
  result: ToolResult,
  type: ChatHostArtifactType,
  requestedTitle: unknown,
): HostArtifactBinding | null {
  if (result.isError) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(resultText(result));
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const view = typeof parsed.view_url === "string" ? parsed.view_url : "";
  const fromView = /\/a\/(art_[a-z0-9]{10,40})(?:[/?#]|$)/.exec(view)?.[1];
  const artifactId = artifactIdOfUrl(parsed.url) ?? fromView ?? null;
  if (!artifactId) return null;
  return {
    artifactId,
    type,
    title: hostArtifactTitle(
      typeof parsed.title === "string" ? parsed.title : requestedTitle,
      type,
    ),
  };
}

/**
 * The reasons a call is refused before it reaches the Host, or null when the
 * call is a read/history/create/partial publish or an allowed workbook call on
 * an artifact owned by the session.
 */
export async function artifactCallProblem(
  args: unknown,
  scope: ArtifactSessionScope,
): Promise<string | null> {
  if (!scope.sessionId)
    return "当前聊天没有会话归属，不能使用作品工具。请在普通聊天会话里操作这个作品。";
  if (!isRecord(args))
    return "作品工具需要对象参数，本次调用未发送到作品服务。";

  const action = args.action ?? "publish";

  // Creating a supported artifact: no existing artifact is touched.
  if (action === "publish" && args.url === undefined) {
    if (!scope.bind)
      return "当前聊天不能新建作品，请从会话右侧的创作目录创建。";
    const type = artifactTypeOfTypeUrl(args.type_url);
    if (!type)
      return `只能新建当前会话支持的设计、幻灯片或电子表格。${CREATE_HINT}`;
    if (Object.keys(args).some((key) => !CREATE_KEYS.includes(key)))
      return "创建作品只接受 type_url、title 和 open，不能附带文件或其他操作。";
    if (args.title !== undefined) {
      if (typeof args.title !== "string") return "作品标题必须是文本。";
      if (args.title.trim().length > CHAT_HOST_ARTIFACT_TITLE_MAX)
        return `作品标题不能超过 ${CHAT_HOST_ARTIFACT_TITLE_MAX} 字。`;
    }
    if (
      args.open !== undefined &&
      !["after_first_write", "now", "never"].includes(String(args.open))
    )
      return 'open 只能是 "after_first_write"、"now" 或 "never"。';
    return null;
  }

  // A type's instructions are not tied to an existing artifact.
  if (action === "read" && args.url === undefined) {
    if (!artifactTypeOfTypeUrl(args.type_url))
      return "只能读取当前会话支持的作品类型说明。";
    if (Object.keys(args).some((key) => !TYPE_READ_KEYS.includes(key)))
      return "读取类型说明只接受 type_url 与 path。";
    const path = args.path;
    if (
      path !== undefined &&
      (typeof path !== "string" ||
        !/^reference\/[^/]+(?:\/[^/]+)*$/.test(path) ||
        path.split("/").includes(".."))
    )
      return "只能读取类型说明中的 reference/ 文件。";
    return null;
  }

  if (
    action !== "read" &&
    action !== "history" &&
    action !== "publish" &&
    action !== "call"
  )
    return `当前聊天只允许 read、history、publish、call，不能执行「${action}」。删除、分享、移动请在作品页面操作。${
      action === "quickstart" || action === "list" || action === "open"
        ? CREATE_HINT
        : ""
    }`;

  const artifactId = artifactIdOfUrl(args.url);
  if (!artifactId)
    return "作品地址无效。只允许访问当前会话已关联的 Open Artifacts 作品。";
  let bound = false;
  try {
    bound = await scope.isBound(artifactId);
  } catch (error) {
    logger.warn({
      event: "chat_artifacts.agent_binding_failed",
      sessionId: scope.sessionId,
      artifactId,
      ...errorFields(error),
    });
  }
  if (!bound)
    return "这个作品没有关联到当前聊天会话，不能读取或修改。请从当前会话的幻灯片、设计或表格入口打开它。";

  if (action === "call") {
    if (
      typeof args.name !== "string" ||
      (!WORKBOOK_CALLS.has(args.name) && !CHECK_CALLS.has(args.name))
    )
      return "当前聊天只允许表格的 read、update、batch、refresh，以及设计或幻灯片的 check；其他 call 动作请让用户在作品页面完成。";
    if (Object.keys(args).some((key) => !CALL_KEYS.includes(key)))
      return "call 只接受 url、name 和 args，不能附带其他操作参数。";
    if (args.args !== undefined && !isRecord(args.args))
      return "call 的 args 必须是对象。";
    return null;
  }

  const allowed =
    action === "publish"
      ? ["files", "if_match", "check"]
      : action === "read"
        ? ["path", "paths", "at", "limit", "cursor"]
        : ["all"];
  if (
    Object.keys(args).some(
      (key) => key !== "action" && key !== "url" && !allowed.includes(key),
    )
  )
    return "仅可操作指定作品的文件，不支持额外操作参数。";
  if (action !== "publish") return null;

  if (!isRecord(args.files) || !Object.keys(args.files).length)
    return "写入必须指定要修改的目标文件（files），不能整件覆盖作品。";
  if (!isRecord(args.if_match))
    return "写入必须携带 if_match，逐项提供读取到的 sha256（新文件用 null），否则可能覆盖用户的手动修改。";

  const targets = Object.keys(args.files);
  const expected = Object.keys(args.if_match);
  if (
    targets.length !== expected.length ||
    targets.some((path) => !Object.hasOwn(args.if_match as object, path))
  )
    return "if_match 必须与本次写入的目标文件一一对应，不能遗漏或包含其他文件。请先读取目标文件，再只写需要修改的文件。";

  for (const path of targets) {
    if (args.files[path] === null)
      return "不能通过写入删除文件。请让用户在作品页面删除。";
    if (
      typeof args.files[path] === "string" &&
      /…\[truncated, \d+ chars total\]/.test(args.files[path])
    )
      return "文件内容含截断标记，不能直接写回。请读取完整文件后再编辑。";
    const sha = (args.if_match as Record<string, unknown>)[path];
    if (sha === "*")
      return '不能用 if_match 的 "*" 覆盖现有文件。请使用读取返回的 sha256，这样用户的手动修改会触发冲突。';
    if (sha !== null && !(typeof sha === "string" && SHA256.test(sha)))
      return "if_match 需要读取返回的 sha256，或 null 表示新建文件。请重新读取目标文件。";
  }
  return null;
}

/** Wraps one upstream `AgentTool` so refused calls never reach the Host. */
export function guardArtifactTool(
  tool: AgentTool,
  scope: ArtifactSessionScope,
): AgentTool {
  return {
    ...tool,
    async execute(id, args, signal, onUpdate) {
      const problem = await artifactCallProblem(args, scope);
      if (problem) return refused(problem);
      const record = isRecord(args) ? args : {};
      const action = record.action ?? "publish";
      const artifactId = artifactIdOfUrl(record.url);
      const forwarded: Record<string, unknown> = artifactId
        ? {
            ...record,
            url: "open-artifacts://artifact/" + artifactId,
          }
        : record;
      const result = await tool.execute(id, forwarded, signal, onUpdate);
      if (action !== "publish" || record.url !== undefined || result.isError)
        return result;
      const type = artifactTypeOfTypeUrl(record.type_url);
      const created = type
        ? createdHostArtifact(result, type, record.title)
        : null;
      if (!type || !created || !scope.bind)
        return refused(
          "作品已创建，但创建结果无法识别，未能关联到当前聊天会话。",
        );
      try {
        await scope.bind(created);
      } catch (error) {
        logger.warn({
          event: "chat_artifacts.agent_bind_failed",
          sessionId: scope.sessionId,
          artifactId: created.artifactId,
          ...errorFields(error),
        });
        return refused(
          "作品已创建，但没能关联到当前聊天会话。请稍后重试或到作品库中打开。",
        );
      }
      return result;
    },
  };
}

/** Whether a tool from `connectMcpTools` is the upstream Open Artifacts tool. */
export function isHostArtifactTool(
  tool: Pick<AgentTool, "name" | "mcpToolName">,
): boolean {
  return tool.mcpToolName !== undefined
    ? tool.mcpToolName === "Artifact"
    : /^mcp__.+__Artifact$/.test(tool.name);
}

/**
 * Guards only the upstream `Artifact` tools; other MCP tools keep their
 * existing configuration. Wire this after `connectMcpTools` in the chat
 * extension source, with `hostArtifactScope(db, sessionId)`.
 */
export function guardArtifactTools(
  tools: AgentTool[],
  scope: ArtifactSessionScope,
): AgentTool[] {
  return tools.map((tool) =>
    isHostArtifactTool(tool) ? guardArtifactTool(tool, scope) : tool,
  );
}

/** Reads the session binding from the `ai_chat_host_artifacts` table. */
export async function isHostArtifactBound(
  db: Pick<D1Database, "prepare">,
  sessionId: string | undefined,
  artifactId: string,
): Promise<boolean> {
  if (!sessionId || !CHAT_ARTIFACT_ID.test(artifactId)) return false;
  const row = await db
    .prepare(
      `SELECT 1 AS bound FROM ai_chat_host_artifacts
       WHERE artifact_id = ? AND session_id = ? AND user_id = 1`,
    )
    .bind(artifactId, sessionId)
    .first<{ bound: number }>();
  return Boolean(row);
}

/** One D1 write that associates a Host artifact with an ordinary chat session. */
export function hostArtifactBindingStatement(
  db: Pick<D1Database, "prepare">,
  sessionId: string,
  artifact: HostArtifactBinding,
  stamp = new Date().toISOString(),
) {
  return db
    .prepare(
      `INSERT OR IGNORE INTO ai_chat_host_artifacts
         (artifact_id, session_id, user_id, type, title, created_at, updated_at)
       VALUES (?, ?, 1, ?, ?, ?, ?)`,
    )
    .bind(
      artifact.artifactId,
      sessionId,
      artifact.type,
      hostArtifactTitle(artifact.title, artifact.type),
      stamp,
      stamp,
    );
}

/** The scope the chat extension passes to `guardArtifactTools`. */
export function hostArtifactScope(
  db: Pick<D1Database, "prepare">,
  sessionId: string | undefined,
  options: { exists?: boolean; pending?: HostArtifactBinding[] } = {},
): ArtifactSessionScope {
  const exists = options.exists ?? true;
  const { pending } = options;
  return {
    sessionId,
    isBound: (artifactId) => {
      if (pending?.some((item) => item.artifactId === artifactId)) return true;
      if (!exists) return false;
      return isHostArtifactBound(db, sessionId, artifactId);
    },
    bind: async (artifact) => {
      if (
        !sessionId ||
        !CHAT_ARTIFACT_ID.test(artifact.artifactId) ||
        !isChatHostArtifactType(artifact.type)
      )
        throw new Error("invalid host artifact binding");
      if (!exists) {
        if (!pending) throw new Error("missing pending host artifacts");
        pending.push(artifact);
        return;
      }
      await hostArtifactBindingStatement(db, sessionId, artifact).run();
      if (!(await isHostArtifactBound(db, sessionId, artifact.artifactId)))
        throw new Error("host artifact binding was not saved");
    },
  };
}
