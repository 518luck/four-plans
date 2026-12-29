import { sessionCommand } from "./controller";
import { Buffer } from "node:buffer";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { Context } from "@deepseek-ai/cordis";
import {
  freezeMessage,
  MessageId,
  type UserMessage,
} from "@deepseek-ai/dsh-llm";
import { SessionId } from "@deepseek-ai/dsh-session";

import type { ChatAttachment } from "../../../shared/chatAttachments.mjs";
import type { ChatModelBinding } from "../../../shared/contracts";
import { bad, HttpError, text } from "../domain";
import { boundedText } from "../aiChat";
import { prepareChatInput } from "../chatModel";
import type { StoredLlmProvider } from "../llm";
import {
  fileInfo,
  parseAttachments,
  type PendingFile,
} from "../chatAttachments";
import type { createSessionHost } from "./host";
import type { ChatUpload } from "./originals";

type Host = Awaited<ReturnType<typeof createSessionHost>>;
export type InboxItem = UserMessage & {
  queuedFor?: string;
  queuedModel?: ChatModelBinding;
  reasoningEffort?: string;
  queuedFiles?: (ChatAttachment & { original: boolean })[];
};

// DSH persists these fields on the inbox item. A side chat can inherit
// the event that inserted it, but may never run the parent's request.
export function queuedInput(message: InboxItem, session: string) {
  const block = message.content[0];
  if (message.queuedFor !== session || block?.type !== "text") return;
  return {
    requestId: message.id,
    sessionId: session,
    space: "chat",
    content: block.text,
    ...message.queuedModel,
    reasoningEffort: message.reasoningEffort,
    queued: message,
  };
}

// DSH keeps the ordered blocks. Rebuild the file tools' view without
// re-uploading the original or embedding extracted data in the inbox.
export async function queuedFiles(ctx: Context, message: InboxItem) {
  const files: PendingFile[] = [];
  let index = 1;
  for (const { original, ...info } of message.queuedFiles ?? []) {
    const images: NonNullable<PendingFile["images"]> = [];
    const file: PendingFile = { ...info, text: "", images };
    if (original) {
      const block = message.content[index++];
      if (block.type !== "file") throw new Error("缺少排队附件原件");
      file.original = block.attachment;
    }
    if (info.size) {
      const block = message.content[index++];
      if (block.type !== "file") throw new Error("缺少排队附件文字");
      const chunks: Uint8Array[] = [];
      for await (const chunk of ctx.attachments.readFileStream(
        block.attachment,
      ))
        chunks.push(chunk);
      file.text = Buffer.concat(chunks).toString("utf8");
    }
    for (let i = 0; i < info.pages; i++) {
      const block = message.content[index++];
      if (block.type !== "image") throw new Error("缺少排队附件图片");
      const { data, ref } = await ctx.attachments.readImage(block.attachment);
      images.push({
        mimeType: ref.mediaType,
        data: Buffer.from(data).toString("base64"),
      });
    }
    files.push(file);
  }
  return files;
}

export async function readQueue(ctx: Context, session: string) {
  const id = SessionId(session);
  const agent = ctx.agents.get(id);
  if (agent) return agent.inbox.nextTurn;
  if (!(await ctx.sessionPersistence.stat(id))) return [];
  using view = await ctx.sessionQuery.observeSession(id);
  return (view.projections?.values.inbox?.["next-turn"] ??
    []) as unknown as readonly UserMessage[];
}

function queueText(content: unknown, hasFiles: boolean) {
  return hasFiles && !text(content, "").trim()
    ? ""
    : boundedText(content, 4000, "消息");
}

export async function appendQueue(
  host: Host,
  agent: Agent,
  upload: ChatUpload,
  provider: StoredLlmProvider,
  model: string,
) {
  const { body, streams, signal } = upload;
  const { inbox } = agent;
  const id = text(body.requestId);
  if (!/^[a-f0-9]{32}$/.test(id)) bad("聊天请求 ID 格式不正确");
  if (inbox.nextTurn.some((m) => m.id === id)) return;
  const files = parseAttachments(body.attachments);
  const content = queueText(body.content, !!files.length);
  prepareChatInput(provider, model, files, body.reasoningEffort);
  files.forEach((file, index) => {
    file.originalStream = streams?.[index];
  });
  const prepared = files.length
    ? await host.uploads.prepare(agent.session, files, id, signal)
    : undefined;
  using binding = prepared?.binding;
  if (upload.finish) await upload.finish();
  agent.send(
    freezeMessage({
      id: MessageId(id),
      role: "user",
      source: { kind: "user", rpcId: id },
      queuedFor: agent.id,
      queuedModel: { providerId: provider.id, model },
      ...(body.reasoningEffort !== undefined && {
        reasoningEffort: text(body.reasoningEffort),
      }),
      ...(prepared && {
        queuedFiles: files.map((file) => ({
          ...fileInfo(file),
          original: !!file.original,
        })),
      }),
      content: [{ type: "text", text: content }, ...(prepared?.content ?? [])],
    }),
    "next-turn",
    false,
  );
  binding?.commit();
}

export async function editQueue(
  ctx: Context,
  agent: Agent,
  itemId: string,
  body: Record<string, unknown> | null,
) {
  const { inbox } = agent;
  const item = inbox.nextTurn.find((m) => m.id === itemId);
  if (!item || !queuedInput(item, agent.id))
    throw new HttpError(409, "消息已不在队列中", "queue_changed");
  const text = body ? queueText(body.content, item.content.length > 1) : "";
  if (!body || item.content.length === 1) {
    await sessionCommand(ctx, "updateQueue", {
      sessionId: agent.id,
      itemId: item.id,
      action: body
        ? { kind: "edit", content: [{ type: "text", text }] }
        : { kind: "remove" },
    });
    return;
  }
  // Controller.edit replaces the whole content with text. Keep file references.

  inbox.replace(
    item.id,
    freezeMessage({
      ...item,
      content: [{ type: "text", text }, ...item.content.slice(1)],
    }),
  );
}
