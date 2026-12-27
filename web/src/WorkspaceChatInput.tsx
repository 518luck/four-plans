import type { ChatFile } from "../../shared/chatAttachments.mts";
import type { ProductPage } from "../../shared/productContext";
import { Button } from "@/components/ui/button";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ChevronsRight, MessageCircle } from "lucide-react";
import type {
  Board,
  BoardView,
  ReasoningEffort,
  SpeechBinding,
} from "../../shared/contracts";
import { featureModel } from "../../shared/modelDefaults.mts";
import ChatModelSelect from "./ChatModelSelect";
import MascotReplyBubble, { MascotReplyPortal } from "./MascotReplyBubble";
import { useChatModels, type ChatModelBinding } from "./aiChatModels";
import { createChatStream, type ChatReply } from "./chatStream";
import { ApiError, sendAiChatMessage } from "./api";
import { ChatMessageInput } from "./ChatMessageInput";
import type { BoopFaceUpdate } from "./interactions";
import { usePlanOpening, type PlanTopic } from "./usePlanOpening";
import { speakMascot } from "./mascotSpeech";
import { useChatDictation } from "./useChatDictation";
import type { MascotSettingsState } from "./useMascotSettings";
import { useWorkspaceChatPreference } from "./useWorkspaceChatPreference";

