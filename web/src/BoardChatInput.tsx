import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
  NativeSelectOptGroup,
} from "@/components/ui/native-select";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { ChevronsRight, MessageCircle, Plus } from "lucide-react";
import type {
  Board,
  ReasoningEffort,
  SpeechBinding,
} from "../../shared/contracts";
import { getReasoningOptions } from "../../shared/llmEndpoint.mts";
import BoardChatModelSelect from "./BoardChatModelSelect";
import MascotReplyBubble, { MascotReplyPortal } from "./MascotReplyBubble";
import { getChatModels, type ChatModelBinding } from "./aiChatModels";
import { chatScenes } from "./aiChatScenes";
import { ApiError, sendAiChatMessage } from "./api";
import { ChatMessageInput } from "./ChatMessageInput";
import type { BoopFaceUpdate } from "./interactions";
import { usePlanOpening, type PlanTopic } from "./usePlanOpening";
import { speakMascot } from "./mascotSpeech";
import { useChatDictation } from "./useChatDictation";
import type { MascotSettingsState } from "./useMascotSettings";

const effortLabels: Record<ReasoningEffort, string> = {
  none: "即时",
  minimal: "极低",
  low: "轻度",
  medium: "标准",
  high: "深度",
  xhigh: "超高",
  max: "最高",
};

