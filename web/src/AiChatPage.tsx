import type { ReplyThought } from "../../shared/trajectory";
import WorkspaceContent from "./WorkspaceContent";
import type { ChatFile } from "../../shared/chatAttachments.mts";
import { useChatFiles } from "./chatFiles/ChatFiles";
import { ChatTurnNavigator } from "./ChatTurnNavigator";
import { ChatAttachments } from "./ChatAttachments";
import { beijingDate } from "../../shared/planDates.mts";
import type { BoopFaceSkin } from "boopface";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
  useMessageScrollerScrollable,
} from "@/components/ui/message-scroller";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createTraceStream, type TraceStream } from "./trajectory/stream";
import { Spinner } from "@/components/ui/spinner";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  lazy,
  useEffect,
  useCallback,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ArrowUp,
  CircleAlert,
  Pencil,
  RotateCcw,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  Mic,
  PanelLeft,
  Smile,
  Square,
  SquarePen,
  X,
} from "lucide-react";
import type {
  AiChatMessage,
  BoardView,
  AiChatSessionDetail,
  AiChatSessionPatch,
  AiChatSessionSummary,
  AiChatSpace,
  MascotConversation,
  ReasoningEffort,
  ScheduledChatRun,
} from "../../shared/contracts";
import {
  ApiError,
  cancelAiChatSend,
  decidePlanProposal,
  deleteAiChatSession,
  getAiChatSession,
  getMascotConversation,
  sendAiChatMessage,
  updateAiChatSession,
} from "./api";
import { chatRoleOptions } from "./aiChatRoles";
import PlanProposalCard from "./PlanProposalCard";
import { revealText } from "./ChatMarkdown";
import { ReplyContent } from "./ChatToolSummary";
import ChatHistoryActions from "./ChatHistoryActions";
import ChatSidebar from "./ChatSidebar";
import SidebarTopAction from "./SidebarTopAction";
import WorkspaceBreadcrumb from "./WorkspaceBreadcrumb";
import type { ChatMoreTab } from "./ChatMorePanel";
import { DeferredSection, LoadFailure } from "./LazySection";
import PageLoading from "./PageLoading";
import { ChatMessageInput } from "./ChatMessageInput";
import ChatModelSelect from "./ChatModelSelect";
import { ChatContextMeter, TurnUsage } from "./ChatUsage";
import MascotChatProfile from "./MascotChatProfile";
import { useChatModels } from "./aiChatModels";
import {
  createChatStream,
  type ChatReply,
  type ReplyFrame,
} from "./chatStream";
import type { BoopFaceUpdate } from "./interactions";
import { useChatDictation } from "./useChatDictation";
import {
  saveChatSnapshot,
  takeChatSnapshot,
  streamChat,
  type ChatSnapshot,
} from "./chatRecovery";
import { useChatHistory } from "./useChatHistory";
import { useChatReply } from "./useChatReply";
import type { MascotSettingsState } from "./useMascotSettings";
import "./ai-chat.css";

const DiaryPage = lazy(() => import("./DiaryPage"));
const ChatMorePanel = lazy(() => import("./ChatMorePanel"));
const TrajectoryView = lazy(() => import("./trajectory/TrajectoryView"));

type HistoryAction =
  | { id: string; kind: "rename"; title: string }
  | { id: string; kind: "pin" | "delete" };

type ChatSection = "chat" | "mascot" | "diary" | "assistant-config" | "more";

export type ChatDestination =
  | { section: "chat" | "mascot" }
  | { section: "schedule"; taskId: string }
  | { section: "assistant-config"; voiceProviderId: string };

type FailedTurn = {
  snapshot?: ChatSnapshot;
  id: string;
  content: string;
  files: ChatFile[];
  reply: string;
  error: string;
  thinking?: AiChatMessage["thinking"];
  toolCalls?: AiChatMessage["toolCalls"];
};

const emptyConversation = {
  detail: null as AiChatSessionDetail | null,
  options: {} as AiChatSessionPatch,
  preferredEffort: undefined as ReasoningEffort | undefined,
  runMessageId: undefined as string | undefined,
  draft: "",
  files: [] as ChatFile[],
  failed: undefined as FailedTurn | undefined,
  notice: "",
};

function RunPosition({ messageId }: { messageId: string }) {
  const { scrollToMessage } = useMessageScroller();
  useLayoutEffect(() => {
    // Offscreen items get their actual height only after the jump.
    const position = () =>
      scrollToMessage(messageId, {
        align: "start",
        behavior: "instant",
        scrollMargin: 20,
      });
    let frame = requestAnimationFrame(() => {
      position();
      frame = requestAnimationFrame(position);
    });
    return () => cancelAnimationFrame(frame);
  }, [messageId, scrollToMessage]);
  return null;
}

// Removing a cancelled turn leaves its reserved space behind. Clear it when
// the reader is at the end, without pulling them away from earlier messages.
function InterruptedTurn() {
  const { scrollToEnd } = useMessageScroller();
  const { end: canScrollDown } = useMessageScrollerScrollable();
  useLayoutEffect(() => {
    if (!canScrollDown) scrollToEnd();
  }, [canScrollDown, scrollToEnd]);
  return null;
}

// Measure each stream independently so a new reply line never replays the
// growth of the thinking panel above it.
function useLineGrowth(additions?: ReplyFrame["additions"]) {
  const body = useRef<HTMLDivElement>(null);
  const previousHeight = useRef(0);
  useLayoutEffect(() => {
    const element = body.current;
    if (!element || !additions) {
      previousHeight.current = 0;
      return;
    }
    const height = element.offsetHeight;
    const previous = previousHeight.current;
    if (additions.length && previous && height > previous) {
      element.animate(
        { marginBottom: [previous - height + "px", "0px"] },
        { duration: 160, easing: "ease-out", composite: "add" },
      );
    }
    previousHeight.current = height;
  }, [additions]);
  return body;
}

const noSubscription = () => () => {};
const noCalls = () => undefined;

function ChatProgress({
  trace,
  startedAt,
  stopping,
}: {
  trace: TraceStream;
  startedAt: number;
  stopping: boolean;
}) {
  const activity = useSyncExternalStore(trace.subscribe, trace.activity);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const tick = () =>
      setElapsed(Math.floor((performance.now() - startedAt) / 1000));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  return (
    <div className="ai-chat-notice ai-chat-progress">
      <Spinner aria-hidden="true" />
      <span className="truncate" role="status">
        {stopping ? "正在停止" : activity || "正在完成请求"}
      </span>
      <span className="shrink-0 tabular-nums" role="timer">
        已用 {elapsed >= 60 && Math.floor(elapsed / 60) + " 分 "}
        {elapsed % 60} 秒
      </span>
    </div>
  );
}

