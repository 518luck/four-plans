import { parseAccept } from "hono/utils/accept";
import type { AiChatStreamEvent } from "../../shared/contracts";
import { input } from "./auth";
import { type DB, apiError } from "./http";
import { messageLimit } from "./chatSessions/originals";
import { sendAiChatMessage } from "./aiChat";

export function directInput(request: Request) {
  return input(
    request,
    [
      "sessionId",
      "requestId",
      "attachments",
      "content",
      "persona",
      "providerId",
      "model",
      "includeContext",
      "reasoningEffort",
      "opening",
      "space",
    ],
    messageLimit,
  );
}

export function chatResponseFormat(accept = "") {
  for (const { type, params, q } of parseAccept(accept)) {
    if (q === 0) continue;
    const mediaType = type.toLowerCase();
    if (mediaType === "application/json") return "json";
    if (mediaType === "application/x-ndjson") {
      const trace = Object.entries(params).some(
        ([name, value]) => name.toLowerCase() === "trajectory" && value === "1",
      );
      return trace ? "trajectory" : "ndjson";
    }
  }
  return "json";
}

export function streamAiChatSend(
  db: DB,
  body: Record<string, unknown>,
  now: Date,
  source: Parameters<typeof sendAiChatMessage>[3],
  request: Request,
  includeTrace: boolean,
  release: () => void,
  ctx: Pick<ExecutionContext, "waitUntil">,
): Promise<Response> {
  const disconnect = new AbortController();
  const signal = AbortSignal.any([request.signal, disconnect.signal]);
  const encoder = new TextEncoder();
  return new Promise((resolve, reject) => {
    let output: ReadableStreamDefaultController<Uint8Array> | undefined;
    function emit(event: AiChatStreamEvent) {
      if (disconnect.signal.aborted) return;
      // Keep normal HTTP errors until the first event commits the response.
      if (!output) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            output = controller;
          },
          cancel() {
            disconnect.abort();
          },
        });
        resolve(
          new Response(stream, {
            headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
          }),
        );
      }
      output!.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
    }

    const sending = sendAiChatMessage(
      db,
      body,
      now,
      source,
      signal,
      (text) => emit({ type: "delta", text }),
      includeTrace ? emit : undefined,
    )
      .then((result) => emit({ type: "done", result }))
      .catch((cause) => {
        if (!output) return reject(cause);
        const { status, message: error, code } = apiError(cause);
        emit({ type: "error", status, error, code });
      })
      .finally(() => {
        release();
        if (!disconnect.signal.aborted) output?.close();
      });
    ctx.waitUntil(sending);
  });
}
