import { upstreamError } from "./upstream";
import type { SpeechBinding } from "../../shared/contracts";
import {
  nativeSpeechApi,
  speechCharacterLimit,
} from "../../shared/modelCatalog.mjs";
import { bad, HttpError, text } from "./domain";
import { requireLlmProvider, speechEndpoint } from "./llm";
import {
  applyProviderHeaders,
  mergeProviderBody,
  providerSecrets,
} from "./llmHeaders";
import { requestNativeSpeech } from "./nativeSpeech";

type DB = Pick<D1Database, "prepare">;

export async function loadSpeechBinding(db: DB): Promise<SpeechBinding | null> {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = 'mascot_speech'")
    .first<string>("value");
  return value ? JSON.parse(value) : null;
}

function readBinding(input: unknown): SpeechBinding {
  if (!input || typeof input !== "object") return bad("请先配置朗读声音");
  const body = input as Record<string, unknown>;
  const voice = text(body.voice, "").trim();
  if (!voice || voice.length > 256 || /\p{Cc}/u.test(voice))
    return bad("请填写有效的音色 ID");
  return {
    providerId: text(body.providerId, "").trim(),
    model: text(body.model, "").trim(),
    voice,
  };
}

async function speechProvider(db: DB, binding: SpeechBinding) {
  const provider = await requireLlmProvider(db, binding, "speech");
  if (provider.protocol !== "openai") return bad("请选择支持语音合成的供应商");
  return provider;
}

export async function saveSpeechBinding(
  db: DB,
  body: Record<string, unknown>,
  stamp: string,
) {
  const binding = readBinding(body);
  await speechProvider(db, binding);
  await db
    .prepare(
      "INSERT INTO settings(key, value, updated_at) VALUES('mascot_speech', ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .bind(JSON.stringify(binding), stamp)
    .run();
  return binding;
}

export async function synthesizeSpeech(
  db: DB,
  body: Record<string, unknown>,
  clientSignal: AbortSignal,
) {
  const input = text(body.text, "").trim();
  if (!input) return bad("请输入朗读文本");
  const binding =
    body.preview === undefined
      ? await loadSpeechBinding(db)
      : readBinding(body.preview);
  if (!binding) return bad("请先在玩偶设置里配置朗读声音");
  const limit = speechCharacterLimit(binding.model);
  if ([...input].length > limit)
    return bad(`${binding.model} 每段朗读最多 ${limit} 字`);
  const provider = await speechProvider(db, binding);
  const api = nativeSpeechApi(provider);
  const secrets = [...providerSecrets(provider), input, binding.voice];
  const format = api === "qwen" || binding.model === "glm-tts" ? "wav" : "mp3";
  const timeout = AbortSignal.timeout(45_000);
  const signal = AbortSignal.any([clientSignal, timeout]);
  let response: Response;
  try {
    response = api
      ? await requestNativeSpeech(
          api,
          provider,
          binding,
          input,
          signal,
          secrets,
        )
      : await fetch(speechEndpoint(provider.baseUrl), {
          method: "POST",
          redirect: "manual",
          headers: applyProviderHeaders(
            new Headers({
              Authorization: `Bearer ${provider.apiKey}`,
              "Content-Type": "application/json",
            }),
            provider.headers,
          ),
          body: JSON.stringify(
            mergeProviderBody(
              {
                model: binding.model,
                voice: binding.voice,
                input,
                response_format: format,
              },
              provider.extraBody,
            ),
          ),
          signal,
        });
  } catch (error) {
    if (clientSignal.aborted)
      throw new HttpError(499, "朗读已停止", "cancelled");
    if (error instanceof HttpError) throw error;
    if (error instanceof SyntaxError)
      throw new HttpError(502, "语音供应商返回的音频格式不正确", "invalid", {
        reason: "invalid_audio",
        cause: error,
        secrets,
      });
    throw new HttpError(
      502,
      timeout.aborted
        ? "语音合成超时，请重试"
        : "无法连接语音供应商，请检查 API 地址",
      "invalid",
      {
        reason: timeout.aborted ? "timeout" : "request_failed",
        cause: error,
        secrets,
      },
    );
  }
  const type = response.headers
    .get("Content-Type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (
    !response.ok ||
    !response.body ||
    !(type?.startsWith("audio/") || type === "application/octet-stream")
  ) {
    throw new HttpError(
      502,
      response.ok
        ? "供应商没有返回音频，请确认支持语音合成"
        : `语音合成失败（HTTP ${response.status}），请检查供应商、语音模型和音色`,
      "invalid",
      {
        ...(await upstreamError(response, secrets)),
        secrets,
        reason: !response.ok
          ? "http_error"
          : !response.body
            ? "empty_audio"
            : "invalid_media",
      },
    );
  }
  return new Response(response.body, {
    headers: {
      "Content-Type":
        type === "application/octet-stream"
          ? format === "wav"
            ? "audio/wav"
            : "audio/mpeg"
          : type,
      "Cache-Control": "no-store",
    },
  });
}
