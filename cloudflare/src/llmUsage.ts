import type { ChatTokenCounts } from "../../shared/contracts";

export type UsageReport = (
  counts: ChatTokenCounts | undefined,
  reason: "stop" | "length",
) => void;

// Text-only requests bypass Pi's streaming providers. Keep the same cache accounting.
export type ProviderUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
  prompt_tokens_details?: {
    cached_tokens?: number;
    cache_write_tokens?: number;
  };
  prompt_cache_hit_tokens?: number;
  cached_tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
};

export function tokenCounts(
  usage: ProviderUsage | undefined,
  anthropic: boolean,
): (ChatTokenCounts & { reasoning?: number }) | undefined {
  if (!usage) return;
  const cacheRead = anthropic
    ? (usage.cache_read_input_tokens ?? 0)
    : (usage.prompt_tokens_details?.cached_tokens ??
      usage.prompt_cache_hit_tokens ??
      usage.cached_tokens ??
      0);
  const cacheWrite = anthropic
    ? (usage.cache_creation_input_tokens ?? 0)
    : (usage.prompt_tokens_details?.cache_write_tokens ?? 0);
  const prompt = anthropic ? usage.input_tokens : usage.prompt_tokens;
  const output = anthropic ? usage.output_tokens : usage.completion_tokens;
  if (
    prompt === undefined ||
    output === undefined ||
    ![prompt, output, cacheRead, cacheWrite].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    return;
  const input = anthropic
    ? prompt
    : Math.max(0, prompt - cacheRead - cacheWrite);
  const reasoning = usage.completion_tokens_details?.reasoning_tokens;
  return {
    ...(reasoning !== undefined &&
    Number.isSafeInteger(reasoning) &&
    reasoning >= 0 &&
    reasoning <= output
      ? { reasoning }
      : {}),
    input,
    output,
    cacheRead,
    cacheWrite,
    totalTokens: input + output + cacheRead + cacheWrite,
  };
}
