import { upstreamDetails } from "./upstream";
import type { SpeechBinding } from "../../shared/contracts";
import type { NativeSpeechApi } from "../../shared/modelCatalog.mjs";
import { HttpError } from "./domain";
import type { StoredLlmProvider } from "./llm";
import { applyProviderHeaders, mergeProviderBody } from "./llmHeaders";

export async function requestNativeSpeech(
  api: NativeSpeechApi,
  provider: StoredLlmProvider,
  { model, voice }: SpeechBinding,
  text: string,
  signal: AbortSignal,
  secrets: readonly string[],
) {
  function parseSpeechJson<T>(text: string, response: Response): T {
    try {
      return JSON.parse(text);
    } catch (cause) {
      throw new HttpError(502, "语音供应商返回的音频格式不正确", "invalid", {
        ...upstreamDetails(response, text, secrets),
        reason: "invalid_json",
        cause,
        secrets,
      });
    }
  }
  function rejectedSpeech(
    response: Response,
    reason: string,
    body?: unknown,
    upstreamCode?: number,
  ) {
    return new HttpError(
      502,
      "语音供应商未返回可播放的音频，请检查语音服务权限、模型和音色",
      "invalid",
      { ...upstreamDetails(response, body, secrets), reason, upstreamCode },
    );
  }

  function post(
    path: string,
    body: object,
    authorization: Record<string, string>,
  ) {
    return fetch(new URL(path, provider.baseUrl), {
      method: "POST",
      redirect: "manual",
      headers: applyProviderHeaders(
        new Headers({ ...authorization, "Content-Type": "application/json" }),
        provider.headers,
      ),
      body: JSON.stringify(mergeProviderBody(body, provider.extraBody)),
      signal,
    });
  }

  if (api === "doubao") {
    const response = await post(
      `/api/v3/text-to-speech/${encodeURIComponent(voice)}/streaming`,
      {
        model_id: model,
        text,
        output_format: { format: "mp3", sample_rate: 24000 },
        enable_markdown_filter: true,
      },
      { "X-Api-Key": provider.apiKey },
    );
    if (!response.ok) return response;
    const chunks: ArrayBuffer[] = [];
    let lastEvent: string | undefined;
    for (const line of (await response.text()).split("\n")) {
      if (!line.trim()) continue;
      const message = parseSpeechJson<{
        event?: string;
        audio?: string;
        reason?: string;
      }>(line, response);
      if (message.event === "audio" && typeof message.audio === "string") {
        chunks.push(Uint8Array.fromBase64(message.audio).buffer);
        continue;
      }
      lastEvent = line;
      if (message.event === "error")
        throw rejectedSpeech(response, "rejected", line);
      if (
        message.event === "final" &&
        message.reason === "TTS_STREAM_FINAL_REASON_CLOSED"
      )
        return mp3(chunks, response);
    }
    throw rejectedSpeech(response, "incomplete_stream", lastEvent);
  }

  const auth = { Authorization: `Bearer ${provider.apiKey}` };
  if (api === "minimax") {
    const response = await post(
      "/v1/t2a_v2",
      {
        model,
        text,
        stream: false,
        voice_setting: { voice_id: voice },
        audio_setting: { format: "mp3" },
        output_format: "hex",
      },
      auth,
    );
    if (!response.ok) return response;
    const raw = await response.text();
    const result = parseSpeechJson<{
      base_resp?: { status_code: number };
      data?: { audio: string };
    }>(raw, response);
    const code = result.base_resp?.status_code;
    if (code)
      throw rejectedSpeech(
        response,
        "rejected",
        raw,
        Number.isSafeInteger(code) ? code : undefined,
      );
    if (!result.data?.audio) throw rejectedSpeech(response, "empty_audio", raw);
    return mp3([Uint8Array.fromHex(result.data.audio).buffer], response);
  }

  const response = await post(
    "/api/v1/services/aigc/multimodal-generation/generation",
    {
      model,
      input: { text, voice },
    },
    auth,
  );
  if (!response.ok) return response;
  const raw = await response.text();
  const result = parseSpeechJson<{
    output?: { audio?: { url?: string } };
  }>(raw, response);
  const url = URL.parse(result.output?.audio?.url ?? "");
  // DashScope returns a signed OSS URL. Fetch only its result bucket over HTTPS.
  if (
    !url ||
    url.hostname !== "dashscope-result-bj.oss-cn-beijing.aliyuncs.com" ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  )
    throw rejectedSpeech(response, "invalid_audio_url", raw);
  url.protocol = "https:";
  return fetch(url, { redirect: "manual", signal });

  function mp3(chunks: ArrayBuffer[], response: Response) {
    if (!chunks.some((chunk) => chunk.byteLength))
      throw rejectedSpeech(response, "empty_audio");
    return new Response(new Blob(chunks), {
      headers: { "Content-Type": "audio/mpeg" },
    });
  }
}
