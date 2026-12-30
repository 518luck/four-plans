import { Originals } from "./originals";
import { Buffer } from "node:buffer";
import type { Context } from "@deepseek-ai/cordis";
import LocalAttachmentStore, {
  DEFAULT_MAX_IMAGE_DIMENSION,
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

export const imageLimits = {
  maxImagesPerMessage: maxPages,
  maxImageBytes: (maxImageLength * 3) / 4,
  maxMessageImageBytes: (maxMediaLength * 3) / 4,
  maxImagePixels: 2048 * 2048,
  maxImageDimension: DEFAULT_MAX_IMAGE_DIMENSION,
  mediaTypes: ["image/png", "image/jpeg", "image/webp", "image/gif"],
} as const;

export async function installUploads(
  ctx: Context,
  storage: DurableObjectStorage,
  bucket: R2Bucket,
) {
  const originals = new Originals(storage.sql);
  const io = new AttachmentObjects(storage, bucket);
  new LocalAttachmentStore(ctx, {
    io,
    ...imageLimits,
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
    // Pin each complete object until the agent has flushed its user event.
    // A failed manifest or abandoned upload owns no permanent path.
    const pending = "pending:" + requestId;
    owner.ctx.effect(
      () => () => storage.transactionSync(() => io.remove(pending)),
    );
    function stage(
      value: { receiptId: FileUploadReceiptId },
      attachmentId: string,
    ) {
      storage.sql.exec(
        "INSERT OR IGNORE INTO dsh_attachment_refs VALUES(?,?)",
        pending,
        attachmentId,
      );
      receipts.push(value.receiptId);
    }
    const common = { sessionId: session.id, signal };
    for (const file of files) {
      if (file.originalStream) {
        const original = await service.uploadStream({
          ...common,
          name: file.name,
          data: file.originalStream,
        });
        file.original = original.file;
        stage(original, original.file.attachmentId);
        delete file.originalStream;
      }
      const kind = fileKind(file.name);
      if (file.text) {
        // Keep the searchable text separate from the original bytes.
        const name = kind === "text" ? file.name : file.name + ".txt";
        const bytes = new TextEncoder().encode(file.text);
        const text = await service.uploadStream({
          ...common,
          name,
          data: one(bytes),
        });
        stage(text, text.file.attachmentId);
      }
      let page = 0;
      for (const image of file.images ?? []) {
        const name = kind === "pdf" ? file.name + "-" + ++page : file.name;
        const bytes = Buffer.from(image.data, "base64");
        if (bytes.toString("base64") !== image.data)
          throw new Error("图片编码无效");
        const uploaded = await service.uploadImageStream({
          ...common,
          name,
          mediaType: image.mimeType,
          data: one(bytes),
        });
        stage(uploaded, uploaded.image.attachmentId);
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
    return {
      content,
      binding: service.bindPrompt(owner, receipts, requestId),
    };
  }
  function commitOriginals(session: string, files: PendingFile[]) {
    storage.transactionSync(() => {
      for (const file of files)
        if (file.original) originals.link(session, file.path, file.original);
    });
  }
  return { io, prepare, originals, commitOriginals };
}

async function* one(bytes: Uint8Array) {
  yield bytes;
}