export default function BoardChatInput({
  board,
  onOverview,
  allowOpening,
  openingBlocked,
  username,
  speechBinding,
  onSpeaking,
  config,
  mascotName,
  replyAnchor,
  onMascotChange,
  onUnauthorized,
}: {
  board: Board | null;
  onOverview: boolean;
  allowOpening: boolean;
  openingBlocked: boolean;
  username: string;
  speechBinding?: SpeechBinding | null;
  onSpeaking: (active: boolean) => void;
  config: MascotSettingsState;
  mascotName: string;
  replyAnchor: HTMLDivElement | null;
  onMascotChange: (update: BoopFaceUpdate) => void;
  onUnauthorized: () => void;
}) {
  const noticeId = useId();
  const controlsId = useId();
  const composer = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const toggleLabel = `${collapsed ? "展开" : "收起"}询问${mascotName}`;
  const [draft, setDraft] = useState("");
  const [chosenModel, setChosenModel] = useState<ChatModelBinding | null>(null);
  const [preferredEffort, setPreferredEffort] = useState<ReasoningEffort>();
  const [topic, setTopic] = useState<
    (PlanTopic & { replied?: boolean }) | null
  >(null);
  const firstSend = useRef<{ content: string; id: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const dismissReply = useCallback(() => setReply(null), []);
  const [error, setError] = useState("");
  const dictation = useChatDictation((text, language) => {
    setDraft((current) => {
      const space =
        language === "en-US" && current && !/\s$/.test(current) ? " " : "";
      return current + space + text.trim();
    });
  }, setError);
  const request = useRef<AbortController | null>(null);
  const message = draft.trim();
  const { groups, selected } = getChatModels(
    config.available,
    config.settings,
    chosenModel,
  );
  const provider = groups.find(({ id }) => id === selected?.providerId);
  const reasoning =
    selected && provider
      ? getReasoningOptions(provider.protocol, selected.model)
      : undefined;
  const effortOverride = reasoning?.levels.find(
    (level) => level === preferredEffort,
  );
  const configError =
    config.providerLoadError || (!chosenModel && config.settingsLoadError);
  const loadingModel =
    !configError && (!config.providers || (!chosenModel && !config.settings));
  const modelNotice =
    !loadingModel && !selected
      ? configError ||
        (groups.length
          ? "请选择聊天模型。"
          : "请先在个人设置中配置可用的聊天模型。")
      : "";
  const canSend = Boolean(
    message &&
    !pending &&
    !dictation.listening &&
    !loadingModel &&
    !modelNotice,
  );
  const composing = Boolean(draft || dictation.listening);
  const { offer, dismiss: dismissOffer } = usePlanOpening({
    board,
    enabled: onOverview && allowOpening,
    blocked:
      openingBlocked ||
      !replyAnchor ||
      (!config.settings && !config.settingsLoadError) ||
      Boolean(topic || pending || reply !== null || error),
    username,
    personality: config.settings?.personality,
    personalityOverrides: config.settings?.personalityOverrides,
    mascotPersona: config.settings?.mascotPersona,
    smallTalkEnabled: config.bound,
    composing,
  });
  const [speechError, setSpeechError] = useState("");
  const speech =
    onOverview && speechBinding
      ? offer?.text || (!pending ? reply : null)
      : null;
  const pauseSpeech = useEffectEvent(() => composing || openingBlocked);
  useEffect(() => {
    setSpeechError("");
    if (
      !speech ||
      !speechBinding ||
      pauseSpeech() ||
      document.hidden ||
      !document.hasFocus()
    )
      return;
    return speakMascot(speech, {
      model: speechBinding.model,
      onSpeaking,
      onError: setSpeechError,
    });
  }, [speech, speechBinding, onSpeaking]);

  const leaveTopic = useCallback(() => {
    request.current?.abort();
    request.current = null;
    firstSend.current = null;
    setPending(false);
    setTopic(null);
    setReply(null);
    setError("");
  }, []);
  useEffect(() => {
    if (!onOverview && topic) leaveTopic();
  }, [onOverview, topic, leaveTopic]);

  const typing = Boolean(message) && !pending && !collapsed;
  const visibleReply = reply?.trimStart() ? reply : null;
  const thinking = pending && reply !== null && !visibleReply;
  const notice = error || ((message || topic) && modelNotice);
  const status = dictation.listening
    ? "正在听写…"
    : message && loadingModel
      ? "正在加载模型…"
      : "";

  useEffect(() => {
    onMascotChange({ typing, waiting: thinking });
  }, [typing, thinking, onMascotChange]);

  useEffect(
    () => () => {
      request.current?.abort();
      onMascotChange({ typing: false, waiting: false });
    },
    [onMascotChange],
  );

  async function send() {
    if (!canSend || !selected || request.current) return;
    if ([...message].length > 4000) {
      setError("消息需为 1–4000 字");
      return;
    }
    const activeTopic = topic ?? offer;
    const opening =
      activeTopic && !topic?.replied ? activeTopic.opening : undefined;
    if (opening && firstSend.current?.content !== message) {
      firstSend.current = {
        content: message,
        id: crypto.randomUUID().replaceAll("-", ""),
      };
    }
    const controller = new AbortController();
    request.current = controller;
    if (offer) {
      setTopic(offer);
      dismissOffer();
    }
    setPending(true);
    setError("");
    setReply("");
    try {
      const result = await sendAiChatMessage(
        {
          content: message,
          space: "mascot",
          opening,
          requestId: opening ? firstSend.current?.id : undefined,
          ...selected,
          reasoningEffort: effortOverride,
        },
        controller.signal,
        (delta) => {
          if (!controller.signal.aborted)
            setReply((text) => (text === null ? null : text + delta));
        },
      );
      if (controller.signal.aborted) return;
      if (activeTopic) {
        setTopic({ ...activeTopic, replied: true });
        firstSend.current = null;
      }
      setChosenModel({
        providerId: result.session.providerId,
        model: result.session.model,
      });
      setDraft("");
      setReply((text) =>
        text === null ? null : result.assistantMessage.content,
      );
      if (!onOverview || !speechBinding) onMascotChange({ action: "affirm" });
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
      ref={composer}
      className="board-chat-input"
      data-collapsed={collapsed}
      aria-label={`向${mascotName}提问`}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <MascotReplyPortal anchor={replyAnchor}>
        {thinking && (
          <span
            key="thinking"
            className="mascot-thinking"
            role="status"
            aria-label={`${mascotName}正在思考`}
          >
            <i />
            <i />
            <i />
          </span>
        )}
        {offer && (
          <MascotReplyBubble
            key="opening"
            opening
            name={mascotName}
            text={offer.text}
            pending={false}
            speechError={speechError}
            onDismiss={dismissOffer}
            keepOpenWithin={composer}
          />
        )}
        {visibleReply && (
          <MascotReplyBubble
            key="reply"
            name={mascotName}
            text={visibleReply}
            pending={pending}
            speechError={speechError}
            onDismiss={dismissReply}
          />
        )}
      </MascotReplyPortal>
      {topic && onOverview && (
        <div className="board-chat-notice board-chat-topic" hidden={collapsed}>
          <span>正在聊「{topic.title}」</span>
          <Button variant="ghost" type="button" onClick={leaveTopic}>
            退出话题
          </Button>
        </div>
      )}
      {notice ? (
        <p
          className="board-chat-notice"
          hidden={collapsed}
          id={noticeId}
          role="alert"
        >
          {notice}{" "}
          {modelNotice && configError && (
            <Button variant="ghost" type="button" onClick={config.reload}>
              重试
            </Button>
          )}
        </p>
      ) : status ? (
        <p
          className="board-chat-notice"
          hidden={collapsed}
          id={noticeId}
          role="status"
        >
          {status}
        </p>
      ) : null}
      <div className="board-chat-bar">
        <div className="board-chat-controls" id={controlsId} inert={collapsed}>
          <Label
            className="board-chat-tool board-chat-select"
            title="更多输入选项"
          >
            <Plus size={21} aria-hidden="true" />
            <NativeSelect
              aria-label="更多输入选项"
              disabled={pending}
              value=""
              onChange={(event) => {
                const prompt = event.target.value;
                if (prompt === "stop-dictation") {
                  dictation.stop();
                  return;
                }
                if (prompt === "zh-CN" || prompt === "en-US") {
                  dictation.start(prompt);
                  return;
                }
                setDraft((current) =>
                  current ? current + "\n" + prompt : prompt,
                );
                setError("");
                input.current?.focus({ preventScroll: true });
              }}
            >
              <NativeSelectOption value="" disabled>
                更多输入选项
              </NativeSelectOption>
              {dictation.listening ? (
                <NativeSelectOption value="stop-dictation">
                  结束听写
                </NativeSelectOption>
              ) : (
                <NativeSelectOptGroup label="语音听写">
                  <NativeSelectOption value="zh-CN">
                    中文听写
                  </NativeSelectOption>
                  <NativeSelectOption value="en-US">
                    英文听写
                  </NativeSelectOption>
                </NativeSelectOptGroup>
              )}
              <NativeSelectOptGroup
                label="快捷提问"
                disabled={dictation.listening}
              >
                {chatScenes.map(({ title, prompt }) => (
                  <NativeSelectOption key={title} value={prompt}>
                    {title}
                  </NativeSelectOption>
                ))}
              </NativeSelectOptGroup>
            </NativeSelect>
          </Label>
          <ChatMessageInput
            ref={input}
            enterKeyHint="send"
            aria-label={`给${mascotName}的消息`}
            aria-describedby={notice || status ? noticeId : undefined}
            placeholder={pending ? "" : `询问${mascotName}`}
            // Keep the draft available for retry while the submitted text leaves the field.
            value={pending ? "" : draft}
            readOnly={pending}
            onChange={(event) => {
              setDraft(event.target.value);
              setError("");
            }}
          />
          <BoardChatModelSelect
            groups={groups}
            selected={selected}
            effortOptions={
              reasoning?.levels.map((value) => ({
                value,
                label: effortLabels[value],
              })) ?? []
            }
            effort={effortOverride ?? reasoning?.defaultLevel}
            onEffortChange={setPreferredEffort}
            disabled={pending || loadingModel || !groups.length}
            placeholder={
              loadingModel
                ? "加载模型…"
                : groups.length
                  ? "选择模型"
                  : "暂无模型"
            }
            onChange={(binding) => {
              setChosenModel(binding);
              setError("");
            }}
          />
          {message && !pending && !dictation.listening && (
            <Button
              variant="ghost"
              type="submit"
              className="board-chat-send"
              aria-label="发送消息"
              disabled={!canSend}
            >
              发送
            </Button>
          )}
        </div>
        <Button
          variant="ghost"
          type="button"
          className="board-chat-toggle"
          aria-controls={controlsId}
          aria-expanded={!collapsed}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={() => {
            setCollapsed(!collapsed);
            if (collapsed) {
              requestAnimationFrame(() =>
                input.current?.focus({ preventScroll: true }),
              );
            } else if (dictation.listening) {
              dictation.stop();
            }
          }}
        >
          <span aria-hidden="true">
            {collapsed ? (
              <MessageCircle size={21} />
            ) : (
              <ChevronsRight size={18} />
            )}
          </span>
        </Button>
      </div>
    </form>
  );
}
