import {
  extraBodyError,
  providerHeaderError,
} from "../../shared/llmEndpoint.mjs";
import { bad } from "./domain";

export type ProviderHeader = { name: string; value: string };

// https://opencode.ai/docs/console/harnesses#sessions
export function openCodeGoHeaders(url: URL, sessionId?: string) {
  if (
    url.origin !== "https://opencode.ai" ||
    !url.pathname.startsWith("/inference/go/")
  )
    return;
  return [
    { name: "User-Agent", value: "four-plans/0.1.0" },
    { name: "x-opencode-session", value: sessionId ?? crypto.randomUUID() },
  ];
}

export function resolveExtraBody(
  input: unknown,
  saved?: Record<string, unknown>,
) {
  if (input === undefined) return saved;
  const error = extraBodyError(input);
  if (error) return bad(error);
  const fields = input as Record<string, unknown>;
  return Object.keys(fields).length ? fields : undefined;
}

const sessionToken = "${sessionId}";

function fillSessionId(value: string, sessionId: string) {
  return value.replaceAll(sessionToken, () => sessionId);
}

export function mergeProviderBody(
  body: object,
  extraBody?: Record<string, unknown>,
  sessionId?: string,
): object {
  if (!extraBody) return body;
  const fields = { ...extraBody };
  for (const [key, value] of Object.entries(extraBody)) {
    const json = JSON.stringify(value);
    if (!json.includes(sessionToken)) continue;
    // Omit the whole option when a non-chat request cannot supply its ID.
    if (!sessionId) delete fields[key];
    else
      fields[key] = JSON.parse(json, (_, part) =>
        typeof part === "string" ? fillSessionId(part, sessionId) : part,
      );
  }
  return { ...body, ...fields };
}

export function resolveProviderHeaders(
  input: unknown,
  saved?: ProviderHeader[],
): ProviderHeader[] | undefined {
  if (input === undefined) return saved;
  if (!Array.isArray(input)) return bad("请求头格式不正确");
  if (!input.length) return;
  const error = providerHeaderError(input);
  if (error) return bad(error);
  const previous = new Map(
    saved?.map(({ name, value }) => [name.toLowerCase(), value]),
  );
  return input.map(({ name, value }) => {
    const resolved = value?.trim() ?? previous.get(name.toLowerCase());
    if (!resolved) return bad(`请填写请求头 ${name} 的值`);
    return { name, value: resolved };
  });
}

export function applyProviderHeaders(
  headers: Headers,
  custom?: readonly ProviderHeader[],
) {
  for (const { name, value } of custom ?? []) headers.set(name, value);
  return headers;
}

export function providerSecrets(
  provider: {
    apiKey: string;
    baseUrl: string;
    headers?: readonly ProviderHeader[];
    extraBody?: Record<string, unknown>;
  },
  sessionId?: string,
) {
  const url = URL.parse(provider.baseUrl);
  const secrets = [provider.apiKey, ...(url?.searchParams.values() ?? [])];
  for (const { name, value } of provider.headers ?? []) {
    if (name.toLowerCase() === "user-agent") continue;
    secrets.push(value);
    if (name.toLowerCase() === "authorization")
      secrets.push(value.replace(/^\S+\s+/, ""));
  }
  // An upstream error may quote just one value from a nested option.
  function collect(value: unknown) {
    if (typeof value === "string")
      secrets.push(sessionId ? fillSessionId(value, sessionId) : value);
    else if (value && typeof value === "object")
      Object.values(value).forEach(collect);
  }
  collect(provider.extraBody);
  return secrets;
}
