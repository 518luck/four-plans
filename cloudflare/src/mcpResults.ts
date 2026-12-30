/**
 * Shapes an MCP tool result for the model without cutting JSON in half.
 *
 * Upstream tools such as Open Artifacts return their answer as one JSON text
 * block. A raw `slice` on that text loses the closing braces, the conflict
 * `current` files and the tail of a create result. This keeps the JSON valid,
 * limits every string (large file contents, instructions), and only then falls
 * back to a clipped text for non-JSON output.
 */

export const MCP_RESULT_LIMIT = 16_000;

// Shrink all three dimensions together. Keep room for full file hashes.
const LIMITS = [
  [8000, 24, 48],
  [4000, 12, 32],
  [2000, 8, 24],
  [1000, 6, 16],
  [500, 3, 12],
  [250, 2, 8],
  [120, 1, 6],
  [80, 1, 4],
];

const PRIORITY_KEYS = new Set([
  "error",
  "url",
  "executionStatus",
  "current",
  "written",
  "files",
  "changed_files",
  "notes",
  "next",
  "code",
  "message",
  "fix",
  "path",
  "paths",
  "sha256",
  "bytes",
  "content",
  "deleted",
  "total",
  "omitted",
  "messages",
  "title",
  "view_url",
  "instructions",
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clipped(value: string, limit: number): string {
  if (value.length <= limit) return value;
  const suffix = `…[truncated, ${value.length} chars total]`;
  return (
    value.slice(0, Math.max(0, limit - suffix.length)) + suffix.slice(0, limit)
  );
}

function orderedKeys(value: Record<string, unknown>): string[] {
  const keys = Object.keys(value);
  return [
    ...keys.filter((key) => PRIORITY_KEYS.has(key)),
    ...keys.filter((key) => !PRIORITY_KEYS.has(key)),
  ];
}

function truncateValue(
  value: unknown,
  stringLimit: number,
  arrayLimit: number,
  keyLimit: number,
  depth = 0,
): unknown {
  if (depth > 15) return "[truncated]";
  if (typeof value === "string") return clipped(value, stringLimit);
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) {
    const kept = value
      .slice(0, arrayLimit)
      .map((item) =>
        truncateValue(item, stringLimit, arrayLimit, keyLimit, depth + 1),
      );
    if (value.length > arrayLimit)
      kept.push({
        _truncated: true,
        omitted: value.length - arrayLimit,
      });
    return kept;
  }
  const record = value as Record<string, unknown>;
  const keys = orderedKeys(record);
  const out: Record<string, unknown> = Object.create(null);
  for (const key of keys.slice(0, keyLimit))
    out[key] = truncateValue(
      record[key],
      stringLimit,
      arrayLimit,
      keyLimit,
      depth + 1,
    );
  if (keys.length > keyLimit) out._truncated_keys = keys.length - keyLimit;
  return out;
}

function compactJson(value: unknown, maxChars: number): string | undefined {
  if (!isObject(value) && !Array.isArray(value)) return;
  for (const [stringLimit, arrayLimit, keyLimit] of LIMITS) {
    const text = JSON.stringify(
      truncateValue(value, stringLimit, arrayLimit, keyLimit),
    );
    if (text.length <= maxChars) return text;
  }
  return;
}

/**
 * The bounded text for one MCP tool result. `blocks` is the text content in
 * order; the first JSON block is shaped as JSON, and later wake/notice blocks
 * are kept with it (under `messages` when the first block is an object).
 */
export function formatMcpToolResultText(
  blocks: readonly string[],
  maxChars = MCP_RESULT_LIMIT,
): string {
  const texts = blocks.filter((block) => typeof block === "string" && block);
  if (!texts.length) return "工具未返回文本结果。";
  const [first, ...rest] = texts;
  let parsed: unknown;
  let json = true;
  try {
    parsed = JSON.parse(first);
  } catch {
    json = false;
  }
  if (json && (isObject(parsed) || Array.isArray(parsed))) {
    if (!rest.length && first.length <= maxChars) return first;
    let value: unknown = parsed;
    if (rest.length && isObject(parsed)) {
      const extra = rest.join("\n\n");
      value = {
        ...parsed,
        messages: Array.isArray(parsed.messages)
          ? [...parsed.messages, extra]
          : [extra],
      };
    } else if (rest.length) {
      value = { items: parsed, messages: rest };
    }
    const combined = JSON.stringify(value);
    if (combined.length <= maxChars) return combined;
    const shaped = compactJson(value, maxChars);
    if (shaped) return shaped;
    return JSON.stringify({ _truncated: true });
  }
  return clipped(texts.join("\n\n"), maxChars);
}

/** Whether a shaped/bounded result is a write conflict that needs a re-read. */
export function isToolConflictResultText(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text);
    return (
      isObject(value) &&
      isObject(value.error) &&
      value.error.code === "conflict" &&
      (Object.hasOwn(value, "current") || Object.hasOwn(value, "written"))
    );
  } catch {
    return false;
  }
}
