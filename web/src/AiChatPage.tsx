import { errorFields, logger } from "../../shared/logger.ts";
import { clearSidebarLayout } from "@deepseek-ai/dsh-client-ui-sidebar-right/src/client/persistence.ts";
import type { ReplyThought } from "../../shared/trajectory";
import WorkspaceContent from "./WorkspaceContent";
import type { ChatFile } from "../../shared/chatAttachments.mts";
import { useDock } from "./chatDock/dock";
import { useSideChats } from "./chatDock/SideChat";
import { originalUpload, type UploadHost } from "./chatDock/upload";
import { ChatPlugins } from "./chatPlugins/ChatPlugins";
import { useChatFiles } from "./chatFiles/ChatFiles";
import { ChatTurnNavigator } from "./ChatTurnNavigator";
import {
  animateLocate,
  findLocateTarget,
  LOCATE_SCROLL_MARGIN,
} from "./chatLocate";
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
import { toast } from "@/components/ui/toast";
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
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import {
  ArrowUp,
  ListPlus,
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
  MessageSquarePlus,
  X,
} from "lucide-react";
import type {
  AiChatMessage,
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
import { chatRoleOptions, leadingRoleMention } from "./aiChatRoles";
import PlanProposalCard from "./PlanProposalCard";
import { revealText } from "./ChatMarkdown";
import { ReplyContent } from "./ChatToolSummary";
import { copyChatMessage } from "./chatClipboard";
import ChatHistoryActions from "./ChatHistoryActions";
import ChatHistoryHeading from "./ChatHistoryHeading";
import ChatSidebar from "./ChatSidebar";
import SidebarTopAction from "./SidebarTopAction";
import WorkspaceBreadcrumb from "./WorkspaceBreadcrumb";
import { chatMoreTabName, type ChatMoreTab } from "./chatMoreTabs";
import {
  perceptionScopeCrumb,
  type PerceptionScope,
} from "../../shared/perception";
import type { ProductPage } from "../../shared/productContext";
import { DeferredSection, LoadFailure } from "./LazySection";
import PageLoading from "./PageLoading";
import { ChatMessageInput } from "./ChatMessageInput";
import { ChatQueue, useChatQueue } from "./ChatQueue";
import ChatModelSelect from "./ChatModelSelect";
import { ChatContextMeter, TurnUsage } from "./ChatUsage";
import { formatElapsed } from "./chatContext";
import MascotChatProfile from "./MascotChatProfile";
import { featureModel } from "../../shared/modelDefaults.mts";
import { useChatModels } from "./aiChatModels";
import {
  createChatStream,
  type ChatReply,
  type ReplyFrame,
} from "./chatStream";
import type { BoopFaceUpdate } from "./interactions";
import { useChatDictation } from "./useChatDictation";
import {
  admissionUncertain,
  followRun,
  lastChat,
  newRequestId,
  readRun,
  restoreChatRun,
  startRun,
  stopRun,
  type ChatInput,
} from "./chatRuns";
import type { ChatProgress as RunProgress } from "../../shared/chatRuns";
import { useChatSessions } from "./useChatSessions";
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
  | { section: "chat" | "mascot" | "extensions" }
  | { section: "schedule"; taskId: string }
  | { section: "assistant-config"; voiceProviderId: string };

type FailedTurn = {
  progress?: RunProgress;
  recovery?: { kind: "confirm" } | { kind: "restore"; sessionId: string };
  needsFiles?: boolean;
  id: string;
  content: string;
  files: ChatFile[];
  reply: string;
  error: string;
  thinking?: AiChatMessage["thinking"];
  toolCalls?: AiChatMessage["toolCalls"];
};

const emptyConversation = {
  detail: null as { id: string; messages: AiChatMessage[] } | null,
  options: {} as AiChatSessionPatch,
  preferredEffort: undefined as ReasoningEffort | undefined,
  runMessageId: undefined as string | undefined,
  draft: "",
  files: [] as ChatFile[],
  failed: undefined as FailedTurn | undefined,
  prior: [] as RunProgress[],
  notice: "",
};

function RunPosition({
  messageId,
  request,
  viewport,
  animate = false,
}: {
  messageId: string;
  request?: object;
  viewport?: RefObject<HTMLDivElement | null>;
  animate?: boolean;
}) {
  const { scrollToMessage } = useMessageScroller();
  useLayoutEffect(() => {
    const pane = viewport?.current;
    const target = animate && pane ? findLocateTarget(pane, messageId) : null;
    if (
      pane &&
      target &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return animateLocate({ pane, target, messageId, scrollToMessage });
    // Offscreen items get their actual height only after the jump.
    const position = () =>
      scrollToMessage(messageId, {
        align: "start",
        behavior: "instant",
        scrollMargin: LOCATE_SCROLL_MARGIN,
      });
    let frame = requestAnimationFrame(() => {
      position();
      frame = requestAnimationFrame(position);
    });
    return () => cancelAnimationFrame(frame);
  }, [animate, messageId, scrollToMessage, request, viewport]);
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

function ReplyTimer({ startedAt }: { startedAt: number }) {
  const [elapsed, setElapsed] = useState(() => performance.now() - startedAt);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsed(performance.now() - startedAt);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  return (
    <span className="tabular-nums" role="timer">
      {formatElapsed(elapsed)}
    </span>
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
        <span className={step.active ? "motion-safe:shimmer" : undefined}>
          思考过程
        </span>
        {step.active && step.startedAt !== undefined && (
          <ReplyTimer startedAt={step.startedAt - performance.timeOrigin} />
        )}
        {step.durationMs !== undefined && (
          <span className="tabular-nums">{formatElapsed(step.durationMs)}</span>
        )}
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
  startedAt,
  trace,
  thinking,
  toolCalls,
  error,
  children,
}: {
  viewport: RefObject<HTMLDivElement | null>;
  reply: ChatReply;
  startedAt?: number;
  trace?: TraceStream;
  thinking?: AiChatMessage["thinking"];
  toolCalls?: AiChatMessage["toolCalls"];
  error?: string;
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
  const hasContent = frame.text || calls || thoughts || error;
  return (
    <Message
      aria-label="助手回复"
      aria-busy={frame.streaming}
      className={frame.additions?.length ? "overflow-clip" : undefined}
    >
      <MessageContent className="self-start">
        {(hasContent || (frame.streaming && !trace)) && (
          <Bubble variant="ghost" className="w-full">
            <BubbleContent
              ref={replyBody}
              className="flex w-full flex-col gap-2.5"
            >
              {hasContent ? (
                <ReplyContent
                  {...frame}
                  calls={calls}
                  thoughts={thoughts}
                  error={error}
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
        {startedAt !== undefined && (
          <MessageFooter className="h-6 gap-1 px-0">
            总耗时 <ReplyTimer startedAt={startedAt} />
          </MessageFooter>
        )}
        {!frame.streaming && children}
      </MessageContent>
    </Message>
  );
}

export default function AiChatPage({
  workspaceChat,
  username,
  config,
  mascotName,
  mascotSkin,
  assistantSettings,
  destination,
  onDestinationOpened,
  onReloadBoard,
  onOpenOverview,
  onSetup,
  onOpenProviders,
  onMascotChange,
  onUnauthorized,
}: {
  workspaceChat: (page: ProductPage) => ReactNode;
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
  onOpenOverview: () => void;
  onSetup: () => void;
  onOpenProviders: (tab?: "default" | "text") => void;
  onMascotChange: (update: BoopFaceUpdate) => void;
  onUnauthorized: () => void;
}) {
  const historyId = useId();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [section, setSection] = useState<ChatSection>("chat");
  const [trace, setTrace] = useState(createTraceStream);
  const [jump, setJump] = useState<{ id: string; trajectory: boolean }>();
  const [traceOpen, setTraceOpen] = useState(false);
  const [traceVisited, setTraceVisited] = useState(false);
  const composer = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const traceVisible = section === "chat" && traceOpen;
  function resetTrace() {
    const next = createTraceStream();
    setTrace(next);
    setJump(undefined);
    setTraceOpen(false);
    setTraceVisited(false);
    return next;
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
  const [moreEditingScope, setMoreEditingScope] =
    useState<PerceptionScope | null>(null);
  const [scheduledTaskId, setScheduledTaskId] = useState<string>();
  const [scheduleRevision, setScheduleRevision] = useState(0);
  const [roleSpace, setRoleSpace] = useState<AiChatSpace>("chat");
  const [voiceProviderId, setVoiceProviderId] = useState<string>();
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [historySearchOpen, setHistorySearchOpen] = useState(false);
  const [diaryOpened, setDiaryOpened] = useState(false);
  const inConversation = section === "chat" || section === "mascot";
  const space = section === "mascot" ? "mascot" : "chat";
  const showDiary = section === "diary";
  const visibleChat = useRef(true);
  useLayoutEffect(() => {
    visibleChat.current = section === "chat";
  }, [section]);
  const { roles, roleLoadError } = config;
  const uploadHost = useRef<UploadHost["current"]>(null);
  const chatHistory = useChatSessions(
    onUnauthorized,
    uploadHost,
    section === "chat",
  );
  const {
    jobs,
    activeJobs,
    sessions: historySessions,
    searching: historySearching,
    pending: historyPending,
  } = chatHistory;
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
    prior,
    notice,
  } = conversations[space];
  const [chatLoadingId, setChatLoadingId] = useState<string | null>(null);
  const currentId = chatLoadingId ?? conversations.chat.detail?.id;
  // Picking up a queued turn refreshes this same session. Keep its thread and
  // composer mounted while reading the latest history.
  const loadingId =
    space === "chat" && chatLoadingId !== detail?.id ? chatLoadingId : null;
  const [pendingSend, setPendingSend] = useState<{
    space: AiChatSpace;
    content: string;
    files: ChatFile[];
    id: string;
    admitted: boolean;
    reconnecting?: boolean;
    startedAt: number;
    reply: ReturnType<typeof createChatStream>;
  } | null>(null);
  const pending = pendingSend?.space === space ? pendingSend : null;
  const stopLabel =
    pending?.space === "chat" && !pending.admitted ? "停止等待" : "停止生成";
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
  const session = detail ? chatHistory.session(detail.id) : undefined;
  const options = session ?? newOptions;
  const persona =
    session?.persona ??
    roles?.find(({ id, enabled }) => enabled && id === newOptions.persona)
      ?.id ??
    "";
  const roleOptions = chatRoleOptions(roles ?? [], persona);
  const includeContext = options.includeContext ?? true;
  const pluginSession =
    section === "chat" && currentId === session?.id ? currentId : undefined;
  const queue = useChatQueue(
    pluginSession,
    uploadHost,
    pending?.admitted ? pending.id : undefined,
    jobs.update,
    report,
  );
  const queueMode = Boolean(
    pluginSession && (pending ? pending.admitted : queue.items.length),
  );
  const busy = Boolean(
    pendingSend || chatLoadingId || saving || stopping || queue.saving,
  );
  const navigationLocked =
    waitingForMascot ||
    (!!pendingSend && !pendingSend.admitted) ||
    queue.saving ||
    saving ||
    stopping;
  const micLabel = dictation.listening ? "结束听写" : "中文听写";
  const isEmpty =
    !traceVisible && space === "chat" && !detail && !turn && !loadingId;
  const started = !isEmpty;
  const messages =
    (space === "mascot" ? mascotConversation?.messages : detail?.messages) ??
    [];
  const [chatToolbar, setChatToolbar] = useState<HTMLElement | null>(null);
  const [dockToolbar, setDockToolbar] = useState<HTMLElement | null>(null);
  const desktopDock = useMediaQuery("(min-width: 1051px)", { noSsr: true });
  const dock = useDock(session?.id ?? "");
  const dockExpanded = dock.surface.layout.expanded;
  const dockFullscreen = dock.surface.layout.mode === "fullscreen";
  const dockAnimates = desktopDock && !dockFullscreen;
  const [dockClosing, setDockClosing] = useState(false);
  const wasDockExpanded = useRef(dockExpanded);
  const justCollapsed =
    dockAnimates && wasDockExpanded.current && !dockExpanded;
  if (justCollapsed && !dockClosing) setDockClosing(true);
  if ((dockExpanded || !dockAnimates) && dockClosing) setDockClosing(false);
  wasDockExpanded.current = dockExpanded;
  useEffect(() => {
    if (!dockClosing) return;
    const timer = window.setTimeout(() => setDockClosing(false), 240);
    return () => window.clearTimeout(timer);
  }, [dockClosing]);
  const closingDock = !dockExpanded && (dockClosing || justCollapsed);
  // Move the toolbar into the dock's strip only where the dock is a top-aligned
  // side column; fullscreen and narrow layouts keep it in the chat header.
  const toolbarOverDock =
    desktopDock && (dockExpanded || closingDock) && !dockFullscreen;
  const dockToolbarActive = toolbarOverDock && !!dockToolbar?.isConnected;
  const chatFiles = useChatFiles(
    dock,
    pluginSession ?? "",
    messages,
    onUnauthorized,
  );
  const canLeaveChat = useCallback(() => {
    if (!chatFiles.editing) return true;
    toast.add({ type: "info", title: "请先保存或取消文件编辑。" });
    return false;
  }, [chatFiles.editing]);
  const sides = useSideChats(
    section === "chat" ? (session?.id ?? "") : "",
    dock,
    uploadHost,
  );
  const explicitBinding =
    session || (newOptions.providerId ? newOptions : null);
  const models = useChatModels(
    config.available,
    config.settings && featureModel(config.settings, space),
    explicitBinding,
    preferredEffort,
  );
  const { options: modelOptions, selected, effortOverride } = models;
  const hasInput = !!draft.trim() || files.length > 0;
  const canSend = Boolean(selected && !busy && !dictation.listening);
  const queueDisabled = queue.saving || saving || stopping || !!chatLoadingId;
  const composerDisabled = queueMode ? queueDisabled : busy;
  const canQueue = Boolean(
    selected && queueMode && !queueDisabled && !dictation.listening,
  );
  const sendLabel = queueMode ? "加入队列" : "发送消息";
  const modelLoadError =
    config.providerLoadError || (!explicitBinding && config.settingsLoadError);
  const modelsLoading =
    !modelLoadError &&
    (config.providers === null || (!explicitBinding && !config.settings));

  const setupModel =
    !modelLoadError &&
    !modelsLoading &&
    !modelOptions.length &&
    !chatFiles.editing
      ? onSetup
      : undefined;
  const canPrompt = setupModel && !busy && !dictation.listening && hasInput;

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
    onDestinationOpened();
    if (!canLeaveChat()) return;
    const { section } = destination;
    if (section === "schedule") {
      setScheduledTaskId(destination.taskId);
      setScheduleRevision((n) => n + 1);
    }
    if (section === "schedule" || section === "extensions") {
      setMoreTab(section);
      setSection("more");
    } else {
      if (section !== "chat") setAssistantOpen(true);
      setSection(section);
    }
    setVoiceProviderId(
      destination.section === "assistant-config"
        ? destination.voiceProviderId
        : undefined,
    );
    setDrawerOpen(false);
  }, [destination, onDestinationOpened, canLeaveChat]);

  useEffect(() => {
    if (section !== "mascot" || waitingForMascot) return;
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
    mascotReload,
    section,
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

  function report(cause: unknown, show?: (message: string) => void) {
    if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
    else if (show) show((cause as Error).message);
    else
      toast.add({
        type: "error",
        title: (cause as Error).message,
        timeout: 6500,
      });
  }

  function clearComposer() {
    const next = resetTrace();
    dictation.cancel();
    setError("");
    setCopied("");
    setHistoryAction(null);
    return next;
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

  function leaveStream() {
    const request = sendRequest.current;
    if (!request) return;
    sendRequest.current = null;
    request.controller.abort();
    setPendingSend(null);
    setStopping(false);
  }

  function newChat() {
    leaveStream();
    chatHistory.setQuery("");
    setHistorySearchOpen(false);
    lastChat(username, null);
    selection.current++;
    setChatLoadingId(null);
    patchConversation(emptyConversation, "chat");
    clearComposer();
    openSection("chat");
  }

  // Before a first receipt there is no session ID to PATCH. Persist the
  // user's local choices when this particular turn is found by retry or subscription.
  function saveFirstOptions(jobId: string, saved: AiChatSessionSummary) {
    const { detail, failed, options } = conversations.chat;
    if (detail || failed?.id !== jobId || !failed.recovery) return;
    const keys = Object.keys(options) as (keyof AiChatSessionPatch)[];
    if (keys.some((key) => options[key] !== saved[key]))
      return updateAiChatSession(saved.id, options);
  }

  async function openSession(
    id: string,
    run?: ScheduledChatRun,
    reload = false,
  ) {
    openSection("chat");
    const same = id === conversations.chat.detail?.id;
    if (same && !run && !reload && !chatLoadingId && section === "chat") return;
    if (waitingForMascot) return;
    leaveStream();
    lastChat(username, id);
    const request = ++selection.current;
    setChatLoadingId(id);
    const nextTrace = same && reload ? trace : clearComposer();
    try {
      const { job, loaded, follow } = await restoreChatRun(id);
      if (request !== selection.current) return;
      const local = conversations.chat.failed;
      const recovering = job && local?.id === job.id;
      const localFiles = recovering ? local.files : [];
      if (recovering) {
        const save = saveFirstOptions(job.id, loaded.session);
        if (save) loaded.session = await save;
        if (request !== selection.current) return;
      }
      const replyIndex = run
        ? loaded.messages.findIndex((message) => message.id === run.id)
        : -1;
      patchConversation(
        {
          ...(!same && emptyConversation),
          detail: chatHistory.load(loaded),
          prior: job?.prior ?? [],
          failed:
            job && (job.state === "failed" || job.state === "interrupted")
              ? failedRun(job, localFiles)
              : undefined,
          runMessageId:
            replyIndex > 0 ? loaded.messages[replyIndex - 1].id : undefined,
          preferredEffort:
            run && loaded.session.model === run.model
              ? (run.reasoningEffort ?? undefined)
              : same || recovering
                ? conversations.chat.preferredEffort
                : undefined,
        },
        "chat",
      );
      if (job && follow) {
        void deliver(
          {
            sessionId: id,
            space: "chat",
            content: job.content,
            attachments: localFiles,
            requestId: job.id,
          },
          { job, loaded, trace: nextTrace },
        );
      } else if (job && !document.hidden) void jobs.seen(job.id);
    } catch (cause) {
      if (request === selection.current) {
        if (cause instanceof ApiError && cause.status === 404)
          lastChat(username, null);
        report(cause);
      }
    } finally {
      if (request === selection.current) setChatLoadingId(null);
    }
  }

  async function saveSession(id: string, patch: AiChatSessionPatch) {
    setSaving(true);
    setError("");
    try {
      chatHistory.save(await updateAiChatSession(id, patch));
      setHistoryAction(null);
      return true;
    } catch (cause) {
      report(cause);
      return false;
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
      clearSidebarLayout(id);
      chatHistory.remove(id);
      setScheduleRevision((n) => n + 1);
      setHistoryAction(null);
      if (conversations.chat.detail?.id === id) {
        lastChat(username, null);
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

  async function send(retry?: FailedTurn) {
    const enqueue = queueMode && !retry;
    if (!retry && !enqueue && canPrompt) return onSetup();
    if (!selected) return;
    if (enqueue ? !canQueue : !canSend || sendRequest.current) return;
    const mention =
      space === "chat" && !enqueue && !retry
        ? leadingRoleMention(draft, roleOptions)
        : undefined;
    const content = retry?.content ?? mention?.content ?? draft.trim();
    const attachments = retry?.files ?? files;
    if (mention) {
      if (session && session.persona !== mention.persona) {
        if (!(await saveSession(session.id, { persona: mention.persona })))
          return;
      } else if (!session) changeOptions({ persona: mention.persona });
      patchConversation({ draft: content });
    }
    if (!content && !attachments.length) return;
    // Once admitted, retry only the read. A missing receipt instead reuses
    // the idempotency key with the user's current model and context choices.
    if (retry?.recovery?.kind === "restore")
      return openSession(retry.recovery.sessionId, undefined, true);
    if ([...content].length > 4000) {
      setError("消息需为 1–4000 字");
      return;
    }
    const message = {
      ...selected,
      requestId:
        retry?.recovery?.kind === "confirm" ? retry.id : newRequestId(),
      content,
      attachments: attachments.length ? attachments : undefined,
      reasoningEffort: effortOverride,
    };
    if (enqueue) {
      setError("");
      if (await queue.add(message)) {
        patchConversation({ draft: "", files: [], notice: "" }, "chat");
        textarea.current?.focus({ preventScroll: true });
      }
      return;
    }
    await deliver({
      sessionId: space === "chat" ? session?.id : undefined,
      space,
      persona:
        space === "chat" && !session
          ? (mention?.persona ?? persona)
          : undefined,
      includeContext,
      ...message,
    });
  }

  const restore = useEffectEvent(async () => {
    const initialSelection = selection.current;
    const id = lastChat(username);
    if (!id || space !== "chat" || sendRequest.current || section !== "chat")
      return;
    if (/^[a-f0-9]{24}$/.test(id)) return openSession(id);
    if (!/^[a-f0-9]{32}$/.test(id)) return;
    // If admission is still pending, its receipt will reach syncSelected.
    try {
      const job = await readRun(id);
      if (selection.current === initialSelection && !sendRequest.current)
        await openSession(job.session.id);
    } catch (cause) {
      if (!(cause instanceof ApiError) || cause.status !== 404) report(cause);
    }
  });
  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) void restore();
    });
    return () => {
      mounted = false;
    };
  }, [username]);

  // A different tab can start or complete the selected conversation.
  const syncSelected = useEffectEvent(() => {
    const requestId = failed?.recovery
      ? failed.id
      : !session && lastChat(username);
    const job = jobs.runs.find((run) =>
      requestId ? run.id === requestId : run.session.id === session?.id,
    );
    if (
      !job ||
      (job.state === "running" && failed?.recovery?.kind === "restore") ||
      section !== "chat" ||
      document.hidden ||
      busy ||
      (hasInput && job.session.id !== session?.id) ||
      chatFiles.editing
    )
      return;
    if (
      failed?.progress?.id === job.id ||
      messages.some((m) => m.id === job.id)
    ) {
      if (job.unread) void jobs.seen(job.id);
      return;
    }
    void openSession(job.session.id, undefined, true);
  });
  useEffect(() => {
    syncSelected();
  }, [
    jobs.runs,
    section,
    !!pendingSend,
    queue.saving,
    saving,
    chatFiles.editing,
  ]);

  function failedRun(job: RunProgress, files: ChatFile[]): FailedTurn {
    const needsFiles = job.hadFiles && !files.length;
    return {
      progress: job,
      id: job.id,
      content: job.content,
      files,
      reply: job.reply,
      thinking: job.thinking,
      toolCalls: job.toolCalls,
      needsFiles,
      error:
        (job.error || "生成已中断") + (needsFiles ? "，请重新添加附件。" : ""),
    };
  }

  async function deliver(
    input: ChatInput,
    resume?: {
      job: RunProgress;
      loaded: AiChatSessionDetail;
      trace: TraceStream;
    },
  ) {
    const { content, attachments = [] } = input;
    const space = input.space ?? "chat";
    const stream = resume?.trace ?? trace;
    const previous = resume?.loaded.messages ?? messages;
    const request = { id: input.requestId, controller: new AbortController() };
    const signal = request.controller.signal;
    sendRequest.current = request;
    setCopied("");
    if (
      !resume &&
      isEmpty &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      composerBeforeSend.current =
        textarea.current?.form?.getBoundingClientRect() ?? null;
    }
    setError("");
    if (!resume)
      patchConversation(
        {
          draft: "",
          files: [],
          notice: "",
          failed: undefined,
          prior: failed?.progress ? [...prior, failed.progress] : prior,
          runMessageId: undefined,
        },
        space,
      );
    if (space === "chat") {
      stream.start(request.id, content);
      lastChat(username, input.sessionId ?? request.id);
    }
    const reply = createChatStream();
    setPendingSend({
      space,
      content,
      files: attachments,
      id: request.id,
      reply,
      admitted: !!resume,
      startedAt: resume
        ? performance.now() - Math.max(0, Date.now() - resume.job.startedAt)
        : performance.now(),
    });
    let admittedId = resume?.job.session.id;
    try {
      if (space === "chat") {
        const job =
          resume?.job ??
          (await startRun(input, signal, originalUpload(input, uploadHost)));
        admittedId = job.session.id;
        if (sendRequest.current !== request) return;
        const sid = job.session.id;
        lastChat(username, sid);
        jobs.update(job);
        if (!resume) {
          // The admission snapshot can predate settings edited before a retry.
          if (!session) {
            const save = saveFirstOptions(job.id, job.session);
            const saved = save ? await save : job.session;
            if (sendRequest.current !== request) return;
            patchConversation(
              {
                detail: chatHistory.load({
                  session: saved,
                  messages: previous,
                }),
              },
              "chat",
            );
          }
          setPendingSend((p) =>
            p?.id === job.id ? { ...p, admitted: true } : p,
          );
        }
        const end = await followRun(
          uploadHost,
          job,
          signal,
          (text, live) => {
            reply.replace(text);
            if (live) stream.liveText(live);
          },
          (frame) =>
            "records" in frame ? stream.restore(frame) : stream.receive(frame),
          (reconnecting) =>
            setPendingSend((p) =>
              p?.id === job.id ? { ...p, reconnecting } : p,
            ),
        );
        if (sendRequest.current !== request) return;
        if (end.type === "partial") {
          stream.finish(
            job.id,
            end.progress.state === "interrupted" ? "interrupted" : "failed",
          );
          patchConversation(
            { failed: failedRun(end.progress, attachments) },
            "chat",
          );
          if (!document.hidden && visibleChat.current) void jobs.seen(job.id);
          return;
        }
        if (end.next) jobs.update(end.next);
        if (end.effects?.createdPlanId || end.effects?.createdPlanTagId)
          onReloadBoard();
        const loaded = await getAiChatSession(sid);
        if (sendRequest.current !== request) return;
        if (!loaded.messages.some((item) => item.id === job.id))
          throw new ApiError("未找到这轮回复，请重新打开对话查看", 404);
        stream.finish(job.id, "complete");
        patchConversation({ detail: chatHistory.load(loaded) }, "chat");
        if (!document.hidden && visibleChat.current) void jobs.seen(job.id);
        onMascotChange({ waiting: false, action: "affirm" });
        return;
      }
      const result = await sendAiChatMessage(input, signal, reply.append);
      if (sendRequest.current !== request) return;
      if (result.createdPlanId || result.createdPlanTagId) onReloadBoard();
      stream.finish(request.id, "complete");
      // Keep the completed turn visible while the daily conversation refreshes.
      const date = beijingDate(new Date(result.userMessage.createdAt));
      setMascotConversation({
        date,
        persona: result.session.persona,
        messages:
          mascotConversation?.date === date
            ? [...previous, result.userMessage, result.assistantMessage]
            : [result.userMessage, result.assistantMessage],
      });
      onMascotChange({ waiting: false, action: "affirm" });
    } catch (cause) {
      if (sendRequest.current !== request) return;
      if (signal.aborted && !admittedId)
        cause = new ApiError(
          "已停止等待，尚未确认是否受理。重试会沿用原请求。",
          0,
          undefined,
          { cause },
        );
      stream.finish(request.id, "failed");
      if (
        cause instanceof ApiError &&
        cause.code === "run_active" &&
        input.sessionId
      ) {
        void openSession(input.sessionId, undefined, true);
        patchConversation(
          {
            draft: content,
            files: attachments,
            notice: "此对话正在生成，已保留未发送的问题。",
          },
          "chat",
        );
        return;
      }
      report(cause, (error) =>
        patchConversation(
          {
            failed: {
              id: request.id,
              recovery: admittedId
                ? { kind: "restore", sessionId: admittedId }
                : space === "chat" && admissionUncertain(cause)
                  ? { kind: "confirm" }
                  : undefined,
              content,
              files: attachments,
              error,
              reply: reply.snapshot(),
              ...(space === "chat" && stream.failedReply(request.id)),
            },
          },
          space,
        ),
      );
      onMascotChange({ waiting: false, action: "failure" });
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
      if (pending.space === "chat") {
        if (!pending.admitted) {
          request.controller.abort();
          return;
        }
        await stopRun(request.id);
        return;
      }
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
      if (cause instanceof ApiError && cause.code === "already_completed")
        return;
      report(cause, (message) =>
        toast.add({
          type: "error",
          title: "停止生成失败 · " + message,
          timeout: 6500,
        }),
      );
    }
  }

  // Draft changes should not rebuild every message and attachment.
  const thread = useMemo(() => {
    // Only the view contains unfinished turns. Context, files and usage use committed messages.
    const history = prior.length
      ? [
          ...messages,
          ...prior.flatMap<AiChatMessage & { interruption?: string }>((job) => {
            const createdAt = new Date(job.startedAt).toISOString();
            return [
              {
                id: "question-" + job.id,
                role: "user" as const,
                content: job.content,
                model: "",
                createdAt,
              },
              {
                id: job.id,
                role: "assistant" as const,
                content: job.reply,
                model: "",
                createdAt,
                thinking: job.thinking,
                toolCalls: job.toolCalls,
                interruption: job.error || "生成已中断",
              },
            ];
          }),
        ].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      : messages;
    return turn
      ? [
          ...history,
          { role: "user" as const, id: "pending", content: turn.content },
          {
            role: "assistant" as const,
            id: turn.id,
            content: turn.reply,
          },
        ]
      : history;
  }, [messages, prior, turn]);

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

  const editDisabled = !!failed && (busy || dictation.listening || hasInput);
  const threadItems = useMemo(() => {
    async function copy(
      message: Pick<AiChatMessage, "id" | "role" | "content">,
      button: HTMLElement,
    ) {
      try {
        await copyChatMessage(message, button);
        setCopied(message.id);
      } catch (error) {
        logger.warn({
          event: "clipboard.copy_failed",
          ...errorFields(error, [message.content]),
        });
        toast.add({
          type: "error",
          title: "复制失败，请选中文字手动复制",
          timeout: 6500,
        });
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
          onClick={(event) => void copy(message, event.currentTarget)}
        >
          {done ? <Check /> : <Copy />}
        </Button>
      );
    }

    // Interrupted replies in the timeline have run IDs but no stored message.
    const committed = new Set(messages.map((message) => message.id));
    const branchButton = (id: string) =>
      space === "chat" &&
      session &&
      committed.has(id) && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="从此消息发起侧边聊天"
          title="从此消息发起侧边聊天"
          disabled={chatFiles.editing || sides.busy}
          onClick={() => void sides.create(id)}
        >
          <MessageSquarePlus />
        </Button>
      );
    // The failed reply owns the retry control below the memoized history.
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
                  files={turn.files}
                  {...(failed
                    ? { pending: failed.recovery?.kind ?? "failed" }
                    : pending?.admitted
                      ? { local: true }
                      : { pending: true })}
                />
              )}
              {message.content && (
                <Bubble align="end" variant="muted">
                  <BubbleContent className="whitespace-pre-wrap">
                    {message.content}
                  </BubbleContent>
                </Bubble>
              )}
              {(message.content || (message.id === "pending" && failed)) && (
                <MessageFooter className="px-0">
                  {message.id === "pending" && failed && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label="编辑问题"
                      title="编辑问题"
                      disabled={editDisabled}
                      onClick={() => {
                        patchConversation({
                          prior: failed.progress
                            ? [...prior, failed.progress]
                            : prior,
                          draft: failed.content,
                          files: failed.files,
                          failed: undefined,
                        });
                        textarea.current?.focus();
                      }}
                    >
                      <Pencil />
                    </Button>
                  )}
                  {message.content && copyButton(message)}
                </MessageFooter>
              )}
            </MessageContent>
          </Message>
        ) : (
          <AssistantReply
            viewport={viewport}
            reply={message.content}
            startedAt={
              message.id === pending?.id ? pending.startedAt : undefined
            }
            thinking={"model" in message ? message.thinking : undefined}
            toolCalls={"model" in message ? message.toolCalls : undefined}
            error={
              "interruption" in message &&
              typeof message.interruption === "string"
                ? message.interruption
                : undefined
            }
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
            {"model" in message && message.content && (
              <MessageFooter>
                {copyButton(message)}
                {branchButton(message.id)}
                <span className="truncate">{message.model}</span>
                {message.usage && <TurnUsage usage={message.usage} />}
              </MessageFooter>
            )}
          </AssistantReply>
        )}
      </MessageScrollerItem>
    ));
  }, [
    thread,
    messages,
    pending,
    turn,
    failed,
    prior,
    session?.id,
    space,
    trace,
    copied,
    busy,
    editDisabled,
    sides.busy,
    chatFiles.editing,
    pluginSession,
    dock.store,
  ]);

  const modelPicker = {
    models,
    disabled: composerDisabled,
    loading: modelsLoading,
    onSetup: setupModel,
    onChange: changeOptions,
    onEffortChange: (preferredEffort?: ReasoningEffort) =>
      patchConversation({ preferredEffort }),
  };
  const role = roleOptions.find(({ value }) => value === persona);
  const roleLabel =
    role?.label ??
    (roleLoadError ? "角色读取失败" : persona ? "角色不可用" : "无角色");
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
                value={persona}
                onValueChange={(value) => changeOptions({ persona: value })}
              >
                <DropdownMenuRadioItem value="" closeOnClick>
                  无角色
                </DropdownMenuRadioItem>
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
              <DropdownMenuItem
                disabled={chatFiles.editing}
                onClick={openRoleCatalog}
              >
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
    const active = section === "chat";
    return (
      <CollapsibleContent className="ai-chat-history-list" keepMounted>
        {historyPending ? (
          <p role="status">
            {historySearching ? "正在搜索…" : "正在加载历史…"}
          </p>
        ) : (
          <>
            {!chatHistory.loading &&
              !chatHistory.error &&
              historySessions.length === 0 && (
                <p>
                  {historySearching ? "没有找到匹配的对话" : "暂无历史对话"}
                </p>
              )}
            {historySessions.map(({ id, title, pinned, match }) => (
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
                ) : historyAction?.id === id &&
                  historyAction.kind === "delete" ? (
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
                      aria-current={
                        active && currentId === id ? "true" : undefined
                      }
                      disabled={navigationLocked || chatFiles.editing}
                      onClick={() => void openSession(id)}
                    >
                      <span className="ai-chat-history-title-text">
                        {activeJobs.get(id)?.state === "running" ? (
                          <Spinner
                            className="mr-1 inline size-3 align-middle"
                            role="status"
                            aria-label="正在生成"
                          />
                        ) : activeJobs.get(id)?.unread ? (
                          <span
                            className="mr-1 inline-block size-2 rounded-full bg-primary"
                            role="status"
                            aria-label="未读回复"
                          />
                        ) : null}
                        {title}
                      </span>
                      {match && (
                        <span className="ai-chat-history-match">{match}</span>
                      )}
                    </Button>
                    <ChatHistoryActions
                      title={title}
                      pinned={pinned}
                      disabled={
                        navigationLocked ||
                        chatFiles.editing ||
                        activeJobs.get(id)?.state === "running"
                      }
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
              </div>
            ))}
            {chatHistory.loading ? (
              <p role="status">
                {historySearching ? "正在搜索…" : "正在加载历史…"}
              </p>
            ) : chatHistory.error ? (
              <p role="alert">
                {chatHistory.error}{" "}
                <Button
                  variant="ghost"
                  type="button"
                  className="ai-chat-link"
                  onClick={chatHistory.retry}
                >
                  重试
                </Button>
              </p>
            ) : (
              chatHistory.nextCursor && (
                <Button
                  variant="ghost"
                  type="button"
                  className="ai-chat-link ai-chat-history-more"
                  onClick={chatHistory.loadMore}
                >
                  加载更早的对话
                </Button>
              )
            )}
          </>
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
  const moreBreadcrumb =
    section === "more" && moreTab
      ? {
          page:
            moreTab === "context" && moreEditingScope
              ? perceptionScopeCrumb(moreEditingScope)
              : chatMoreTabName(moreTab),
          trail: [
            { label: "更多" },
            ...(moreTab === "context" && moreEditingScope
              ? [
                  {
                    label: chatMoreTabName(moreTab),
                    onClick: () => setMoreEditingScope(null),
                  },
                ]
              : []),
          ],
        }
      : { page: pageLabel[section], trail: [] };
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
          page={moreBreadcrumb.page}
          trail={moreBreadcrumb.trail}
          onOpenOverview={() => {
            if (canLeaveChat()) onOpenOverview();
          }}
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
        {section === "chat" &&
          started &&
          !dock.surface.layout.expanded &&
          !closingDock && (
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
        {section === "mascot" && (
          <MascotChatProfile
            name={mascotName}
            skin={mascotSkin}
            config={config}
            modelPicker={modelPicker}
            modelError={Boolean(modelLoadError)}
          />
        )}
        <div ref={setChatToolbar} className="ai-chat-toolbar" />
      </header>

      <ChatSidebar
        id={historyId}
        selection={section === "chat" ? `chat:${currentId}` : section}
        layout={historySessions.map(({ id }) => id).join(",")}
      >
        <div className="ai-chat-sidebar-top">
          <SidebarTopAction
            icon={SquarePen}
            disabled={navigationLocked || chatFiles.editing}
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
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            className="ai-chat-history-section"
            render={<section aria-label="AI 聊天历史" />}
          >
            <ChatHistoryHeading
              searchOpen={historySearchOpen}
              query={chatHistory.query}
              onOpenChange={(open) => {
                if (open) setHistoryOpen(true);
                setHistorySearchOpen(open);
              }}
              onQueryChange={chatHistory.setQuery}
            />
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
                editingScope={moreEditingScope}
                onEditingScopeChange={setMoreEditingScope}
                config={config}
                mascotName={mascotName}
                schedule={{
                  selectedId: scheduledTaskId,
                  revision: scheduleRevision,
                  onSelect: setScheduledTaskId,
                  onOpenDiary: () => openSection("diary"),
                  onOpenProviders: () => onOpenProviders("default"),
                  onOpenChat: busy
                    ? undefined
                    : (run) => {
                        if (run.sessionId) void openSession(run.sessionId, run);
                      },
                  onChatUpdated: chatHistory.refresh,
                }}
                selectedRoleId={
                  roleSpace === "mascot"
                    ? config.selectedMascotPersona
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
              {jump && !jump.trajectory && !traceVisible && (
                <RunPosition
                  animate
                  request={jump}
                  messageId={jump.id}
                  viewport={viewport}
                />
              )}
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
                              error={failed.error}
                            >
                              <MessageFooter>
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label="重试"
                                  title="重试"
                                  disabled={
                                    !canSend ||
                                    hasInput ||
                                    failed.needsFiles ||
                                    (queueMode && !failed.recovery)
                                  }
                                  onClick={() => void send(failed)}
                                >
                                  <RotateCcw />
                                </Button>
                              </MessageFooter>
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
                  target={jump?.trajectory ? jump : undefined}
                  sessionId={conversations.chat.detail?.id}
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
            ) : !modelsLoading && !selected && modelOptions.length > 0 ? (
              <p className="ai-chat-notice">
                原绑定的模型不可用，请重新选择聊天模型。
              </p>
            ) : null}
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
            {pending?.reconnecting && !stopping && (
              <p className="ai-chat-notice" role="status">
                连接中断，正在重新连接
              </p>
            )}
            {pluginSession && (
              <ChatQueue
                key={pluginSession}
                queue={queue}
                running={!!pending || !!chatLoadingId}
                disabled={queueDisabled}
              />
            )}
            {space === "chat" && persona && !loadingId && (
              <Button
                variant="secondary"
                type="button"
                size="sm"
                className="mb-2 ml-2 max-w-[calc(100%-1rem)] rounded-full"
                aria-label={`取消角色：${roleLabel}`}
                title={`取消角色：${roleLabel}`}
                disabled={busy || queueMode}
                onClick={() => {
                  changeOptions({ persona: "" });
                  textarea.current?.focus({ preventScroll: true });
                }}
              >
                <span className="truncate">@{roleLabel}</span>
                <X data-icon="inline-end" />
              </Button>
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
                readOnly={Boolean(
                  (pending && !queueMode) || loadingId || queue.saving,
                )}
                disabled={composerDisabled}
                expandable
                label="聊天消息"
                placeholder={
                  queueMode
                    ? "排队发送追问"
                    : space === "mascot"
                      ? `询问${mascotName}`
                      : "询问 AI，@ 选角色"
                }
                roleMention={
                  section === "chat" && !queueMode
                    ? {
                        options: roleOptions,
                        onSelect: (value) => changeOptions({ persona: value }),
                      }
                    : undefined
                }
                onChange={(text) => {
                  patchConversation({ draft: text, notice: "" });
                  setError("");
                }}
                dictation={dictation}
                menu={!queueMode && chatOptions}
              >
                {selected &&
                  !loadingId &&
                  (space === "chat" || mascotConversation) && (
                    <ChatContextMeter messages={messages} models={models} />
                  )}
                <ChatModelSelect {...modelPicker} />
                {pending && !dictation.listening && !(queueMode && hasInput) ? (
                  <Button
                    variant="default"
                    size="icon"
                    type="button"
                    className="chat-tool"
                    aria-label={stopLabel}
                    title={stopLabel}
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
                    aria-label={sendLabel}
                    title={sendLabel}
                    disabled={queueMode ? !canQueue : !canSend && !canPrompt}
                  >
                    {queue.saving ? (
                      <Spinner />
                    ) : queueMode ? (
                      <ListPlus />
                    ) : (
                      <ArrowUp />
                    )}
                  </Button>
                )}
              </ChatMessageInput>
            </form>
          </div>
        </div>
        {!inConversation &&
          workspaceChat(
            section === "more"
              ? (moreTab ?? "mcp")
              : section === "diary"
                ? "mascot-diary"
                : section,
          )}
        {(section === "chat" || pendingSend?.space === "chat") && (
          <ChatPlugins
            uploadHost={uploadHost}
            sessionId={section === "chat" && !currentId ? "" : pluginSession}
            toolbar={
              dockToolbarActive && dockToolbar ? dockToolbar : chatToolbar
            }
            started={started}
            trajectory={traceVisible}
            overview={{
              assistant: role?.label,
              sides,
              onReloadBoard,
              dock,
              stream: trace,
              active: pending?.id,
              failedId: failed?.progress?.id,
              stop,
              dockChrome: setDockToolbar,
              toolbarOverDock,
              dockClosing: closingDock,
              locate: (id, trajectory = false) => {
                if (
                  !chatFiles.editing &&
                  (matchMedia("(max-width:1050px)").matches ||
                    dock.surface.layout.mode === "fullscreen")
                )
                  dock.collapse();
                setTraceOpen(trajectory);
                if (trajectory) setTraceVisited(true);
                setJump({ id, trajectory });
              },
            }}
            files={chatFiles}
            messages={messages}
          />
        )}
      </div>
    </section>
  );
}
