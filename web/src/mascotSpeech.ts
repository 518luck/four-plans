import { errorFields, logger, redactLogText } from "../../shared/logger.ts";
import type { SpeechBinding } from "../../shared/contracts";
import { speechCharacterLimit } from "../../shared/modelCatalog.mts";
import { request } from "./api";

interface PlaybackOptions {
  preview?: SpeechBinding;
  model?: string;
  onSpeaking?: (active: boolean) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}

export function speakMascot(
  text: string,
  { preview, model, onSpeaking, onError, onEnd }: PlaybackOptions = {},
) {
  const controller = new AbortController();
  const { signal } = controller;
  const audio = new Audio();
  const speech = {
    providerId: preview?.providerId,
    model: preview?.model ?? model,
    voice: preview?.voice,
  };
  let url: string | undefined;
  // Limit each request to the speech endpoint's input length.
  const limit = speechCharacterLimit(preview?.model ?? model);
  const characters = Array.from(text);
  const chunks: string[] = [];
  for (let i = 0; i < characters.length; i += limit) {
    const chunk = characters
      .slice(i, i + limit)
      .join("")
      .trim();
    if (chunk) chunks.push(chunk);
  }
  let index = 0;

  function stop() {
    if (signal.aborted) return;
    controller.abort();
    audio.onended = audio.onerror = audio.onplaying = null;
    audio.pause();
    audio.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
    onSpeaking?.(false);
    onEnd?.();
  }

  function fail(message: string) {
    if (signal.aborted) return;
    stop();
    onError?.(message);
  }

  async function playNext() {
    if (index === chunks.length) return stop();
    let received = false;
    try {
      const blob = await request(
        "/api/assistant/speech",
        {
          method: "POST",
          signal,
          timeoutMs: 50_000,
          body: JSON.stringify({ text: chunks[index++], preview }),
        },
        (response) => response.blob(),
      );
      if (signal.aborted) return;
      received = true;
      if (!blob.size) {
        logger.warn({
          event: "speech.empty_audio",
          ...speech,
          chunk: index,
          chunks: chunks.length,
        });
        return fail("语音供应商返回了空音频");
      }
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      audio.src = url;
      await audio.play();
    } catch (error) {
      if (received && !signal.aborted)
        logger.warn({
          event: "speech.playback_failed",
          ...speech,
          ...errorFields(error, [text, ...chunks]),
        });
      fail(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "浏览器限制了自动播放，点击页面后可朗读下一条"
          : (error as Error).message,
      );
    }
  }

  for (const event of preview
    ? ["visibilitychange"]
    : ["pointerdown", "keydown", "visibilitychange"]) {
    document.addEventListener(event, stop, { capture: true, signal });
  }
  window.addEventListener("blur", stop, { signal });
  audio.onplaying = () => onSpeaking?.(true);
  audio.onended = () => void playNext();
  audio.onerror = () => {
    if (signal.aborted) return;
    logger.warn({
      event: "speech.playback_failed",
      errorType: "MediaError",
      ...speech,
      mediaCode: audio.error?.code,
      hasSource: !!audio.src,
      message:
        audio.error?.message &&
        redactLogText(audio.error.message, [text, ...chunks]),
    });
    fail("音频播放失败，请检查音色和语音模型");
  };
  void playNext();
  return stop;
}
