import { redactLogText } from "./logger.ts";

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
    ...(text && { upstreamBody: redactLogText(text, secrets) }),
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
