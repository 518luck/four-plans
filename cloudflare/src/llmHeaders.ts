import { providerHeaderError } from "../../shared/llmEndpoint.mjs";
import { bad } from "./domain";

export type ProviderHeader = { name: string; value: string };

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

export function providerSecrets(provider: {
  apiKey: string;
  baseUrl: string;
  headers?: readonly ProviderHeader[];
}) {
  const url = URL.parse(provider.baseUrl);
  const secrets = [provider.apiKey, ...(url?.searchParams.values() ?? [])];
  for (const { name, value } of provider.headers ?? []) {
    if (name.toLowerCase() === "user-agent") continue;
    secrets.push(value);
    if (name.toLowerCase() === "authorization")
      secrets.push(value.replace(/^\S+\s+/, ""));
  }
  return secrets;
}
