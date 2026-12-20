import type {
  AiChatSendInput,
  AiChatStreamEvent,
} from "../../shared/contracts";
import { ApiError, sendAiChatMessage } from "./api.ts";

// One named worker per request. Only the first connection may start a POST.
const events: AiChatStreamEvent[] = [];
const controller = new AbortController();
let input: AiChatSendInput | undefined;
let client: MessagePort;

function publish(event: AiChatStreamEvent) {
  events.push(event);
  client.postMessage(event);
}

async function generate(body: AiChatSendInput) {
  try {
    const result = await sendAiChatMessage(
      body,
      controller.signal,
      (text) => publish({ type: "delta", text }),
      publish,
    );
    publish({ type: "done", result });
  } catch (cause) {
    const error =
      cause instanceof ApiError ? cause : new ApiError("回复传输中断", 502);
    publish({
      type: "error",
      error: error.message,
      status: error.status,
      code: error.code,
    });
  }
}

self.addEventListener("connect", (event) => {
  const port = (event as MessageEvent).ports[0];
  port.onmessage = ({
    data,
  }: MessageEvent<AiChatSendInput | "resume" | "close">) => {
    if (data === "close") {
      controller.abort();
      self.close();
      return;
    }
    client = port;
    if (input) {
      port.postMessage({
        type: "replay",
        attachments: input.attachments,
        events,
      });
    } else if (data === "resume") {
      port.postMessage({ type: "missing" });
    } else {
      input = data;
      void generate(data);
    }
  };
});