export default function WorkspaceChatInput({
  board,
  page,
  openingBlocked,
  username,
  speechBinding,
  onSpeaking,
  onSetup,
  config,
  mascotName,
  replyAnchor,
  onReloadBoard,
  onBoardView,
  onReviewProposal,
  onMascotChange,
  onUnauthorized,
}: {
  board: Board | null;
  page: ProductPage;
  openingBlocked: boolean;
  username: string;
  speechBinding?: SpeechBinding | null;
  onSpeaking: (active: boolean) => void;
  onSetup: () => void;
  config: MascotSettingsState;
  mascotName: string;
  replyAnchor: HTMLDivElement | null;
  onReloadBoard: () => void;
  onBoardView: (view: BoardView) => void;
  onReviewProposal: () => void;
  onMascotChange: (update: BoopFaceUpdate) => void;
  onUnauthorized: () => void;
}) {
  const onOverview = page === "board";
  const noticeId = useId();
  const controlsId = useId();
  const composer = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const { collapsed, choose } = useWorkspaceChatPreference(
    username,
    onUnauthorized,
  );
  const ready = collapsed !== null;
  // 独立滚动的列表只在末尾避开输入框，跟随多行草稿、附件和提示的实际高度。
  useLayoutEffect(() => {
    const form = composer.current;
    const host = form?.parentElement;
    if (!form || !host) return;
    const observer = new ResizeObserver(([entry]) => {
      host.style.setProperty(
        "--workspace-chat-height",
        entry.borderBoxSize[0].blockSize + "px",
      );
    });
    observer.observe(form, { box: "border-box" });
    return () => {
      observer.disconnect();
      host.style.removeProperty("--workspace-chat-height");
    };
  }, [ready]);
  const toggleLabel = `${collapsed ? "展开" : "收起"}询问${mascotName}`;
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [draft, setDraft] = useState("");
  const [chosenModel, setChosenModel] = useState<ChatModelBinding | null>(null);
  const [preferredEffort, setPreferredEffort] = useState<ReasoningEffort>();
  const [topic, setTopic] = useState<
    (PlanTopic & { replied?: boolean }) | null
  >(null);
  const firstSend = useRef<{ content: string; id: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [reply, setReply] = useState<ChatReply | null>(null);
  const [hasProposal, setHasProposal] = useState(false);
  const dismissReply = useCallback(() => setReply(null), []);
  const [error, setError] = useState("");
  const dictation = useChatDictation(setDraft, setError);
  const request = useRef<AbortController | null>(null);
  const message = draft.trim();
  const hasInput = !!message || files.length > 0;
  const models = useChatModels(
    config.available,
    config.settings && featureModel(config.settings, "board"),
    chosenModel,
    preferredEffort,
  );
  const { groups, selected, effortOverride } = models;
  const configError =
    config.providerLoadError || (!chosenModel && config.settingsLoadError);
  const loadingModel =
    !configError && (!config.providers || (!chosenModel && !config.settings));
  const setupModel =
    !loadingModel && !configError && !groups.length ? onSetup : undefined;
  const modelNotice =
    !loadingModel && !selected && !setupModel
      ? configError || "请选择聊天模型。"
      : "";
  const canSend = Boolean(
    hasInput &&
    !pending &&
    !dictation.listening &&
    !loadingModel &&
    !modelNotice,
  );
  const composing = Boolean(draft || files.length || dictation.listening);
  const { offer, dismiss: dismissOffer } = usePlanOpening({
    board,
    enabled: onOverview,
    blocked:
      openingBlocked ||
      !replyAnchor ||
      (!config.settings && !config.settingsLoadError) ||
      Boolean(topic || pending || reply !== null || error),
    username,
    personality: config.settings?.personality,
    personalityOverrides: config.settings?.personalityOverrides,
    mascotPersona: config.settings?.mascotPersona,
    smallTalkEnabled: config.smallTalkReady,
    composing,
  });
  const [speechError, setSpeechError] = useState("");
  const speech =
    onOverview && speechBinding
      ? offer?.text || (!pending && typeof reply === "string" ? reply : null)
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

  const stopDictation = useEffectEvent(() => {
    if (dictation.listening) dictation.stop();
  });
  useEffect(() => {
    if (collapsed) stopDictation();
  }, [collapsed]);

  const typing = hasInput && !pending && !collapsed;
  const thinking = pending && reply === "";
  const notice = error || ((hasInput || topic) && modelNotice);
  const status = dictation.listening
    ? "正在听写…"
    : hasInput && loadingModel
      ? "正在加载模型…"
      : "";

  useEffect(() => {
    onMascotChange({
      typing,
      waiting: thinking,
      listening: dictation.listening,
    });
  }, [typing, thinking, dictation.listening, onMascotChange]);

  useEffect(
    () => () => {
      request.current?.abort();
      onMascotChange({ typing: false, waiting: false, listening: false });
    },
    [onMascotChange],
  );

  function focusInput() {
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }

  async function send() {
    if (!canSend || request.current) return;
    if (!selected) return setupModel?.();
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
    setHasProposal(false);
    setReply("");
    const stream = createChatStream();
    try {
      const result = await sendAiChatMessage(
        {
          content: message,
          attachments: files.length ? files : undefined,
          space: "mascot",
          page,
          opening,
          requestId: opening ? firstSend.current?.id : undefined,
          ...selected,
          reasoningEffort: effortOverride,
        },
        controller.signal,
        (delta) => {
          if (controller.signal.aborted) return;
          if (stream.append(delta)) setReply(stream);
        },
      );
      if (controller.signal.aborted) return;
      if (result.createdPlanId || result.createdPlanTagId) onReloadBoard();
      if (result.boardView) onBoardView(result.boardView);
      if (activeTopic) {
        setTopic({ ...activeTopic, replied: true });
        firstSend.current = null;
      }
      setHasProposal(result.assistantMessage.proposal?.state === "pending");
      setDraft("");
      setFiles([]);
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

  if (!ready) return null;
  return (
    <form
      ref={composer}
      className="workspace-chat-input"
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
        {reply && (
          <MascotReplyBubble
            key="reply"
            name={mascotName}
            text={reply}
            pending={pending}
            speechError={speechError}
            onDismiss={dismissReply}
          >
            {hasProposal && (
              <Button size="sm" type="button" onClick={onReviewProposal}>
                查看待确认操作
              </Button>
            )}
          </MascotReplyBubble>
        )}
      </MascotReplyPortal>
      {topic && onOverview && (
        <div
          className="workspace-chat-notice workspace-chat-topic"
          hidden={collapsed}
        >
          <span>正在聊「{topic.title}」</span>
          <Button variant="ghost" type="button" onClick={leaveTopic}>
            退出话题
          </Button>
        </div>
      )}
      {notice ? (
        <p
          className="workspace-chat-notice"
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
          className="workspace-chat-notice"
          hidden={collapsed}
          id={noticeId}
          role="status"
        >
          {status}
        </p>
      ) : null}
      <div className="chat-bar workspace-chat-bar">
        <ChatMessageInput
          ref={input}
          id={controlsId}
          inert={collapsed}
          label={`给${mascotName}的消息`}
          describedBy={notice || status ? noticeId : undefined}
          placeholder={
            pending ? "" : files.length ? "提问" : `询问${mascotName}`
          }
          // Keep the draft available for retry while the submitted text leaves the field.
          value={pending ? "" : draft}
          files={pending ? [] : files}
          onError={setError}
          onFiles={(next) => {
            firstSend.current = null;
            setFiles(next);
          }}
          readOnly={pending}
          onChange={(text) => {
            setDraft(text);
            setError("");
          }}
          dictation={dictation}
        >
          <ChatModelSelect
            models={models}
            onEffortChange={setPreferredEffort}
            disabled={pending}
            loading={loadingModel}
            onSetup={setupModel}
            onChange={(binding) => {
              setChosenModel(
                binding.providerId === models.defaultModel?.providerId &&
                  binding.model === models.defaultModel.model
                  ? null
                  : binding,
              );
              setError("");
            }}
          />
          {hasInput && !pending && !dictation.listening && (
            <Button
              variant="ghost"
              type="submit"
              className="workspace-chat-send"
              aria-label="发送消息"
              disabled={!canSend}
            >
              发送
            </Button>
          )}
        </ChatMessageInput>
        <Button
          variant="ghost"
          type="button"
          className="workspace-chat-toggle"
          aria-controls={controlsId}
          aria-expanded={!collapsed}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={() => {
            choose(!collapsed);
            if (collapsed) focusInput();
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
