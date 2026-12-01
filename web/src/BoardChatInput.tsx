import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Plus } from "lucide-react";
import MascotReplyBubble from "./MascotReplyBubble";
import { getChatModels } from "./aiChatModels";
import { chatScenes } from "./aiChatScenes";
import { ApiError, sendAiChatMessage } from "./api";
import { ChatMessageInput } from "./ChatMessageInput";
import type { BoopFaceUpdate } from "./interactions";
import { useChatDictation } from "./useChatDictation";
import type { MascotSettingsState } from "./useMascotSettings";

export default function BoardChatInput({
  config,
  mascotName,
  replyAnchor,
  onMascotChange,
  onUnauthorized,
}: {
  config: MascotSettingsState;
  mascotName: string;
  replyAnchor: HTMLDivElement | null;
  onMascotChange: (update: BoopFaceUpdate) => void;
  onUnauthorized: () => void;
}) {
  const noticeId = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const [language, setLanguage] = useState("zh-CN");
  const [sessionId, setSessionId] = useState<string>();
  const [pending, setPending] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const dismissReply = useCallback(() => setReply(null), []);
  const [error, setError] = useState("");
  const dictation = useChatDictation((text) => {
    setDraft((current) => {
      const space =
        language === "en-US" && current && !/\s$/.test(current) ? " " : "";
      return current + space + text.trim();
    });
  }, setError);
  const request = useRef<AbortController | null>(null);
  const message = draft.trim();
  const { selected } = getChatModels(config.available, config.settings, null);
  const configError = config.providerLoadError || config.settingsLoadError;
  const loadingModel =
    !sessionId && !configError && (!config.providers || !config.settings);
  const modelNotice =
    !sessionId && !loadingModel && !selected
      ? configError || "请先在个人设置中配置可用的聊天模型。"
      : "";
  const canSend = Boolean(
    message &&
    !pending &&
    !dictation.listening &&
    !loadingModel &&
    !modelNotice,
  );
  const typing = Boolean(message) && !pending;
  const notice = error || (message && modelNotice);
  const status = dictation.listening
    ? "正在听写…"
    : pending
      ? "正在回复…"
      : message && loadingModel
        ? "正在加载模型…"
        : "";

  function toggleDictation() {
    if (dictation.listening) dictation.stop();
    else dictation.start(language);
  }

  useEffect(() => {
    onMascotChange({ typing, waiting: pending });
  }, [typing, pending, onMascotChange]);

  useEffect(
    () => () => {
      request.current?.abort();
      onMascotChange({ typing: false, waiting: false });
    },
    [onMascotChange],
  );

  async function send() {
    if (!canSend || request.current) return;
    if ([...message].length > 4000) {
      setError("消息需为 1–4000 字");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    setReply("");
    try {
      const result = await sendAiChatMessage(
        {
          content: message,
          ...(sessionId
            ? { sessionId }
            : { ...selected, persona: config.settings?.persona }),
        },
        controller.signal,
        (delta) => {
          if (!controller.signal.aborted)
            setReply((text) => (text === null ? null : text + delta));
        },
      );
      if (controller.signal.aborted) return;
      setSessionId(result.session.id);
      setDraft("");
      setReply((text) =>
        text === null ? null : result.assistantMessage.content,
      );
      onMascotChange({ action: "affirm" });
    } catch (cause) {
      if (controller.signal.aborted) return;
      setReply(null);
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else {
        setError((cause as Error).message);
        onMascotChange({ action: "failure" });
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setPending(false);
      }
    }
  }

  return (
    <form
      className="board-chat-input"
      aria-label={`向${mascotName}提问`}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {reply &&
        replyAnchor &&
        createPortal(
          <MascotReplyBubble
            name={mascotName}
            text={reply}
            pending={pending}
            onDismiss={dismissReply}
          />,
          replyAnchor,
        )}
      {notice ? (
        <p className="board-chat-notice" id={noticeId} role="alert">
          {notice}{" "}
          {modelNotice && configError && (
            <button type="button" onClick={config.reload}>
              重试
            </button>
          )}
        </p>
      ) : status ? (
        <p className="board-chat-notice" id={noticeId} role="status">
          {status}
        </p>
      ) : null}
      <div className="board-chat-bar">
        <label
          className="board-chat-tool board-chat-select"
          title="更多输入选项"
        >
          <Plus size={21} aria-hidden="true" />
          <select
            aria-label="更多输入选项"
            disabled={pending}
            value=""
            onChange={(event) => {
              const prompt = event.target.value;
              if (prompt === "dictation") {
                toggleDictation();
                return;
              }
              setDraft((current) =>
                current ? current + "\n" + prompt : prompt,
              );
              setError("");
              input.current?.focus({ preventScroll: true });
            }}
          >
            <option value="" disabled>
              更多输入选项
            </option>
            <option value="dictation">
              {dictation.listening ? "结束听写" : "开始听写"}
            </option>
            <optgroup label="快捷提问" disabled={dictation.listening}>
              {chatScenes.map(({ title, prompt }) => (
                <option key={title} value={prompt}>
                  {title}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <ChatMessageInput
          ref={input}
          enterKeyHint="send"
          aria-label={`给${mascotName}的消息`}
          aria-describedby={notice || status ? noticeId : undefined}
          placeholder={`询问${mascotName}`}
          value={draft}
          readOnly={pending}
          onChange={(event) => {
            setDraft(event.target.value);
            setError("");
          }}
        />
        <label
          className="board-chat-tool board-chat-select board-chat-language"
          title="听写语言"
        >
          <span aria-hidden="true">{language === "zh-CN" ? "中" : "英"}</span>
          <ChevronDown size={13} aria-hidden="true" />
          <select
            aria-label="听写语言"
            value={language}
            disabled={pending || dictation.listening}
            onChange={(event) => setLanguage(event.target.value)}
          >
            <option value="zh-CN">中文（普通话）</option>
            <option value="en-US">English (US)</option>
          </select>
        </label>
        {message && !pending && !dictation.listening && (
          <button
            type="submit"
            className="board-chat-send"
            aria-label="发送消息"
            disabled={!canSend}
          >
            发送
          </button>
        )}
      </div>
    </form>
  );
}