function ThinkingStep({
  step,
  trace,
  viewport,
}: {
  step: ReplyThought;
  trace?: TraceStream;
  viewport: RefObject<HTMLDivElement | null>;
}) {
  const [expanded, setExpanded] = useState<boolean>();
  const open = expanded ?? !!step.active;
  const live = useMemo(
    () => (step.active ? trace?.thinking(step.id) : undefined),
    [trace, step.active, step.id],
  );
  const thought = useChatReply(live ?? step.text, open);
  const thoughtBody = useLineGrowth(open ? thought.additions : undefined);
  const { scrollToEnd } = useMessageScroller();
  const followThinking = !!live && open && !!thought.text;
  const panel = useRef<HTMLDivElement>(null);
  const atThinkingEnd = useRef(true);

  useLayoutEffect(() => {
    if (!followThinking) {
      atThinkingEnd.current = true;
      return;
    }
    const body = thoughtBody.current;
    if (body && atThinkingEnd.current) body.scrollTop = body.scrollHeight;
  }, [followThinking, thought.text, thoughtBody]);

  // Follow each step of the line animation before paint, but leave readers
  // who scrolled up in place.
  useLayoutEffect(() => {
    const view = viewport.current;
    const element = panel.current;
    if (!view || !element || !followThinking) return;
    let previous = element.offsetHeight;
    const observer = new ResizeObserver(() => {
      const height = element.offsetHeight;
      const growth = height - previous;
      previous = height;
      if (growth <= 0) return;
      const gap = view.scrollHeight - view.scrollTop - view.clientHeight;
      if (gap > 0 && gap <= growth + 1) scrollToEnd({ behavior: "instant" });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [followThinking, viewport, scrollToEnd]);

  return (
    <Collapsible
      className="ai-chat-thinking"
      open={open}
      onOpenChange={setExpanded}
    >
      <CollapsibleTrigger>
        思考过程
        <ChevronRight aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent ref={panel}>
        <div
          ref={thoughtBody}
          onScroll={({ currentTarget: body }) => {
            atThinkingEnd.current =
              body.scrollHeight - body.scrollTop - body.clientHeight <= 2;
          }}
        >
          {revealText(thought.text, thought.additions)}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function AssistantReply({
  viewport,
  reply,
  trace,
  thinking,
  toolCalls,
  children,
}: {
  viewport: RefObject<HTMLDivElement | null>;
  reply: ChatReply;
  trace?: TraceStream;
  thinking?: AiChatMessage["thinking"];
  toolCalls?: AiChatMessage["toolCalls"];
  children?: ReactNode;
}) {
  const frame = useChatReply(reply);
  const liveCalls = useSyncExternalStore(
    trace?.subscribe ?? noSubscription,
    trace?.toolCalls ?? noCalls,
    noCalls,
  );
  const calls = toolCalls ?? liveCalls;
  const liveThoughts = useSyncExternalStore(
    trace?.subscribe ?? noSubscription,
    trace?.thoughts ?? noCalls,
    noCalls,
  );
  const thoughts = thinking ?? liveThoughts;
  const renderThought = useCallback(
    (step: ReplyThought) => (
      <ThinkingStep
        key={step.id}
        step={step}
        viewport={viewport}
        trace={trace}
      />
    ),
    [viewport, trace],
  );
  const replyBody = useLineGrowth(frame.additions);
  return (
    <Message
      aria-label="助手回复"
      aria-busy={frame.streaming}
      className={frame.additions?.length ? "overflow-clip" : undefined}
    >
      <MessageContent className="self-start">
        {(frame.text || calls || thoughts || (frame.streaming && !trace)) && (
          <Bubble variant="ghost" className="w-full">
            <BubbleContent
              ref={replyBody}
              className="flex w-full flex-col gap-2.5"
            >
              {frame.text || calls || thoughts ? (
                <ReplyContent
                  {...frame}
                  calls={calls}
                  thoughts={thoughts}
                  renderThought={renderThought}
                />
              ) : (
                <p className="ai-chat-wait" role="status">
                  <Spinner /> 正在生成回复…
                </p>
              )}
            </BubbleContent>
          </Bubble>
        )}
        {!frame.streaming && children}
      </MessageContent>
    </Message>
  );
}

export default function AiChatPage({
  username,
  config,
  mascotName,
  mascotSkin,
  assistantSettings,
  destination,
  onDestinationOpened,
  onReloadBoard,
  onBoardView,
  onOpenOverview,
  onOpenProviders,
  onMascotChange,
  onUnauthorized,
}: {
  username: string;
  config: MascotSettingsState;
  mascotName: string;
  mascotSkin: BoopFaceSkin | null;
  assistantSettings: (
    voiceProviderId: string | undefined,
    onManageRoles: () => void,
  ) => ReactNode;
  destination: ChatDestination | null;
  onDestinationOpened: () => void;
  onReloadBoard: () => void;
  onBoardView: (view: BoardView) => void;
  onOpenOverview: () => void;
  onOpenProviders: () => void;
  onMascotChange: (update: BoopFaceUpdate) => void;
  onUnauthorized: () => void;
}) {
  const historyId = useId();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [section, setSection] = useState<ChatSection>("chat");
  const [trace, setTrace] = useState(createTraceStream);
  const [traceOpen, setTraceOpen] = useState(false);
  const [traceVisited, setTraceVisited] = useState(false);
  const composer = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const traceVisible = section === "chat" && traceOpen;
  function resetTrace() {
    setTrace(createTraceStream());
    setTraceOpen(false);
    setTraceVisited(false);
  }
  useLayoutEffect(() => {
    const el = composer.current;
    if (!traceVisible || !el) return;
    const measure = () =>
      el.parentElement!.style.setProperty(
        "--dsh-composer-height",
        el.offsetHeight + "px",
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [traceVisible]);
  const [moreTab, setMoreTab] = useState<ChatMoreTab>();
  const [viewingMascotRoles, setViewingMascotRoles] = useState(false);
  const [scheduledTaskId, setScheduledTaskId] = useState<string>();
  const [scheduleRevision, setScheduleRevision] = useState(0);
  const [roleSpace, setRoleSpace] = useState<AiChatSpace>("chat");
  const [voiceProviderId, setVoiceProviderId] = useState<string>();
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [diaryOpened, setDiaryOpened] = useState(false);
  const inConversation = section === "chat" || section === "mascot";
  const space = section === "mascot" ? "mascot" : "chat";
  const showDiary = section === "diary";
  const { roles, roleLoadError } = config;
  const chatHistory = useChatHistory("chat", onUnauthorized);
  const [mascotConversation, setMascotConversation] =
    useState<MascotConversation>();
  const [mascotLoadError, setMascotLoadError] = useState("");
  const [mascotReload, setMascotReload] = useState(0);
  const [conversations, setConversations] = useState({
    chat: emptyConversation,
    mascot: emptyConversation,
  });
  const {
    detail,
    options: newOptions,
    preferredEffort,
    draft,
    files,
    failed,
    notice,
  } = conversations[space];
  const [chatLoadingId, setChatLoadingId] = useState<string | null>(null);
  const currentId = chatLoadingId ?? conversations.chat.detail?.session.id;
  const loadingId = space === "chat" ? chatLoadingId : null;
  const [pendingSend, setPendingSend] = useState<{
    space: AiChatSpace;
    content: string;
    files: ChatFile[];
    id: string;
    input: ChatSnapshot["input"];
    restoring?: ChatSnapshot;
    startedAt: number;
    reply: ReturnType<typeof createChatStream>;
  } | null>(null);
  const pending = pendingSend?.space === space ? pendingSend : null;
  const turn = pending ?? failed;
  const waitingForMascot = pendingSend?.space === "mascot";
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState("");
  const [historyAction, setHistoryAction] = useState<HistoryAction | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState("");
  const sendRequest = useRef<{
    id: string;
    controller: AbortController;
  } | null>(null);
  const selection = useRef(0);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const composerBeforeSend = useRef<DOMRect | null>(null);
  const dictation = useChatDictation(
    (update) => {
      setConversations((current) => ({
        ...current,
        [space]: {
          ...current[space],
          draft: update(current[space].draft),
          notice: "",
        },
      }));
    },
    setError,
    section,
  );
  const session = detail?.session;
  const options = session ?? newOptions;
  const draftPersona = roles?.find(
    ({ id, enabled }) => enabled && id === newOptions.persona,
  )?.id;
  const persona =
    space === "mascot"
      ? mascotConversation?.persona
      : (session?.persona ?? draftPersona ?? config.settings?.persona);
  const includeContext = options.includeContext ?? true;
  const busy = Boolean(pendingSend || chatLoadingId || saving || stopping);
  const micLabel = dictation.listening ? "结束听写" : "中文听写";
  const isEmpty =
    !traceVisible && space === "chat" && !detail && !turn && !loadingId;
  const messages =
    (space === "mascot" ? mascotConversation?.messages : detail?.messages) ??
    [];
  const chatFiles = useChatFiles(messages, onUnauthorized);
  const explicitBinding =
    session || (newOptions.providerId ? newOptions : null);
  const models = useChatModels(
    config.available,
    config.settings,
    explicitBinding,
    preferredEffort,
  );
  const { options: modelOptions, selected, effortOverride } = models;
  const hasInput = !!draft.trim() || files.length > 0;
  const canSend = Boolean(selected && !busy && !dictation.listening);
  const modelLoadError =
    config.providerLoadError || (!explicitBinding && config.settingsLoadError);
  const modelsLoading =
    !modelLoadError &&
    (config.providers === null || (!explicitBinding && !config.settings));

  useLayoutEffect(() => {
    const from = composerBeforeSend.current;
    composerBeforeSend.current = null;
    const form = textarea.current?.form;
    if (!from || !form || isEmpty || section !== "chat") return;

    // The composer is bottom-aligned. Resize the box without scaling its controls.
    const to = form.getBoundingClientRect();
    const animation = form.animate(
      {
        translate: [
          `${from.left - to.left}px ${from.bottom - to.bottom}px`,
          "0 0",
        ],
        width: [`${from.width}px`, `${to.width}px`],
        height: [`${from.height}px`, `${to.height}px`],
      },
      { duration: 320, easing: "cubic-bezier(0.32, 0, 0.16, 1)" },
    );
    return () => animation.cancel();
  }, [isEmpty, section]);

  useEffect(
    () => () => {
      selection.current++;
      const request = sendRequest.current;
      sendRequest.current = null;
      request?.controller.abort();
      onMascotChange({ typing: false, waiting: false, listening: false });
    },
    [onMascotChange],
  );

  useEffect(() => {
    if (!destination) return;
    if (destination.section === "schedule") {
      setScheduledTaskId(destination.taskId);
      setScheduleRevision((n) => n + 1);
      setMoreTab("schedule");
    } else if (destination.section !== "chat") setAssistantOpen(true);
    setVoiceProviderId(
      destination.section === "assistant-config"
        ? destination.voiceProviderId
        : undefined,
    );
    setSection(
      destination.section === "schedule" ? "more" : destination.section,
    );
    setDrawerOpen(false);
    onDestinationOpened();
  }, [destination, onDestinationOpened]);

  // Toggling the default role can change which role the Worker assigns to the mascot.
  const defaultRoleEnabled = roles?.find(
    ({ id }) => id === config.settings?.persona,
  )?.enabled;
  const needsMascotConversation =
    section === "mascot" ||
    (viewingMascotRoles && !config.settings?.mascotPersona);
  useEffect(() => {
    if (!needsMascotConversation || waitingForMascot) return;
    let day = beijingDate();
    let load: AbortController | undefined;
    function refresh() {
      const current = beijingDate();
      if (current !== day) {
        day = current;
        setMascotConversation(undefined);
      }
      load?.abort();
      const request = new AbortController();
      load = request;
      setMascotLoadError("");
      void getMascotConversation(request.signal)
        .then((conversation) => {
          if (!request.signal.aborted) setMascotConversation(conversation);
        })
        .catch((cause: Error) => {
          if (request.signal.aborted) return;
          if (cause instanceof ApiError && cause.status === 401)
            onUnauthorized();
          else setMascotLoadError(cause.message);
        });
    }
    refresh();
    const timer = window.setInterval(() => {
      if (day !== beijingDate()) refresh();
    }, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      load?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [
    config.settings?.mascotPersona,
    defaultRoleEnabled,
    mascotReload,
    needsMascotConversation,
    onUnauthorized,
    waitingForMascot,
  ]);

  useEffect(() => {
    onMascotChange({
      typing: inConversation && Boolean(draft.trim()) && !pending && !loadingId,
      waiting: Boolean(pendingSend),
      listening: inConversation && dictation.listening,
    });
  }, [
    draft,
    pending,
    pendingSend,
    loadingId,
    onMascotChange,
    inConversation,
    dictation.listening,
  ]);

  function patchConversation(
    patch: Partial<typeof emptyConversation>,
    target: AiChatSpace = space,
  ) {
    setConversations((current) => ({
      ...current,
      [target]: { ...current[target], ...patch },
    }));
  }

  function openSection(next: ChatSection) {
    if (next === "more" && section !== "more") {
      setRoleSpace(section === "chat" ? "chat" : "mascot");
      setMoreTab((current) => current ?? "mcp");
    }
    setSection(next);
    if (next !== "assistant-config") setVoiceProviderId(undefined);
    setDrawerOpen(false);
    if (next === "diary") setDiaryOpened(true);
  }

  function openRoleCatalog() {
    setMoreTab("roles");
    openSection("more");
  }

  function report(cause: unknown, show: (message: string) => void = setError) {
    if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
    else show((cause as Error).message);
  }

  function applySession(saved: AiChatSessionSummary) {
    chatHistory.save(saved);
    setConversations((current) => {
      const conversation = current[saved.space];
      if (conversation.detail?.session.id !== saved.id) return current;
      return {
        ...current,
        [saved.space]: {
          ...conversation,
          detail: { ...conversation.detail, session: saved },
        },
      };
    });
  }

  function clearComposer() {
    resetTrace();
    dictation.cancel();
    setError("");
    setCopied("");
    setHistoryAction(null);
  }

  function continueInChat() {
    if (busy) return;
    if (!messages.length) return;
    let firstMessage = messages.length - 1;
    while (firstMessage > 0 && messages[firstMessage].role !== "user")
      firstMessage--;
    const lastTurn = messages.slice(
      messages[firstMessage].role === "user" ? firstMessage : -1,
    );
    const excerpt = lastTurn
      .map(
        ({ role, content }) =>
          `${role === "user" ? "我" : mascotName}：${content}`,
      )
      .join("\n\n");
    const context = `接着聊我和${mascotName}今天讨论的内容：\n${excerpt}`;
    const existingDraft = conversations.chat.draft;
    const nextDraft = existingDraft
      ? `${existingDraft}\n\n${context}`
      : context;
    if ([...nextDraft].length > 4000) {
      setError(
        "带入的内容和已有草稿超过 4000 字。可以复制需要的片段到 AI 聊天。",
      );
      return;
    }
    patchConversation(
      {
        ...emptyConversation,
        files: conversations.chat.files,
        draft: nextDraft,
      },
      "chat",
    );
    clearComposer();
    openSection("chat");
  }

  function newChat() {
    selection.current++;
    setChatLoadingId(null);
    patchConversation(emptyConversation, "chat");
    clearComposer();
    openSection("chat");
  }

  async function openSession(id: string, run?: ScheduledChatRun) {
    openSection("chat");
    const same = id === conversations.chat.detail?.session.id;
    if (same && !run && !chatLoadingId && section === "chat") return;
    const request = ++selection.current;
    setChatLoadingId(id);
    clearComposer();
    try {
      const loaded = await getAiChatSession(id);
      if (request !== selection.current) return;
      chatHistory.save(loaded.session);
      const replyIndex = run
        ? loaded.messages.findIndex((message) => message.id === run.id)
        : -1;
      patchConversation(
        {
          ...(same ? conversations.chat : emptyConversation),
          detail: loaded,
          runMessageId:
            replyIndex > 0 ? loaded.messages[replyIndex - 1].id : undefined,
          preferredEffort:
            run && loaded.session.model === run.model
              ? (run.reasoningEffort ?? undefined)
              : same
                ? conversations.chat.preferredEffort
                : undefined,
        },
        "chat",
      );
    } catch (cause) {
      if (request === selection.current) report(cause);
    } finally {
      if (request === selection.current) setChatLoadingId(null);
    }
  }

  async function saveSession(id: string, patch: AiChatSessionPatch) {
    setSaving(true);
    setError("");
    try {
      applySession(await updateAiChatSession(id, patch));
      setHistoryAction(null);
    } catch (cause) {
      report(cause);
    } finally {
      setSaving(false);
    }
  }

  function changeOptions(patch: AiChatSessionPatch) {
    if (session) void saveSession(session.id, patch);
    else patchConversation({ options: { ...newOptions, ...patch } });
  }

  async function removeSession(id: string) {
    setSaving(true);
    setError("");
    try {
      await deleteAiChatSession(id);
      chatHistory.remove(id);
      setScheduleRevision((n) => n + 1);
      setHistoryAction(null);
      if (conversations.chat.detail?.session.id === id) {
        resetTrace();
        if (space === "chat") dictation.cancel();
        patchConversation(emptyConversation, "chat");
      }
    } catch (cause) {
      report(cause);
    } finally {
      setSaving(false);
    }
  }

  async function send(content = draft.trim(), attachments = files) {
    if ((!content && !attachments.length) || !canSend || sendRequest.current)
      return;
    if ([...content].length > 4000) {
      setError("消息需为 1–4000 字");
      return;
    }
    await deliver({
      sessionId: space === "chat" ? session?.id : undefined,
      space,
      requestId: Array.from(
        crypto.getRandomValues(new Uint8Array(16)),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join(""),
      content,
      attachments: attachments.length ? attachments : undefined,
      persona: space === "chat" && !session ? draftPersona : undefined,
      includeContext,
      ...selected,
      reasoningEffort: effortOverride,
    });
  }

  const checkpoint = useEffectEvent(() => {
    if (pendingSend?.space === "chat") {
      saveChatSnapshot(
        username,
        pendingSend.restoring ?? {
          input: pendingSend.input,
          startedAt: performance.timeOrigin + pendingSend.startedAt,
          hadFiles: !!pendingSend.files.length,
          reply: pendingSend.reply.snapshot(),
          toolCalls: trace.toolCalls(),
        },
      );
    } else if (conversations.chat.failed?.snapshot) {
      saveChatSnapshot(username, conversations.chat.failed.snapshot);
    }
  });
  const restore = useEffectEvent(() => {
    if (space !== "chat" || sendRequest.current) return;
    const snapshot = takeChatSnapshot(username);
    if (!snapshot) return;
    const { providerId, model, persona, includeContext, reasoningEffort } =
      snapshot.input;
    patchConversation(
      {
        options: { providerId, model, persona, includeContext },
        preferredEffort: reasoningEffort,
      },
      "chat",
    );
    void deliver(snapshot.input, snapshot);
  });
  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) restore();
    });
    window.addEventListener("pagehide", checkpoint);
    return () => {
      mounted = false;
      window.removeEventListener("pagehide", checkpoint);
    };
  }, [username]);

  async function deliver(
    input: ChatSnapshot["input"],
    snapshot?: ChatSnapshot,
  ) {
    const { content } = input;
    let attachments = input.attachments ?? [];
    let restoring = snapshot;
    let previous = messages;
    const request = { id: input.requestId, controller: new AbortController() };
    sendRequest.current = request;
    setCopied("");
    if (
      isEmpty &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      composerBeforeSend.current =
        textarea.current?.form?.getBoundingClientRect() ?? null;
    }
    setError("");
    patchConversation({
      draft: "",
      files: [],
      notice: "",
      failed: undefined,
      runMessageId: undefined,
    });
    if (space === "chat") trace.start(request.id, content);
    const reply = createChatStream();
    setPendingSend({
      space,
      content,
      files: attachments,
      id: request.id,
      reply,
      input,
      restoring,
      startedAt: snapshot
        ? snapshot.startedAt - performance.timeOrigin
        : performance.now(),
    });
    try {
      if (snapshot && input.sessionId) {
        const loaded = await getAiChatSession(input.sessionId);
        if (sendRequest.current !== request) return;
        patchConversation({ detail: loaded });
        previous = loaded.messages;
        if (previous.some((m) => m.id === request.id)) {
          trace.finish(request.id, "complete");
          return;
        }
      }
      const result =
        space === "chat"
          ? await streamChat(
              input,
              request.controller.signal,
              (text) => {
                reply.append(text);
                trace.append(text);
              },
              trace.receive,
              snapshot
                ? (files) => {
                    restoring = undefined;
                    attachments = files;
                    setPendingSend((pending) =>
                      pending?.id === request.id
                        ? { ...pending, files, restoring: undefined }
                        : pending,
                    );
                  }
                : undefined,
            )
          : await sendAiChatMessage(
              input,
              request.controller.signal,
              reply.append,
            );
      if (sendRequest.current !== request) return;
      if (result.createdPlanId || result.createdPlanTagId) onReloadBoard();
      if (result.boardView) onBoardView(result.boardView);
      trace.finish(request.id, "complete");
      const turn = [result.userMessage, result.assistantMessage];
      const nextMessages = [
        ...previous.map((m): AiChatMessage =>
          m.proposal?.state === "pending"
            ? { ...m, proposal: { ...m.proposal, state: "superseded" } }
            : m,
        ),
        ...turn,
      ];
      if (space === "chat") {
        applySession(result.session);
        patchConversation({
          detail: {
            session: result.session,
            messages: nextMessages,
          },
        });
      } else {
        // Keep the completed turn visible while the daily conversation refreshes.
        const date = beijingDate(new Date(result.userMessage.createdAt));
        setMascotConversation({
          date,
          persona: result.session.persona,
          messages: mascotConversation?.date === date ? nextMessages : turn,
        });
      }
      onMascotChange({ waiting: false, action: "affirm" });
    } catch (cause) {
      if (sendRequest.current !== request) return;
      trace.finish(
        request.id,
        cause instanceof ApiError && cause.status === 499
          ? "interrupted"
          : "failed",
      );
      if (cause instanceof ApiError && cause.status === 499) {
        patchConversation({
          draft: content,
          files: attachments,
          notice: "已停止生成",
        });
      } else {
        report(cause, (error) =>
          patchConversation({
            failed: {
              id: request.id,
              content,
              files: attachments,
              error: restoring?.hadFiles
                ? error + " 请编辑问题并重新添加附件。"
                : error,
              reply: restoring?.reply ?? reply.snapshot(),
              ...(restoring
                ? {
                    snapshot: restoring,
                    toolCalls: restoring.toolCalls?.map((call) =>
                      call.state === "running"
                        ? { ...call, state: "interrupted" }
                        : call,
                    ),
                  }
                : space === "chat" && trace.failedReply(request.id)),
            },
          }),
        );
        onMascotChange({ waiting: false, action: "failure" });
      }
    } finally {
      if (sendRequest.current === request) {
        sendRequest.current = null;
        setPendingSend(null);
        setStopping(false);
      }
    }
  }

  async function stop() {
    const request = sendRequest.current;
    if (!request || !pending || stopping) return;
    setStopping(true);
    setError("");
    try {
      const outcome = await cancelAiChatSend(request.id);
      if (sendRequest.current !== request || outcome === "completed") return;
      sendRequest.current = null;
      request.controller.abort();
      trace.finish(request.id, "interrupted");
      patchConversation({
        draft: pending.content,
        files: pending.files,
        notice: "已停止生成",
      });
      setPendingSend(null);
      setStopping(false);
    } catch (cause) {
      if (sendRequest.current !== request) return;
      setStopping(false);
      report(cause, (message) => setError("停止生成失败 · " + message));
    }
  }

  // Draft changes should not rebuild every message and attachment.
  const thread = useMemo(
    () =>
      turn
        ? [
            ...messages,
            { role: "user" as const, id: "pending", content: turn.content },
            {
              role: "assistant" as const,
              id: turn.id,
              content: turn.reply,
            },
          ]
        : messages,
    [messages, turn],
  );

  async function decide(id: string, decision: "apply" | "cancel") {
    setSaving(true);
    setError("");
    try {
      const proposal = await decidePlanProposal(id, decision);
      const update = (m: AiChatMessage) =>
        m.id === id ? { ...m, proposal } : m;
      if (space === "chat" && detail) {
        patchConversation({
          detail: { ...detail, messages: detail.messages.map(update) },
        });
      } else
        setMascotConversation(
          (current) =>
            current && {
              ...current,
              messages: current.messages.map(update),
            },
        );
      if (proposal.state === "applied") onReloadBoard();
    } catch (cause) {
      report(cause);
      if (space === "mascot") setMascotReload((n) => n + 1);
    } finally {
      setSaving(false);
    }
  }

  const threadItems = useMemo(() => {
    async function copy({
      id,
      content,
    }: Pick<AiChatMessage, "id" | "content">) {
      try {
        await navigator.clipboard.writeText(content);
        setCopied(id);
      } catch {
        setError("复制失败，请选中文字手动复制");
      }
    }

    function copyButton(
      message: Pick<AiChatMessage, "id" | "role" | "content">,
    ) {
      const done = copied === message.id;
      const label = done
        ? "已复制"
        : message.role === "user"
          ? "复制消息"
          : "复制回复";
      return (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          title={label}
          onClick={() => void copy(message)}
        >
          {done ? <Check /> : <Copy />}
        </Button>
      );
    }

    // The failed reply owns live retry/edit controls below the memoized history.
    const rows = failed ? thread.slice(0, -1) : thread;
    return rows.map((message, index) => (
      <MessageScrollerItem
        key={message.role === "user" ? `user-${index}` : message.id}
        messageId={message.id}
        scrollAnchor={message.role === "user"}
      >
        {message.role === "user" ? (
          <Message align="end">
            <MessageContent>
              {"attachments" in message && message.attachments && (
                <ChatAttachments
                  files={message.attachments}
                  sessionId={session?.id ?? "mascot"}
                />
              )}
              {message.id === "pending" && turn && turn.files.length > 0 && (
                <ChatAttachments
                  pending={failed ? "failed" : true}
                  files={turn.files}
                />
              )}
              {message.content && (
                <>
                  <Bubble align="end" variant="muted">
                    <BubbleContent className="whitespace-pre-wrap">
                      {message.content}
                    </BubbleContent>
                  </Bubble>
                  <MessageFooter className="px-0">
                    {copyButton(message)}
                  </MessageFooter>
                </>
              )}
            </MessageContent>
          </Message>
        ) : (
          <AssistantReply
            viewport={viewport}
            reply={message.content}
            thinking={"model" in message ? message.thinking : undefined}
            toolCalls={"model" in message ? message.toolCalls : undefined}
            trace={
              space === "chat" && !("model" in message) ? trace : undefined
            }
          >
            {"proposal" in message && message.proposal && (
              <PlanProposalCard
                proposal={message.proposal}
                disabled={busy}
                onRevise={() => {
                  setConversations((current) => ({
                    ...current,
                    [space]: {
                      ...current[space],
                      draft:
                        current[space].draft ||
                        (message.proposal?.kind === "board"
                          ? "请调整刚才的计划总览操作，"
                          : "请调整刚才的改期草案，"),
                    },
                  }));
                  textarea.current?.focus();
                }}
                onDecide={(decision) => void decide(message.id, decision)}
              />
            )}
            {"model" in message && (
              <MessageFooter>
                {copyButton(message)}
                <span className="truncate">{message.model}</span>
                {message.usage && <TurnUsage usage={message.usage} />}
              </MessageFooter>
            )}
          </AssistantReply>
        )}
      </MessageScrollerItem>
    ));
  }, [thread, turn, failed, session?.id, space, trace, copied, busy]);

  const modelPicker = {
    models,
    disabled: busy,
    loading: modelsLoading,
    onChange: changeOptions,
    onEffortChange: (preferredEffort?: ReasoningEffort) =>
      patchConversation({ preferredEffort }),
  };
  const roleOptions = chatRoleOptions(roles ?? [], persona);
  const role = roleOptions.find(({ value }) => value === persona);
  const roleLabel =
    role?.label ?? (roleLoadError ? "角色读取失败" : "默认身份");
  const chatOptions = space === "chat" && (
    <>
      <DropdownMenuGroup>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={!roles} aria-label="输入栏助手角色">
            助手角色
            <span className="max-w-28 truncate">{roleLabel}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-w-[calc(100vw-1.5rem)]">
            <DropdownMenuGroup>
              <DropdownMenuRadioGroup
                value={persona ?? ""}
                onValueChange={(value) => changeOptions({ persona: value })}
              >
                {roleOptions.map(({ value, label, disabled }) => (
                  <DropdownMenuRadioItem
                    key={value}
                    value={value}
                    disabled={disabled}
                    closeOnClick
                  >
                    {label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuItem onClick={openRoleCatalog}>
                管理角色…
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuCheckboxItem
          checked={includeContext}
          closeOnClick
          onCheckedChange={(checked) =>
            changeOptions({ includeContext: checked })
          }
        >
          结合我的计划与戒烟情况
        </DropdownMenuCheckboxItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
    </>
  );

  function renderHistory() {
    const history = chatHistory;
    const active = section === "chat";
    return (
      <CollapsibleContent className="ai-chat-history-list" keepMounted>
        {!history.loading &&
          !history.error &&
          history.sessions.length === 0 && <p>暂无历史对话</p>}
        {history.sessions.map(({ id, title, pinned }) => (
          <div key={id} className="ai-chat-history-item">
            {historyAction?.id === id && historyAction.kind === "rename" ? (
              <form
                className="ai-chat-rename"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveSession(id, { title: historyAction.title });
                }}
              >
                <Input
                  aria-label="会话标题"
                  autoFocus
                  required
                  maxLength={80}
                  value={historyAction.title}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) =>
                    setHistoryAction({
                      id,
                      kind: "rename",
                      title: event.target.value,
                    })
                  }
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="submit"
                  aria-label="保存标题"
                  disabled={saving || !historyAction.title.trim()}
                >
                  <Check size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  aria-label="取消重命名"
                  disabled={saving}
                  onClick={() => setHistoryAction(null)}
                >
                  <X size={15} />
                </Button>
              </form>
            ) : historyAction?.id === id && historyAction.kind === "delete" ? (
              <div className="ai-chat-confirm">
                <span>删除这条对话？</span>
                <Button
                  variant="ghost"
                  type="button"
                  disabled={saving}
                  onClick={() => void removeSession(id)}
                >
                  删除
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  disabled={saving}
                  onClick={() => setHistoryAction(null)}
                >
                  取消
                </Button>
              </div>
            ) : (
              <div
                className="ai-chat-history-row"
                data-current={active && currentId === id}
              >
                <Button
                  variant="ghost"
                  type="button"
                  className="ai-chat-history-title"
                  title={title}
                  aria-current={active && currentId === id ? "true" : undefined}
                  disabled={Boolean(pendingSend) || saving || chatFiles.editing}
                  onClick={() => void openSession(id)}
                >
                  {title}
                </Button>
                <ChatHistoryActions
                  title={title}
                  pinned={pinned}
                  disabled={busy || chatFiles.editing}
                  onPin={() => {
                    setHistoryAction({ id, kind: "pin" });
                    void saveSession(id, { pinned: !pinned });
                  }}
                  onRename={() => {
                    setError("");
                    setHistoryAction({ id, kind: "rename", title });
                  }}
                  onDelete={() => {
                    setError("");
                    setHistoryAction({ id, kind: "delete" });
                  }}
                />
              </div>
            )}
            {historyAction?.id === id && error && <p role="alert">{error}</p>}
          </div>
        ))}
        {history.loading ? (
          <p role="status">正在加载历史…</p>
        ) : history.error ? (
          <p role="alert">
            {history.error}{" "}
            <Button
              variant="ghost"
              type="button"
              className="ai-chat-link"
              onClick={history.retry}
            >
              重试
            </Button>
          </p>
        ) : (
          history.nextCursor && (
            <Button
              variant="ghost"
              type="button"
              className="ai-chat-link ai-chat-history-more"
              onClick={history.loadMore}
            >
              加载更早的对话
            </Button>
          )
        )}
      </CollapsibleContent>
    );
  }

  const pageLabel: Record<ChatSection, string> = {
    chat: "AI 聊天",
    mascot: `${mascotName}对话`,
    diary: "日记",
    "assistant-config": "助手配置",
    more: "更多",
  };
  const assistantLinks = ["mascot", "diary", "assistant-config"] as const;

  return (
    <section
      className="ai-chat"
      aria-label="AI 聊天工作区"
      data-drawer-open={drawerOpen}
    >
      <Button
        variant="ghost"
        type="button"
        className="ai-chat-scrim"
        aria-label="关闭聊天侧栏"
        onClick={() => setDrawerOpen(false)}
      />
      <header className="ai-chat-topbar workspace-header">
        <WorkspaceBreadcrumb
          page={pageLabel[section]}
          onOpenOverview={onOpenOverview}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          type="button"
          className="ai-chat-drawer-toggle"
          aria-controls={historyId}
          aria-expanded={drawerOpen}
          aria-label={drawerOpen ? "收起聊天侧栏" : "展开聊天侧栏"}
          title={drawerOpen ? "收起聊天侧栏" : "展开聊天侧栏"}
          onClick={() => setDrawerOpen((open) => !open)}
        >
          <PanelLeft size={19} />
        </Button>
        {section === "chat" && session && (
          <span className="ai-chat-top-title" title={session.title}>
            {session.title}
          </span>
        )}
        {section === "chat" && (
          <Tabs
            className="ai-chat-view-tabs"
            value={traceOpen ? "trajectory" : "chat"}
            onValueChange={(value) => {
              setTraceOpen(value === "trajectory");
              if (value === "trajectory") setTraceVisited(true);
            }}
          >
            <TabsList variant="line" aria-label="会话视图">
              <TabsTrigger value="chat">对话</TabsTrigger>
              <TabsTrigger value="trajectory" disabled={!!loadingId}>
                轨迹
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        {section === "chat" && chatFiles.toggle}
        {section === "mascot" && (
          <MascotChatProfile
            name={mascotName}
            skin={mascotSkin}
            role={role}
            roleError={Boolean(roleLoadError || mascotLoadError)}
            config={config}
            modelPicker={modelPicker}
            modelError={Boolean(modelLoadError)}
          />
        )}
      </header>

      <ChatSidebar
        id={historyId}
        selection={section === "chat" ? `chat:${currentId}` : section}
      >
        <div className="ai-chat-sidebar-top">
          <SidebarTopAction
            icon={SquarePen}
            disabled={Boolean(pendingSend) || saving || chatFiles.editing}
            onClick={newChat}
          >
            新聊天
          </SidebarTopAction>
          <Collapsible
            className="ai-chat-assistant-group"
            open={assistantOpen}
            onOpenChange={setAssistantOpen}
          >
            <CollapsibleTrigger
              render={
                <Button variant="ghost" className="ai-chat-sidebar-entry" />
              }
            >
              <Smile size={15} aria-hidden="true" /> 助手
              <ChevronDown
                className="ai-chat-assistant-chevron"
                size={13}
                aria-hidden="true"
              />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="ai-chat-assistant-links">
                {assistantLinks.map((id) => (
                  <Button
                    variant="ghost"
                    key={id}
                    type="button"
                    className="ai-chat-sidebar-entry"
                    aria-current={section === id ? "page" : undefined}
                    disabled={chatFiles.editing}
                    onClick={() => openSection(id)}
                  >
                    {pageLabel[id]}
                  </Button>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>
        <div className="ai-chat-sidebar-scroll">
          <Button
            variant="ghost"
            type="button"
            className="ai-chat-sidebar-entry"
            aria-current={section === "more" ? "page" : undefined}
            disabled={chatFiles.editing}
            onClick={() => openSection("more")}
          >
            <Ellipsis size={16} aria-hidden="true" /> 更多
          </Button>
          <Collapsible
            defaultOpen
            className="ai-chat-history-section"
            render={<section aria-label="AI 聊天历史" />}
          >
            <h2>
              <CollapsibleTrigger className="ai-chat-history-toggle">
                最近 <ChevronDown size={13} aria-hidden="true" />
              </CollapsibleTrigger>
            </h2>
            {renderHistory()}
          </Collapsible>
        </div>
      </ChatSidebar>

      <div className="ai-chat-main">
        {section === "assistant-config" && (
          <section className="ai-chat-section-page" aria-label="助手配置">
            <WorkspaceContent>
              <h1>助手配置</h1>
              <div className="settings-section is-last">
                {assistantSettings(voiceProviderId, openRoleCatalog)}
              </div>
            </WorkspaceContent>
          </section>
        )}
        {diaryOpened && (
          <div className="mascot-diary-wrap" hidden={!showDiary}>
            <WorkspaceContent>
              <DeferredSection
                fallback={<PageLoading>正在打开日记…</PageLoading>}
              >
                <DiaryPage
                  kind="mascot"
                  active={showDiary}
                  mascotName={mascotName}
                  onSchedule={() => {
                    setMoreTab("schedule");
                    setScheduledTaskId("mascot-diary");
                    openSection("more");
                  }}
                  onUnauthorized={onUnauthorized}
                />
              </DeferredSection>
            </WorkspaceContent>
          </div>
        )}
        {moreTab && (
          <section
            className="ai-chat-section-page ai-chat-more-page"
            data-tab={moreTab}
            hidden={section !== "more"}
            aria-label="更多"
          >
            <DeferredSection
              fallback={<PageLoading>正在打开更多…</PageLoading>}
            >
              <ChatMorePanel
                activeModel={models}
                visible={section === "more"}
                tab={moreTab}
                onTabChange={setMoreTab}
                onMascotRolesVisible={
                  roleSpace === "mascot" ? setViewingMascotRoles : undefined
                }
                config={config}
                mascotName={mascotName}
                schedule={{
                  selectedId: scheduledTaskId,
                  revision: scheduleRevision,
                  onSelect: setScheduledTaskId,
                  onOpenDiary: () => openSection("diary"),
                  onOpenProviders,
                  onOpenChat: busy
                    ? undefined
                    : (run) => {
                        if (run.sessionId) void openSession(run.sessionId, run);
                      },
                  onChatUpdated: chatHistory.refresh,
                }}
                selectedRoleId={
                  roleSpace === "mascot"
                    ? (config.settings?.mascotPersona ??
                      mascotConversation?.persona)
                    : persona
                }
                onUnauthorized={onUnauthorized}
              />
            </DeferredSection>
          </section>
        )}
        <div
          hidden={!inConversation}
          onClick={space === "chat" ? chatFiles.onClick : undefined}
          data-trajectory={traceVisible || undefined}
          className={isEmpty ? "ai-chat-stage is-empty" : "ai-chat-stage"}
        >
          {!isEmpty && (
            <MessageScrollerProvider
              key={
                space === "mascot"
                  ? `mascot:${mascotConversation?.date}`
                  : (loadingId ?? "chat")
              }
              autoScroll
            >
              <MessageScroller className="ai-chat-scroll" inert={traceVisible}>
                <MessageScrollerViewport ref={viewport}>
                  <MessageScrollerContent
                    className="ai-chat-thread"
                    aria-label="对话消息"
                  >
                    {space === "mascot" && (
                      <MessageScrollerItem>
                        <header className="mascot-chat-day">
                          <h1>{pageLabel.mascot}</h1>
                          {mascotConversation && (
                            <time dateTime={mascotConversation.date}>
                              今天 ·{" "}
                              {mascotConversation.date
                                .slice(5)
                                .replace("-", " 月 ")}{" "}
                              日
                            </time>
                          )}
                        </header>
                      </MessageScrollerItem>
                    )}
                    {mascotLoadError && space === "mascot" && (
                      <MessageScrollerItem>
                        <Alert variant="destructive">
                          <AlertDescription>
                            {mascotLoadError}
                            <Button
                              variant="link"
                              onClick={() =>
                                setMascotReload((value) => value + 1)
                              }
                            >
                              重试
                            </Button>
                          </AlertDescription>
                        </Alert>
                      </MessageScrollerItem>
                    )}
                    {loadingId ||
                    (space === "mascot" &&
                      !mascotConversation &&
                      !turn &&
                      !mascotLoadError) ? (
                      <MessageScrollerItem>
                        <p className="ai-chat-wait" role="status">
                          <Spinner /> 正在打开对话…
                        </p>
                      </MessageScrollerItem>
                    ) : (
                      <>
                        {space === "mascot" &&
                          mascotConversation &&
                          !messages.length &&
                          !turn && (
                            <MessageScrollerItem>
                              <Empty>
                                <EmptyHeader>
                                  <EmptyTitle>今天想聊些什么？</EmptyTitle>
                                </EmptyHeader>
                              </Empty>
                            </MessageScrollerItem>
                          )}
                        {threadItems}
                        {failed && (
                          <MessageScrollerItem messageId={failed.id}>
                            <AssistantReply
                              viewport={viewport}
                              reply={failed.reply}
                              thinking={failed.thinking}
                              toolCalls={failed.toolCalls}
                            >
                              <Alert className="mt-1 w-fit max-w-full border-destructive/20 bg-destructive/5">
                                <CircleAlert className="text-destructive" />
                                <AlertDescription className="text-foreground wrap-anywhere">
                                  {failed.error}
                                </AlertDescription>
                                <div className="col-start-2 mt-2 flex flex-wrap items-center gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={
                                      !canSend ||
                                      hasInput ||
                                      (!!failed.snapshot?.input.sessionId &&
                                        !session) ||
                                      failed.snapshot?.hadFiles
                                    }
                                    onClick={() =>
                                      void send(failed.content, failed.files)
                                    }
                                  >
                                    <RotateCcw />
                                    重试
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={
                                      busy || dictation.listening || hasInput
                                    }
                                    onClick={() => {
                                      patchConversation({
                                        draft: failed.content,
                                        files: failed.files,
                                        failed: undefined,
                                      });
                                      textarea.current?.focus();
                                    }}
                                  >
                                    <Pencil />
                                    编辑问题
                                  </Button>
                                  {!failed.snapshot &&
                                  failed.toolCalls?.length ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setTraceVisited(true);
                                        setTraceOpen(true);
                                      }}
                                    >
                                      查看轨迹
                                    </Button>
                                  ) : null}
                                </div>
                              </Alert>
                            </AssistantReply>
                          </MessageScrollerItem>
                        )}
                      </>
                    )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                {!loadingId &&
                  space === "chat" &&
                  conversations.chat.runMessageId && (
                    <RunPosition messageId={conversations.chat.runMessageId} />
                  )}
                {notice && <InterruptedTurn />}
                <MessageScrollerButton aria-label="滚动到最新消息" />
              </MessageScroller>
              {inConversation && !loadingId && !traceVisible && (
                <ChatTurnNavigator thread={thread} viewport={viewport} />
              )}
            </MessageScrollerProvider>
          )}

          {traceVisited && (
            <div className="ai-chat-trajectory" inert={!traceVisible}>
              <DeferredSection
                fallback={<Spinner />}
                failure={<LoadFailure compact />}
              >
                <TrajectoryView
                  sessionId={conversations.chat.detail?.session.id}
                  messages={conversations.chat.detail?.messages ?? []}
                  stream={trace}
                  onUnauthorized={onUnauthorized}
                />
              </DeferredSection>
            </div>
          )}
          <div ref={composer} className="ai-chat-compose-area">
            {isEmpty && <h1>我们今天要做什么？</h1>}
            {modelLoadError ? (
              <p className="ai-chat-notice" role="alert">
                {modelLoadError}{" "}
                <Button
                  variant="ghost"
                  type="button"
                  className="ai-chat-link"
                  onClick={config.reload}
                >
                  重试
                </Button>
              </p>
            ) : (
              !modelsLoading &&
              !selected && (
                <div className="ai-chat-notice">
                  <p>
                    {modelOptions.length
                      ? "原绑定的模型不可用，请重新选择聊天模型。"
                      : config.available.length === 0
                        ? "添加带 API Key 的模型供应商后，就可以开始聊天。"
                        : "为已有供应商添加可用模型后，就可以开始聊天。"}
                  </p>
                  {!modelOptions.length && (
                    <Button
                      variant="ghost"
                      type="button"
                      className="ai-chat-link"
                      onClick={onOpenProviders}
                    >
                      去配置模型供应商
                    </Button>
                  )}
                </div>
              )
            )}
            {error && !historyAction && (
              <p className="ai-chat-notice" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p className="ai-chat-notice" role="status">
                {notice}
              </p>
            )}
            {space === "mascot" && messages.length > 0 && (
              <p className="ai-chat-notice">
                <Button
                  variant="ghost"
                  type="button"
                  className="ai-chat-link"
                  disabled={busy}
                  onClick={continueInChat}
                >
                  在 AI 聊天中继续
                </Button>
              </p>
            )}
            {dictation.listening && (
              <p className="ai-chat-notice" role="status">
                正在听写…
              </p>
            )}
            {pending && space === "chat" && (
              <ChatProgress
                trace={trace}
                startedAt={pending.startedAt}
                stopping={stopping}
              />
            )}
            <form
              className="chat-bar ai-chat-composer"
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              <ChatMessageInput
                key={session?.id ?? space}
                ref={textarea}
                value={draft}
                files={files}
                onError={setError}
                onFiles={(files) => patchConversation({ files, notice: "" })}
                readOnly={Boolean(pending || loadingId)}
                disabled={busy}
                expandable
                label="聊天消息"
                placeholder={
                  space === "mascot" ? `询问${mascotName}` : "询问 AI"
                }
                onChange={(text) => {
                  patchConversation({ draft: text, notice: "" });
                  setError("");
                }}
                dictation={dictation}
                menu={chatOptions}
              >
                {selected &&
                  !loadingId &&
                  (space === "chat" || mascotConversation) && (
                    <ChatContextMeter messages={messages} models={models} />
                  )}
                <ChatModelSelect {...modelPicker} />
                {pending ? (
                  <Button
                    variant="default"
                    size="icon"
                    type="button"
                    className="chat-tool"
                    aria-label="停止生成"
                    title="停止生成"
                    disabled={stopping}
                    onClick={(event) => {
                      event.preventDefault();
                      void stop();
                      textarea.current?.focus();
                    }}
                  >
                    <Square fill="currentColor" />
                  </Button>
                ) : dictation.listening || !hasInput ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    className="chat-tool"
                    aria-label={micLabel}
                    title={micLabel}
                    aria-pressed={dictation.listening}
                    disabled={busy && !dictation.listening}
                    onClick={(event) => {
                      // Stopping dictation can turn this button into a submitter during the click.
                      event.preventDefault();
                      if (dictation.listening) dictation.stop();
                      else dictation.start();
                    }}
                  >
                    {dictation.listening ? (
                      <Square fill="currentColor" />
                    ) : (
                      <Mic />
                    )}
                  </Button>
                ) : (
                  <Button
                    variant="default"
                    size="icon"
                    type="submit"
                    className="chat-tool"
                    aria-label="发送消息"
                    title="发送消息"
                    disabled={!canSend}
                  >
                    <ArrowUp />
                  </Button>
                )}
              </ChatMessageInput>
            </form>
          </div>
        </div>
        {section === "chat" && chatFiles.panel}
      </div>
    </section>
  );
}
