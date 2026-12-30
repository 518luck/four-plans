import type { AgentTool, ToolResult } from "../../agent/messages";
import { errorFields, logger } from "../../../../shared/logger";

/**
 * Agent-side scope for the Open Artifacts Host's native `Artifact` tool.
 *
 * The upstream remote MCP endpoint authenticates a user, not a four-plans chat
 * session: its `Artifact` tool can open every artifact that user may open, and
 * `publish`, `delete`, `share` and `call` share one tool name. `connectMcpTools`
 * therefore exposes more than the current chat session owns. Wrap the tool
 * returned by the existing MCP client with this guard, so a chat turn may only
 * read or partially rewrite an artifact linked to its session, and every write
 * names the exact target files with their expected sha256.
 */

/** Host artifact ids, the same shape as upstream `ARTIFACT_ID`. */
import { CHAT_HOST_ARTIFACT_ID as CHAT_ARTIFACT_ID } from "../../../../shared/chatHostArtifacts";

const SHA256 = /^[0-9a-f]{64}$/i;

export interface ArtifactSessionScope {
  /** The current ordinary chat session; undefined for tasks without one. */
  sessionId?: string;
  /** Whether the artifact is linked to that session in `ai_chat_host_artifacts`. */
  isBound(artifactId: string): boolean | Promise<boolean>;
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

function refused(message: string): ToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

/**
 * The reasons a call is refused before it reaches the Host, or null when the
 * call is a read/history/partial publish on an artifact owned by the session.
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
  if (action !== "read" && action !== "history" && action !== "publish")
    return `当前聊天只允许读取作品、查看历史或带 if_match 的局部写入，不能执行「${action}」。请让用户在作品页面完成分享、删除或移动等操作。`;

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
      return tool.execute(
        id,
        {
          ...args,
          url: "open-artifacts://artifact/" + artifactIdOfUrl(args.url),
        },
        signal,
        onUpdate,
      );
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

/** The scope the chat extension passes to `guardArtifactTools`. */
export function hostArtifactScope(
  db: Pick<D1Database, "prepare">,
  sessionId: string | undefined,
): ArtifactSessionScope {
  return {
    sessionId,
    isBound: (artifactId) => isHostArtifactBound(db, sessionId, artifactId),
  };
}
