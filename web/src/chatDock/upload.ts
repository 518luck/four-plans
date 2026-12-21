import type { Context } from "@deepseek-ai/cordis";
import type { ChatInput } from "../chatRuns";
import type { ChatRun } from "../../../shared/chatRuns";
import { ApiError } from "../api";
import { originals } from "../chatFileImport";

// FileUploadService declares the session-addressed shortcuts. Its official
// FileUploadRuntime also publishes the raw background carrier, needed here
// because the first message has no Session ID until ChatRuns accepts it.
export type UploadHost = { current: Promise<Context> | null };
type Carrier = {
  post(request: {
    path: string;
    body: Blob;
    headers: Record<string, string>;
    signal: AbortSignal;
  }): Promise<{ body: string; status: number }>;
};

export function originalUpload(input: ChatInput, host: UploadHost) {
  const files = input.attachments?.map((file) => originals.get(file));
  if (!files?.some(Boolean)) return;
  const manifest = new Blob([JSON.stringify(input)]);
  const body = new Blob(
    [manifest, ...files.filter((file): file is File => !!file)],
    { type: "application/vnd.four-plans.chat" },
  );
  const sizes = [manifest.size, ...files.map((file) => file?.size ?? 0)].join(
    ",",
  );
  return async (signal: AbortSignal): Promise<ChatRun> => {
    const ctx = await host.current;
    if (!ctx) throw new Error("文件上传服务尚未就绪");
    signal.throwIfAborted();
    const carrier = ctx.fileUpload as typeof ctx.fileUpload & Carrier;
    const response = await carrier.post({
      path: "/api/chat/runs",
      body,
      headers: { "Content-Type": body.type, "X-Chat-Sizes": sizes },
      signal,
    });
    const result = JSON.parse(response.body);
    if (response.status !== 200)
      throw new ApiError(
        result.error ?? "上传失败",
        response.status,
        result.code,
      );
    return result;
  };
}
