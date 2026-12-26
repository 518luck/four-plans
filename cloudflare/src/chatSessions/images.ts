import { Buffer } from "node:buffer";
import type { Context } from "@deepseek-ai/cordis";
import {
  longEdgeDimensions,
  type ImageMediaType,
} from "@deepseek-ai/dsh-attachment";
import { prepareImageFile } from "@deepseek-ai/dsh-attachment-local";
import { requestImageHandleText } from "@deepseek-ai/dsh-llm";
import type { TransformContext } from "../agent/context";
import {
  AgentError,
  type ImageContent,
  type TurnMessage,
} from "../agent/messages";
import { imageLimits } from "./uploads";

// Pi's profile limits are provider-wide and applied before inline tool images.
// Project only the current model's request, never the stored turn or preview.
export function imageProjection(
  model: { provider: string; id: string },
  {
    maxImages,
    maxImageDimension,
  }: { maxImages?: number; maxImageDimension?: number },
  ctx?: Context,
): TransformContext | undefined {
  if (!maxImages && !maxImageDimension) return;
  const projected = new WeakMap<TurnMessage, TurnMessage>();
  return async (messages, signal) => {
    let count = 0;
    const result: TurnMessage[] = [];
    for (const message of messages) {
      const refs = message.content.filter((block) => block.type === "image");
      const inline = message.images ?? [];
      count += refs.length + inline.length;
      if (maxImages && count > maxImages)
        throw new AgentError(
          "image_limit",
          `当前模型每次请求最多支持 ${maxImages} 张图片（含工具返回），请分次查看或更换模型`,
        );
      if (!maxImageDimension || (!refs.length && !inline.length)) {
        result.push(message);
        continue;
      }
      const cached = projected.get(message);
      if (cached) {
        result.push(cached);
        continue;
      }
      const images: ImageContent[] = [];
      const content = message.content.filter((block) => block.type !== "image");
      for (const { attachment } of refs) {
        if (!ctx) throw new Error("缺少会话附件服务");
        const target = ctx.llm.imageRequestTarget(
          model.provider,
          model.id,
          attachment,
        );
        const version = await ctx.attachments.readImageRequest(
          attachment,
          {
            ...target,
            ...longEdgeDimensions(
              target.width,
              target.height,
              maxImageDimension,
            ),
          },
          signal,
        );
        content.push({
          type: "text",
          text: requestImageHandleText(attachment, version),
        });
        images.push({
          type: "image",
          mimeType: version.mediaType,
          data: Buffer.from(version.data).toString("base64"),
        });
      }
      for (const image of inline) {
        signal?.throwIfAborted();
        const { ref, data } = await prepareImageFile(
          {
            data: Buffer.from(image.data, "base64"),
            mediaType: image.mimeType as ImageMediaType,
          },
          imageLimits,
          {
            maxPixels: imageLimits.maxImagePixels,
            maxDimension: maxImageDimension,
            maxBytes: imageLimits.maxImageBytes,
          },
        );
        images.push({
          type: "image",
          mimeType: ref.mediaType,
          data: Buffer.from(data).toString("base64"),
        });
      }
      const next = { ...message, content, images };
      projected.set(message, next);
      result.push(next);
    }
    return result;
  };
}
