import type { SpeechBinding } from "../../shared/contracts";
import type { NativeSpeechApi } from "../../shared/modelCatalog.mjs";
import { HttpError } from "./domain";
import type { StoredLlmProvider } from "./llm";
import { applyProviderHeaders } from "./llmHeaders";

function parseSpeechJson<T>(text: string, upstreamStatus: number): T {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new HttpError(502, "语音供应商返回的音频格式不正确", "invalid", {
      upstreamStatus,
      reason: "invalid_json",
      cause,
    });
  }
}

export async function requestNativeSpeech(
  api: NativeSpeechApi,
  provider: StoredLlmProvider,
  { model, voice }: SpeechBinding,
  text: string,
  signal: AbortSignal,
) {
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
      body: JSON.stringify(body),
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
    for (const line of (await response.text()).split("\n")) {
      if (!line.trim()) continue;
      const message = parseSpeechJson<{
        event?: string;
        audio?: string;
        reason?: string;
      }>(line, response.status);
      if (message.event === "audio" && typeof message.audio === "string")
        chunks.push(Uint8Array.fromBase64(message.audio).buffer);
      if (message.event === "error")
        throw rejectedSpeech(response.status, "rejected");
      if (
        message.event === "final" &&
        message.reason === "TTS_STREAM_FINAL_REASON_CLOSED"
      )
        return mp3(chunks, response.status);
    }
    throw rejectedSpeech(response.status, "incomplete_stream");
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
    const result = parseSpeechJson<{
      base_resp?: { status_code: number };
      data?: { audio: string };
    }>(await response.text(), response.status);
    const code = result.base_resp?.status_code;
    if (code)
      throw rejectedSpeech(
        response.status,
        "rejected",
        Number.isSafeInteger(code) ? code : undefined,
      );
    if (!result.data?.audio)
      throw rejectedSpeech(response.status, "empty_audio");
    return mp3([Uint8Array.fromHex(result.data.audio).buffer], response.status);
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
  const result = parseSpeechJson<{
    output?: { audio?: { url?: string } };
  }>(await response.text(), response.status);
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
    throw rejectedSpeech(response.status, "invalid_audio_url");
  url.protocol = "https:";
  return fetch(url, { redirect: "manual", signal });
}

function mp3(chunks: ArrayBuffer[], status: number) {
  if (!chunks.some((chunk) => chunk.byteLength))
    throw rejectedSpeech(status, "empty_audio");
  return new Response(new Blob(chunks), {
    headers: { "Content-Type": "audio/mpeg" },
  });
}

function rejectedSpeech(
  upstreamStatus: number,
  reason: string,
  upstreamCode?: number,
) {
  return new HttpError(
    502,
    "语音供应商未返回可播放的音频，请检查语音服务权限、模型和音色",
    "invalid",
    { upstreamStatus, reason, upstreamCode },
  );
}
