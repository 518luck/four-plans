import { errorFields, logger, redactLogText } from "../../shared/logger.ts";
import { useCallback, useEffect, useRef, useState } from "react";

// The DOM library types the result events but omits the recognition constructor.
interface DictationRecognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => DictationRecognizer;
type SpeechWindow = Window & {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
};

const noSpeech = "没有听清，请再说一次。";
const denied = "请在浏览器的网站设置中允许使用麦克风，再试一次。";
const errors: Partial<Record<SpeechRecognitionErrorCode, string>> = {
  "not-allowed": denied,
  "service-not-allowed": "浏览器已限制语音识别服务，可使用键盘输入。",
  "no-speech": noSpeech,
  "audio-capture": "无法使用麦克风，请检查设备和麦克风权限。",
  "language-not-supported": "当前浏览器不支持所选听写语言。",
  network: "语音识别服务连接失败，请检查网络后再试。",
  aborted: "听写已中断，可以重新开始。",
};

export function useChatDictation(
  updateDraft: (update: (draft: string) => string) => void,
  onError: (message: string) => void,
  scope?: string,
) {
  const browser = window as SpeechWindow;
  const Recognition =
    browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const active = useRef<DictationRecognizer | null>(null);
  const [listening, setListening] = useState(false);

  const cancel = useCallback(() => {
    const recognition = active.current;
    if (!recognition) return;
    active.current = null;
    recognition.abort();
    setListening(false);
  }, []);

  useEffect(() => cancel, [cancel, scope]);

  function start(lang = "zh-CN") {
    if (active.current) return;
    if (!Recognition) {
      onError("当前浏览器不支持语音听写，可使用键盘输入。");
      return;
    }
    const recognition = new Recognition();
    active.current = recognition;
    recognition.lang = lang;
    recognition.continuous = false;
    recognition.interimResults = false;
    let heardSpeech = false;

    function finish(message: string) {
      if (active.current !== recognition) return;
      active.current = null;
      setListening(false);
      onError(message);
    }

    recognition.onresult = ({ resultIndex, results }) => {
      if (active.current !== recognition) return;
      for (let i = resultIndex; i < results.length; i++) {
        const result = results[i];
        const text = result[0]?.transcript;
        if (result.isFinal && text?.trim()) {
          heardSpeech = true;
          updateDraft((draft) => {
            const space =
              lang === "en-US" && draft && !/\s$/.test(draft) ? " " : "";
            return draft + space + text.trim();
          });
        }
      }
    };
    recognition.onerror = (event) => {
      if (active.current !== recognition) return;
      if (event.error !== "aborted" && event.error !== "no-speech")
        logger.warn({
          event: "speech.recognition_failed",
          errorType: "SpeechRecognitionError",
          lang,
          reason: redactLogText(event.error),
          message: event.message && redactLogText(event.message),
        });
      finish(errors[event.error] ?? "语音识别失败，请再试一次。");
    };
    recognition.onend = () => finish(heardSpeech ? "" : noSpeech);

    onError("");
    setListening(true);
    try {
      recognition.start();
    } catch (cause) {
      logger.warn({
        event: "speech.start_failed",
        lang,
        ...errorFields(cause),
      });
      finish(
        cause instanceof DOMException && cause.name === "NotAllowedError"
          ? denied
          : "无法开始听写，请检查麦克风后再试。",
      );
    }
  }

  function stop() {
    active.current?.stop();
  }

  return { listening, start, stop, cancel };
}
