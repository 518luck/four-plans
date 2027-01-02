import { redactLogText } from "./logger.ts";

// Workers Logs has a per-request budget and Logpush truncates long lines.
// Redact the full response first so a secret at the boundary cannot leak,
// then keep a bounded diagnostic body with an explicit marker.
export const UPSTREAM_BODY_LIMIT = 4096;

function boundedUpstreamBody(
  raw: string | undefined,
  secrets: readonly string[] | undefined,
) {
  if (!raw) return {};
  const redacted = redactLogText(raw, secrets);
  if (redacted.length <= UPSTREAM_BODY_LIMIT) return { upstreamBody: redacted };
  return {
    upstreamBody:
      redacted.slice(0, UPSTREAM_BODY_LIMIT) +
      `\n...[truncated ${redacted.length - UPSTREAM_BODY_LIMIT} chars]`,
    upstreamBodyTruncated: true,
  };
}

// Only pass failed responses here. Never attach request or response headers.
export function upstreamDetails(
  response: Response,
  body?: unknown,
  secrets?: readonly string[],
) {
  const id =
    response.headers.get("x-request-id") ??
    response.headers.get("request-id") ??
    response.headers.get("x-tt-logid") ??
    response.headers.get("x-trace-id") ??
    response.headers.get("cf-ray") ??
    requestId(body);
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    upstreamStatus: response.status,
    ...(id && { upstreamRequestId: redactLogText(id, secrets) }),
    ...boundedUpstreamBody(text, secrets),
  };
}

function requestId(body: unknown) {
  if (typeof body === "string" && /^\s*{/.test(body)) {
    try {
      body = JSON.parse(body);
    } catch {
      // A provider may send plain text or malformed JSON.
    }
  }
  if (body && typeof body === "object") {
    const id =
      "request_id" in body
        ? body.request_id
        : "requestId" in body
          ? body.requestId
          : undefined;
    if (typeof id === "string" || typeof id === "number") return String(id);
  }
}

export async function upstreamError(
  response: Response,
  secrets?: readonly string[],
): Promise<ReturnType<typeof upstreamDetails> & ErrorOptions> {
  try {
    return upstreamDetails(response, await response.text(), secrets);
  } catch (cause) {
    return { ...upstreamDetails(response, undefined, secrets), cause };
  }
}
