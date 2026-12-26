import { upstreamDetails } from "../../shared/upstream.ts";
import { HttpError } from "./domain.ts";

export { upstreamDetails, upstreamError } from "../../shared/upstream.ts";

export async function readUpstreamJson<T>(
  response: Response,
  status: number,
  message: string,
  code: string,
  secrets?: readonly string[],
  prefix = "",
): Promise<{ data: T; raw: string }> {
  let body: string | undefined;
  try {
    body = await response.text();
    return { data: JSON.parse(body), raw: body };
  } catch (cause) {
    throw new HttpError(status, message, code, {
      ...upstreamDetails(response, body, secrets),
      reason:
        prefix +
        (cause instanceof SyntaxError ? "invalid_json" : "read_failed"),
      cause,
      secrets,
    });
  }
}
