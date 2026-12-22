import {
  compact,
  type CompactionPreparation,
} from "@earendil-works/pi-coding-agent/compaction";
import {
  contentText,
  createAssistantMessageEventStream,
  getCurrentSystemPrompt,
} from "@earendil-works/pi-ai";
import { chatTextTokens } from "./agent/context";
import { assistantMessage } from "./agent/messages";
import type { ChatModel } from "./chatModel";
import { HttpError } from "./domain";

// Only the transport changes. Pi builds both the initial and incremental prompts.
export async function runPiSummary(
  preparation: CompactionPreparation,
  model: ChatModel,
  trigger: string,
  retained: number,
  signal?: AbortSignal,
): Promise<string> {
  const { messagesToSummarize: messages, turnPrefixMessages } = preparation;
  let historySent = false;
  try {
    const result = await compact(
      preparation,
      model.piModel,
      undefined,
      undefined,
      "用简洁中文总结。区分用户事实和助手建议，以用户最新更正为准。",
      signal,
      undefined,
      async (activeModel, context) => {
        const system = getCurrentSystemPrompt(context.messages);
        const user = contentText(context.messages.at(-1)!.content);
        if (chatTextTokens(system, user) > model.inputTokens)
          throw new HttpError(413, "摘要请求超出输入上限");
        const text = await model.summarize(
          system,
          user,
          activeModel.maxTokens,
          {
            trigger,
            retained,
            batch:
              historySent || !messages.length
                ? turnPrefixMessages.length
                : messages.length,
          },
          signal,
        );
        historySent = true;
        const stream = createAssistantMessageEventStream();
        stream.end(assistantMessage(activeModel, text));
        return stream;
      },
    );
    return result.summary;
  } catch (error) {
    // A switch to a smaller model can make Pi's summary request itself too large.
    // Send smaller pieces through Pi, carrying its summary into the next request.
    if (
      !(error instanceof HttpError) ||
      error.status !== 413 ||
      historySent ||
      !messages.length
    )
      throw error;
    const mid = Math.ceil(messages.length / 2);
    let left = messages.slice(0, mid);
    let right = messages.slice(mid);
    if (!right.length) {
      const message = messages[0];
      if (message.role !== "user" && message.role !== "assistant") throw error;
      const chars = Array.from(contentText(message.content));
      if (chars.length < 2) throw error;
      const half = Math.ceil(chars.length / 2);
      const part = (content: string) =>
        message.role === "assistant"
          ? assistantMessage(model.piModel, content)
          : { ...message, content };
      left = [part(chars.slice(0, half).join(""))];
      right = [part(chars.slice(half).join(""))];
    }
    const previousSummary = await runPiSummary(
      {
        ...preparation,
        messagesToSummarize: left,
        isSplitTurn: false,
        turnPrefixMessages: [],
      },
      model,
      trigger,
      retained,
      signal,
    );
    return runPiSummary(
      {
        ...preparation,
        messagesToSummarize: right,
        previousSummary,
      },
      model,
      trigger,
      retained,
      signal,
    );
  }
}
