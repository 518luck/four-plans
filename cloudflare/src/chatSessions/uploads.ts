import { Originals } from "./originals";
import { Buffer } from "node:buffer";
import type { Context } from "@deepseek-ai/cordis";
import LocalAttachmentStore, {
  useImageCodec,
} from "@deepseek-ai/dsh-attachment-local";
import {
  ConnectionAuthentication,
  HostConnectionService,
} from "@deepseek-ai/dsh-client-connection";
import FileUploads, {
  type FileUploadReceiptId,
} from "@deepseek-ai/dsh-client-file-upload";
import CommandRuntime from "@deepseek-ai/dsh-commands";
import type { Session } from "@deepseek-ai/dsh-session";
import type { PendingFile } from "../chatAttachments";
import {
  fileKind,
  maxPages,
  maxImageLength,
  maxMediaLength,
} from "../../../shared/chatAttachments.mjs";
import { AttachmentObjects } from "./objects";
import { imageCodec } from "./raster";

useImageCodec(imageCodec);

export async function installUploads(
  ctx: Context,
  storage: DurableObjectStorage,
) {
  const originals = new Originals(storage.sql);
  const io = new AttachmentObjects(storage);
  new LocalAttachmentStore(ctx, {
    io,
    maxImagesPerMessage: maxPages,
    maxImageBytes: (maxImageLength * 3) / 4,
    maxMessageImageBytes: (maxMediaLength * 3) / 4,
    maxImagePixels: 2048 * 2048,
    imageCompressionConcurrency: 1,
  });
  await ctx.plugin(CommandRuntime);
  new ConnectionAuthentication(ctx);
  new HostConnectionService(ctx, []);

  await ctx.plugin(FileUploads);

  async function prepare(
    session: Session,
    files: PendingFile[],
    requestId: string,
    signal: AbortSignal,
  ) {
    const service = ctx.fileUploads;
    const owner = ctx.agents.get(session.id);
    if (owner?.session !== session) throw new Error("会话已关闭");
    const receipts: FileUploadReceiptId[] = [];
    const common = { sessionId: session.id, signal };
    for (const file of files) {
      if (file.originalStream) {
        const original = await service.uploadStream({
          ...common,
          name: file.name,
          data: file.originalStream,
        });
        storage.transactionSync(() =>
          originals.link(session.id, file.path, original.file),
        );
        receipts.push(original.receiptId);
        delete file.originalStream;
      }
      const kind = fileKind(file.name);
      if (file.text) {
        // Keep the searchable text separate from the original bytes.
        const name = kind === "text" ? file.name : file.name + ".txt";
        const bytes = new TextEncoder().encode(file.text);
        receipts.push(
          (await service.uploadStream({ ...common, name, data: one(bytes) }))
            .receiptId,
        );
      }
      let page = 0;
      for (const image of file.images ?? []) {
        const name = kind === "pdf" ? file.name + "-" + ++page : file.name;
        const bytes = Buffer.from(image.data, "base64");
        if (bytes.toString("base64") !== image.data)
          throw new Error("图片编码无效");
        receipts.push(
          (
            await service.uploadImageStream({
              ...common,
              name,
              mediaType: image.mimeType,
              data: one(bytes),
            })
          ).receiptId,
        );
      }
    }
    const content = await ctx.attachments.admitPromptContent(
      receipts.map((id) => {
        const staged = service.resolve(owner, id);
        if (!staged) throw new Error("附件回执已失效");
        return staged;
      }),
    );
    signal.throwIfAborted();
    return { content, binding: service.bindPrompt(owner, receipts, requestId) };
  }
  return { io, prepare, originals };
}

async function* one(bytes: Uint8Array) {
  yield bytes;
}
