import type { Context } from "@deepseek-ai/cordis";
import type { ChatInput } from "../chatRuns";
import type { ChatRun } from "../../../shared/chatRuns";
import { ApiError } from "../api.ts";
import { redactLogText } from "../../../shared/logger.ts";
import { originals } from "../chatFileImport.ts";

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
    onProgress: (progress: { loaded: number }) => void;
  }): Promise<{ body: string; status: number }>;
};

export function originalUpload<T = ChatRun>(
  input: ChatInput,
  host: UploadHost,
  path = "/api/chat/runs",
) {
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
  return async (signal: AbortSignal): Promise<T> => {
    const ctx = await host.current;
    if (!ctx) throw new Error("文件上传服务尚未就绪");
    signal.throwIfAborted();
    const carrier = ctx.fileUpload as typeof ctx.fileUpload & Carrier;
    // Bound stalled transfers without cutting off large files on slow links.
    const idle = new AbortController();
    const deadline = () => setTimeout(() => idle.abort(), 30_000);
    let timer = deadline();
    let sent = 0;
    let response;
    try {
      response = await carrier.post({
        path,
        body,
        headers: { "Content-Type": body.type, "X-Chat-Sizes": sizes },
        signal: AbortSignal.any([signal, idle.signal]),
        onProgress({ loaded }) {
          if (loaded <= sent) return;
          sent = loaded;
          clearTimeout(timer);
          timer = deadline();
        },
      });
    } catch (cause) {
      signal.throwIfAborted();
      if (idle.signal.aborted)
        throw new ApiError("原始附件上传超时，请重试", 0, undefined, {
          cause,
          reason: "upload_timeout",
        });
      throw new ApiError("原始附件传输中断，请重试", 0, undefined, {
        cause,
        reason: "upload_interrupted",
      });
    } finally {
      clearTimeout(timer);
    }
    const { status, body: reply } = response;
    let result, cause;
    try {
      result = JSON.parse(reply);
    } catch (error) {
      cause = error;
    }
    if (!cause && status === 200) return result;
    if (typeof result?.error === "string")
      throw new ApiError(result.error, status, result.code);

    // DSH 上传走独立传输，网关失败仍在重试耗尽后记录一次。
    const failure = new ApiError(
      cause ? "上传服务返回异常，请重试" : "上传失败",
      status,
      result?.code,
      {
        cause,
        reason: cause ? "invalid_upload_json" : "invalid_upload_receipt",
      },
    );
    if (status >= 400)
      failure.upstream = {
        upstreamStatus: status,
        upstreamBody: redactLogText(reply, [
          input.content,
          ...(input.attachments ?? []).flatMap((file) => [
            file.name,
            file.text,
          ]),
        ]),
      };
    throw failure;
  };
}
