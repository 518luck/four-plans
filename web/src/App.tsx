import { preload } from "react-dom";
import WorkspaceContent from "./WorkspaceContent";
import PageLoading, { BrandMark } from "./PageLoading";
import NumberFlow from "@number-flow/react";
import { beijingDate } from "../../shared/planDates.mts";
import { personalityTuning } from "../../shared/mascotPersonalities.mts";
import { dateLabel } from "./dateLabels";
import { Progress, ProgressValue } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import ConfirmDialog from "./ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import {
  useCallback,
  lazy,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  CloudOff,
  Eye,
  EyeOff,
  GripVertical,
  MoveRight,
  LoaderCircle,
  LogOut,
  RotateCw,
  Monitor,
} from "lucide-react";
import {
  ArrowRight,
  Clock3,
  Flag,
  Focus,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Moon,
  Plus,
  Sun,
  Target,
} from "./icons";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import {
  BoopFaceMascot,
  type BoopFaceActivity,
  type BoopFaceUpdate,
} from "./interactions";
import {
  ApiError,
  jsonBody,
  purgeSelectedTrash,
  moveReviewPlans,
  type ReviewPlan,
  request,
  type Board,
  type Bucket,
  type Session,
  type Task,
  type DailyQuote,
} from "./api";
import {
  BUCKET_ORDER,
  PLAN_BUCKETS,
  type AccountUser,
  type BoardView,
  type Tag,
} from "../../shared/contracts";
import AccountAvatar from "./AccountAvatar";
import WorkspaceBreadcrumb from "./WorkspaceBreadcrumb";
import SidebarActivePill from "./SidebarActivePill";
import SidebarQuickRail, {
  MobileWorkspaceNavigation,
  healthNavigation,
  inHealthSection,
  isHealthView,
  isOtherView,
  isQuitView,
  navigation,
  otherNavigation,
  otherNavigationChildren,
  quitNavigation,
  workspaceNavigation,
  type View,
} from "./SidebarQuickRail";
import SidebarWidget, {
  isSidebarWidgetId,
  type SidebarWidgetId,
} from "./SidebarWidget";
import Modal from "./Modal";
import { preloadMarkdownEditor } from "./LazyMarkdownEditor";
import { DeferredSection, LoadFailure } from "./LazySection";
import { BoardUpdates } from "./boardUpdates";
import TaskRow from "./TaskRow";
import { useTaskDrag } from "./useTaskDrag";
import type { TagDraft } from "./TagDialog";
import BoardChatInput from "./BoardChatInput";
import StarSea from "./StarSea";
import RecurringCutoffSettings from "./RecurringCutoffSettings";
import type { RecurringPlanActions } from "./RecurringPanel";
import type { ChatDestination } from "./AiChatPage";
import type { SettingsTarget } from "./SettingsPage";
import { useSpeechSettings } from "./useSpeechSettings";
import { useMascotSettings } from "./useMascotSettings";
import { useScheduledChatNotices } from "./useScheduledChatNotices";
import { useMascotAppearance } from "./useMascotAppearance";
import {
  useThemePreferences,
  type ThemeMode,
  type ThemePalette,
} from "./useThemePreferences";
import { resetPlanWelcome } from "./usePlanOpening";
import { clearQuitWarningCache } from "./quitWarningCache";

const definitions = {
  today: {
    subtitle: "把最重要的事，落在今天",
    empty: "今天，先做好一件重要的事",
    hint: "写下可以直接开始的行动",
    action: "添加今天的行动",
    icon: Focus,
  },
  three: {
    subtitle: "为接下来的行动，留一点余地",
    empty: "给接下来的三天留个方向",
    hint: "放入近期行动，准备好后移到今天",
    action: "添加近期行动",
    icon: Clock3,
  },
  week: {
    subtitle: "用阶段成果，推进手头目标",
    empty: "这一周，你想完成什么？",
    hint: "写下 1–3 个希望达成的成果",
    action: "添加周计划",
    icon: Flag,
  },
  month: {
    subtitle: "看远一点，让每一步有方向",
    empty: "这个月，把精力放在哪里？",
    hint: "确定 1–3 个最重要的目标",
    action: "添加月计划",
    icon: Target,
  },
} as const;
// Motion needs a pixel value to correct the radius during layout animation.
const planCardRadius: Record<ThemePalette, number> = {
  "four-plans": 13,
  "base-vega": 14,
  "doom-64": 0,
};
const MascotSettingsPanel = lazy(() => import("./MascotSettingsPanel"));
const PlanReviewPanel = lazy(() => import("./PlanReviewPanel"));
const RecurringPanel = lazy(() => import("./RecurringPanel"));
function loadTaskEditor() {
  preloadMarkdownEditor();
  return import("./TaskEditor");
}
const TaskEditor = lazy(loadTaskEditor);
const TagManagement = lazy(() => import("./TagManagement"));
const StatisticsPanel = lazy(() => import("./StatisticsPanel"));
const loadQuitPanel = () => import("./QuitSmokingPanel");
const QuitSmokingPanel = lazy(loadQuitPanel);
const loadHealthPage = () => import("./HealthPage");
const HealthPage = lazy(loadHealthPage);
const SavingsPage = lazy(() => import("./SavingsPage"));
const BlogPage = lazy(() => import("./BlogPage"));
const DiaryPage = lazy(() => import("./DiaryPage"));
const SceneryLibrary = lazy(() => import("./life-map/SceneryLibrary"));
const LifeMapPage = lazy(() => import("./LifeMapPage"));
const SettingsPage = lazy(() => import("./SettingsPage"));
const AiChatPage = lazy(() => import("./AiChatPage"));

function ThemeToggle({
  mode,
  onChange,
}: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}) {
  const options = [
    { mode: "light", label: "浅色模式", icon: Sun },
    { mode: "dark", label: "深色模式", icon: Moon },
    { mode: "system", label: "根据系统", icon: Monitor },
  ] as const;

  return (
    <ToggleGroup
      aria-label="外观主题"
      className="floating-theme-toggle"
      value={[mode]}
      onValueChange={([next]) => {
        const selected = options.find((item) => item.mode === next);
        if (selected) onChange(selected.mode);
      }}
    >
      {options.map(({ mode: value, label, icon: Icon }) => (
        <ToggleGroupItem
          key={value}
          size="sm"
          value={value}
          aria-label={label}
          title={label}
        >
          <Icon />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

type Editor = {
  bucket: Bucket;
  task?: Task;
  fromReview?: boolean;
};

function Brand({
  mascot,
  onResetView,
}: {
  mascot?: ReactNode;
  onResetView?: () => void;
}) {
  const copy = (
    <>
      <strong>四格计划</strong>
      <small>把计划落在今天</small>
    </>
  );
  return (
    <div className="brand">
      {mascot ?? <BrandMark />}
      {onResetView ? (
        <Button
          variant="ghost"
          type="button"
          className="brand-copy brand-home-btn"
          title="回到今日计划总览"
          onClick={onResetView}
        >
          {copy}
        </Button>
      ) : (
        <div className="brand-copy">{copy}</div>
      )}
    </div>
  );
}

function AuthScreen({
  configured,
  onSuccess,
}: {
  configured: boolean;
  onSuccess: (user: AccountUser) => void;
}) {
  const [username, setUsername] = useState(configured ? "" : "我的计划");
  const [password, setPassword] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hasAccount, setHasAccount] = useState(configured);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const user = await request<AccountUser>(
        hasAccount ? "/api/login" : "/api/setup",
        {
          method: "POST",
          body: jsonBody({
            username,
            password,
            ...(!hasAccount ? { accessKey } : {}),
          }),
        },
      );
      onSuccess(user);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409)
        setHasAccount(true);
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <section className="auth-intro">
        <Brand />
        <div className="auth-copy">
          <span className="eyebrow">A LITTLE FOCUS, EVERY DAY</span>
          <h1>
            看见远处的目标，
            <br />
            做好今天的事情。
          </h1>
          <p>
            从月到周，从三天到今天。
            <br />
            让每一份计划，都有一个可以开始的地方。
          </p>
          <div className="auth-grid">
            {BUCKET_ORDER.map((bucket) => {
              const Icon = definitions[bucket].icon;
              return (
                <div className={`auth-mini ${bucket}`} key={bucket}>
                  <Icon size={22} />
                  <strong>{PLAN_BUCKETS[bucket].name}</strong>
                  <small>
                    {bucket === "today"
                      ? "具体行动"
                      : bucket === "three"
                        ? "近期候选"
                        : bucket === "week"
                          ? "阶段成果"
                          : "重点目标"}
                  </small>
                </div>
              );
            })}
          </div>
        </div>
        <span className="auth-foot">少量重点 · 每天重选 · 稳步向前</span>
      </section>
      <section className="auth-form-area">
        <Card className="auth-form">
          <CardHeader>
            <span className="form-symbol">
              <LayoutGrid />
            </span>
            <CardTitle role="heading" aria-level={2}>
              {hasAccount ? "欢迎回来" : "开启你的四格计划"}
            </CardTitle>
            <CardDescription>
              {hasAccount
                ? "登录后，继续推进你的计划。"
                : "先设置一个个人账号，保存你的计划。"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form id="account-auth" onSubmit={submit}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="auth-username">登录账号</FieldLabel>
                  <Input
                    id="auth-username"
                    name="username"
                    autoComplete="username"
                    required
                    maxLength={32}
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="输入登录账号"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="auth-password">密码</FieldLabel>
                  <InputGroup>
                    <InputGroupInput
                      id="auth-password"
                      name="password"
                      autoComplete={
                        hasAccount ? "current-password" : "new-password"
                      }
                      type={visible ? "text" : "password"}
                      required
                      minLength={1}
                      maxLength={72}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder={
                        hasAccount ? "输入密码" : "设置密码（1–72 位）"
                      }
                    />
                    <InputGroupAddon
                      align="inline-end"
                      className="[--action-inset:--spacing(0.5)]"
                    >
                      <InputGroupButton
                        size="icon-sm"
                        aria-label={visible ? "隐藏密码" : "显示密码"}
                        onClick={() => setVisible(!visible)}
                      >
                        {visible ? <EyeOff /> : <Eye />}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                </Field>
                {!hasAccount && (
                  <Field>
                    <FieldLabel htmlFor="auth-setup-key">初始化密钥</FieldLabel>
                    <Input
                      id="auth-setup-key"
                      type="password"
                      autoComplete="off"
                      required
                      value={accessKey}
                      onChange={(event) => setAccessKey(event.target.value)}
                      placeholder="由部署者提供，只在首次创建账号时使用"
                    />
                  </Field>
                )}
                {error && (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
              </FieldGroup>
            </form>
          </CardContent>
          <CardFooter className="flex-col gap-2">
            <Button
              form="account-auth"
              type="submit"
              className="w-full"
              disabled={busy}
            >
              {busy ? (
                <LoaderCircle className="spin" data-icon="inline-start" />
              ) : (
                <ArrowRight data-icon="inline-start" />
              )}
              {hasAccount ? "登录我的计划" : "创建账号，开始计划"}
            </Button>
            <small className="auth-note">
              同一个账号，在连接到同一服务的设备上使用。
            </small>
          </CardFooter>
        </Card>
      </section>
    </div>
  );
}

const linkedViews: readonly View[] = [
  "chat",
  "blog",
  "life-map",
  "life-map-assets",
  "life-map-places",
  "life-map-calendar",
  "savings",
  "savings-settings",
  "savings-ledger",
  ...healthNavigation.map(([key]) => key),
  ...quitNavigation.map(([key]) => key),
];

function linkedView() {
  return linkedViews.find((view) => location.hash === `#${view}`);
}

export default function App() {
  const reduceMotion = useReducedMotion();
  const mainContent = useRef<HTMLElement>(null);
  const [view, setView] = useState<View>(() => linkedView() ?? "board");
  const [personalDiaryOpened, setPersonalDiaryOpened] = useState(false);
  const [blogDirty, setBlogDirty] = useState(false);
  const inOther = isOtherView(view);
  const inHealth = inHealthSection(view);
  const section = inHealth ? "健康" : inOther ? "其他" : undefined;
  const [mapOpened, setMapOpened] = useState(view === "life-map");
  const inSavings =
    view === "savings" ||
    view === "savings-settings" ||
    view === "savings-ledger";
  const hideMascot =
    isHealthView(view) ||
    inSavings ||
    view === "life-map" ||
    view === "life-map-places" ||
    view === "life-map-calendar" ||
    view === "life-map-assets";
  const pageTitle = navigation.find(([key]) => key === view)![1];
  const parentView =
    inSavings && view !== "savings"
      ? "savings"
      : view === "quit-followups"
        ? "quit"
        : inHealth && view !== "health"
          ? "health"
          : undefined;
  useEffect(() => {
    if (view !== "life-map-assets") setMapOpened(view === "life-map");
    mainContent.current?.scrollTo({ top: 0, behavior: "auto" });
    window.scrollTo({ top: 0, behavior: "auto" });
    const previous = linkedView();
    if (view === previous) return;
    const url = linkedViews.includes(view)
      ? "#" + view
      : previous
        ? location.pathname + location.search
        : location.href;
    // Keep the previous page in history when entering, switching or leaving health.
    if (inHealth || (previous && inHealthSection(previous))) {
      history.pushState(view, "", url);
    } else {
      history.replaceState(view, "", url);
    }
  }, [view, inHealth]);
  useEffect(() => {
    function restore(event: PopStateEvent) {
      const page =
        linkedView() ?? navigation.find(([key]) => key === event.state)?.[0];
      if (!page) return;
      if (page === "diary") setPersonalDiaryOpened(true);
      setView(page);
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const appearance = useThemePreferences();
  const { theme } = appearance;
  const mascotAppearance = useMascotAppearance();
  const [chatDestination, setChatDestination] =
    useState<ChatDestination | null>(null);
  const [mascotSpeaking, setMascotSpeaking] = useState(false);
  const themeToggle = (
    <ThemeToggle mode={appearance.mode} onChange={appearance.setMode} />
  );
  const [session, setSession] = useState<Session | null>(null);
  const [initialError, setInitialError] = useState("");
  const [mascot, setMascot] = useState<{
    quit: BoopFaceActivity;
    aiChat: BoopFaceActivity;
    feedback?: { id: number; action: NonNullable<BoopFaceUpdate["action"]> };
  }>({ quit: {}, aiChat: {} });
  const [replyAnchor, setReplyAnchor] = useState<HTMLDivElement | null>(null);
  const [diaryMonthSlot, setDiaryMonthSlot] = useState<HTMLDivElement | null>(
    null,
  );
  const [pageActions, setPageActions] = useState<HTMLDivElement | null>(null);
  const [pageNavigation, setPageNavigation] = useState<HTMLElement | null>(
    null,
  );
  const [settingsTarget, setSettingsTarget] = useState<SettingsTarget>();
  const clearSettingsTarget = useCallback(
    () => setSettingsTarget(undefined),
    [],
  );
  const playTaskDoneMascot = useRef<(() => void) | null>(null);
  const updateMascotActivity = useCallback(
    (source: "quit" | "aiChat", update: BoopFaceUpdate) => {
      setMascot((current) => {
        const activity = current[source];
        const {
          waiting = activity.waiting,
          typing = activity.typing,
          listening = activity.listening,
          action,
        } = update;
        if (
          !action &&
          waiting === activity.waiting &&
          listening === activity.listening &&
          typing === activity.typing
        )
          return current;
        return {
          ...current,
          [source]: { waiting, typing, listening },
          feedback: action
            ? { id: (current.feedback?.id ?? 0) + 1, action }
            : current.feedback,
        };
      });
    },
    [],
  );
  const updateMascot = useCallback(
    (update: BoopFaceUpdate) => updateMascotActivity("quit", update),
    [updateMascotActivity],
  );
  const updateAiChatMascot = useCallback(
    (update: BoopFaceUpdate) => updateMascotActivity("aiChat", update),
    [updateMascotActivity],
  );
  const anchor = beijingDate();
  const [board, setBoard] = useState<Board | null>(null);
  const boardUpdates = useRef(new BoardUpdates());
  const sessionGeneration = useRef(0);
  const [expandedBucket, setExpandedBucket] = useState<Bucket | null>(null);
  const boardGrid = useRef<HTMLElement>(null);
  const revealFrame = useRef<number | null>(null);
  const revealTimer = useRef<number | undefined>(undefined);
  const [sync, setSync] = useState<"loading" | "saving" | "synced" | "offline">(
    "loading",
  );
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const sequence = useRef(0);
  const lastBoardSequence = useRef(0);
  const refreshStatistics = useRef<(() => void) | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [remove, setRemove] = useState<Task | null>(null);
  const currentBoard = board?.date === anchor ? board : null;
  const updatingTaskIdsRef = useRef<Set<string>>(new Set());
  const [updatingTaskIds, setUpdatingTaskIds] = useState<Set<string>>(
    () => new Set(),
  );
  const boardRef = useRef<Board | null>(null);
  boardRef.current = board;
  const displayBoard = useCallback(() => {
    const next = boardUpdates.current.snapshot();
    boardRef.current = next;
    setBoard(next);
  }, []);
  const clearBoard = useCallback(() => {
    ++sessionGeneration.current;
    ++sequence.current;
    boardUpdates.current.clear();
    updatingTaskIdsRef.current.clear();
    setUpdatingTaskIds(new Set());
    busyRef.current = false;
    setBusy(false);
    setEditor(null);
    setRemove(null);
    setMascot({ quit: {}, aiChat: {} });
    setBlogDirty(false);
    setSettingsTarget(undefined);
    displayBoard();
  }, [displayBoard]);
  const {
    activeDrag,
    dropBucket,
    dragPreview,
    isDragging,
    startDrag,
    moveDrag,
    finishDrag,
    endDrag,
  } = useTaskDrag(desktopScrollPane, moveTask);
  const [showRules, setShowRules] = useState(false);
  const [adviceConfigVersion, setAdviceConfigVersion] = useState(0);
  const [dailyQuote, setDailyQuote] = useState<DailyQuote | null>(null);
  const [refreshingQuote, setRefreshingQuote] = useState(false);
  const [sidebarWidget, setSidebarWidget] = useState<SidebarWidgetId>(() => {
    try {
      const saved = localStorage.getItem("four-plans-sidebar-widget");
      if (isSidebarWidgetId(saved)) return saved;
    } catch {}
    return "week";
  });
  function changeSidebarWidget(widget: SidebarWidgetId) {
    setSidebarWidget(widget);
    try {
      localStorage.setItem("four-plans-sidebar-widget", widget);
    } catch {}
  }
  const [autoRipple, setAutoRipple] = useState(() => {
    try {
      return localStorage.getItem("four-plans-auto-ripple") !== "off";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("four-plans-auto-ripple", autoRipple ? "on" : "off");
    } catch {}
  }, [autoRipple]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === "four-plans-auto-ripple")
        setAutoRipple(event.newValue !== "off");
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const [completedExpanded, setCompletedExpanded] = useState<
    Record<Bucket, boolean>
  >({ today: true, three: true, week: true, month: true });
  const notify = useCallback((text: string, error = false) => {
    toast.add({
      title: text,
      type: error ? "error" : "success",
      timeout: error ? 6500 : 3500,
    });
  }, []);
  const handleSessionExpired = useCallback(() => {
    setSession({ configured: true, user: null });
    clearBoard();
    notify("登录已过期，请重新登录", true);
  }, [clearBoard, notify]);
  const bootstrap = useCallback(async () => {
    setInitialError("");
    try {
      setSession(await request<Session>("/api/session"));
    } catch (error) {
      setInitialError((error as Error).message);
    }
  }, []);
  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);
  function desktopScrollPane() {
    return window.matchMedia("(width > 900px)").matches
      ? mainContent.current
      : null;
  }
  function revealExpandedCard() {
    window.clearTimeout(revealTimer.current);
    revealTimer.current = undefined;
    if (revealFrame.current !== null) cancelAnimationFrame(revealFrame.current);
    // Read after projection transforms have been cleared on the whole layout tree.
    revealFrame.current = requestAnimationFrame(() => {
      revealFrame.current = requestAnimationFrame(() => {
        revealFrame.current = null;
        const card =
          boardGrid.current?.querySelector<HTMLElement>(".is-expanded");
        if (!card) return;
        const top = card.getBoundingClientRect().top;
        const pane = desktopScrollPane()?.getBoundingClientRect();
        if (
          top < (pane?.top ?? 0) + 16 ||
          top >= (pane?.bottom ?? window.innerHeight) - 80
        )
          card.scrollIntoView({
            block: "start",
            behavior: reduceMotion ? "auto" : "smooth",
          });
      });
    });
  }
  useEffect(
    () => () => {
      if (revealFrame.current !== null)
        cancelAnimationFrame(revealFrame.current);
    },
    [],
  );
  useEffect(() => {
    if (!expandedBucket) return;
    if (reduceMotion) {
      revealExpandedCard();
      return;
    }
    // Motion may skip layout animations during a viewport resize.
    const timer = window.setTimeout(revealExpandedCard, 550);
    revealTimer.current = timer;
    return () => window.clearTimeout(timer);
  }, [expandedBucket, reduceMotion]);
  const username = session?.user?.username;
  const openScheduledChat = useCallback((taskId: string) => {
    setChatDestination({ section: "schedule", taskId });
    setView("chat");
  }, []);
  useScheduledChatNotices(username, openScheduledChat, handleSessionExpired);
  const speechSettings = useSpeechSettings(
    username,
    handleSessionExpired,
    sessionGeneration,
  );
  const mascotSettings = useMascotSettings(
    username,
    handleSessionExpired,
    sessionGeneration,
  );
  const personalityLabel =
    mascotSettings.selectedPersonality &&
    personalityTuning(
      mascotSettings.selectedPersonality,
      mascotSettings.settings?.personalityOverrides,
    ).label;
  const needsQuote =
    view === "board" && dailyQuote?.date !== anchor && !refreshingQuote;
  useEffect(() => {
    if (!username) {
      setDailyQuote(null);
      return;
    }
    if (!needsQuote) return;
    const controller = new AbortController();
    let active = true;
    void request<DailyQuote>("/api/quote", {
      signal: controller.signal,
      timeoutMs: 8000,
    })
      .then((q) => {
        if (active) setDailyQuote(q);
      })
      .catch(() => {
        if (active)
          setDailyQuote({
            date: anchor,
            text: "每天向前一点，也是一种坚持。",
            author: "",
            source: "内置文案",
            fallback: true,
          });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [username, anchor, needsQuote]);

  async function refreshQuote() {
    if (refreshingQuote) return;
    const generation = sessionGeneration.current;
    setRefreshingQuote(true);
    try {
      const previous =
        dailyQuote?.date === anchor
          ? dailyQuote
          : await request<DailyQuote>("/api/quote", { timeoutMs: 8000 });
      if (generation !== sessionGeneration.current) return;
      const quote = await request<DailyQuote>("/api/quote", {
        method: "POST",
        body: jsonBody({ text: previous.text }),
        timeoutMs: 8000,
      });
      if (generation === sessionGeneration.current) setDailyQuote(quote);
    } catch (error) {
      if (generation !== sessionGeneration.current) return;
      if (error instanceof ApiError && error.status === 401) {
        handleSessionExpired();
      } else {
        notify("暂时无法刷新语录，请稍后重试", true);
      }
    } finally {
      setRefreshingQuote(false);
    }
  }

  const includeTagRelations = view === "tags";
  const loadBoard = useCallback(async () => {
    if (!username) return false;
    const current = ++sequence.current;
    try {
      const data = await request<Board>(
        `/api/board?date=${beijingDate()}${includeTagRelations ? "&tagRelations=1" : ""}`,
      );
      if (current !== sequence.current)
        return lastBoardSequence.current > current;
      lastBoardSequence.current = current;
      boardUpdates.current.replace(data);
      refreshStatistics.current?.();
      displayBoard();
      setSync(updatingTaskIdsRef.current.size ? "saving" : "synced");
      return true;
    } catch (error) {
      if (current !== sequence.current)
        return lastBoardSequence.current > current;
      if (error instanceof ApiError && error.status === 401)
        handleSessionExpired();
      else setSync("offline");
      return false;
    }
  }, [displayBoard, handleSessionExpired, includeTagRelations, username]);
  const loadBoardRef = useRef(loadBoard);
  loadBoardRef.current = loadBoard;

  useEffect(() => {
    if (!username) return;
    setSync("loading");
    // Focus and visibilitychange usually arrive together when a tab returns.
    let refreshing = false;
    async function refreshBoard() {
      refreshing = true;
      try {
        await loadBoard();
      } finally {
        refreshing = false;
      }
    }
    void refreshBoard();
    const refresh = () => {
      if (
        !refreshing &&
        !isDragging() &&
        !busyRef.current &&
        updatingTaskIdsRef.current.size === 0 &&
        document.visibilityState === "visible"
      )
        void refreshBoard();
    };
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      ++sequence.current;
      clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [isDragging, loadBoard, username]);

  async function mutate(
    operation: () => Promise<unknown>,
    message: string,
  ): Promise<boolean> {
    if (busyRef.current) return false;
    const generation = sessionGeneration.current;
    ++sequence.current;
    busyRef.current = true;
    setBusy(true);
    setSync("saving");
    try {
      await operation();
      if (generation !== sessionGeneration.current) return false;
      const refreshed = await loadBoardRef.current();
      if (generation !== sessionGeneration.current) return false;
      notify(
        refreshed ? message : "已保存；暂时无法刷新，请稍后重试",
        !refreshed,
      );
      return true;
    } catch (error) {
      if (generation !== sessionGeneration.current) return false;
      if (error instanceof ApiError && error.status === 401) {
        setSession({ configured: true, user: null });
        clearBoard();
      } else await loadBoardRef.current();
      if (generation === sessionGeneration.current)
        notify((error as Error).message, true);
      return false;
    } finally {
      if (generation === sessionGeneration.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  async function saveTag(
    { id, scope, name, color, description }: TagDraft,
    allowRename = false,
  ) {
    const generation = sessionGeneration.current;
    try {
      const tag = await request<Tag>(id ? `/api/tags/${id}` : "/api/tags", {
        method: id ? "PATCH" : "POST",
        body: jsonBody(
          id && !allowRename ? { color } : { scope, name, color, description },
        ),
      });
      if (generation === sessionGeneration.current) {
        boardUpdates.current.setTag(tag);
        displayBoard();
        void loadBoardRef.current();
      }
      return tag;
    } catch (error) {
      if (
        generation === sessionGeneration.current &&
        error instanceof ApiError &&
        error.status === 401
      ) {
        handleSessionExpired();
      }
      throw error;
    }
  }

  async function update(
    task: Task,
    change: Partial<Task>,
    message: string,
    displayedIn: Bucket = task.bucket,
  ): Promise<boolean> {
    if (updatingTaskIdsRef.current.has(task.id)) return false;

    if (change.done === true && !task.done) {
      playTaskDoneMascot.current?.();
      const words = [
        "又向前走了一步。",
        "今天的努力，已经留下了记录。",
        "小小的完成，也值得肯定。",
      ];
      message = `已完成 · ${words[(boardRef.current?.statistics.completedPlans || 0) % words.length]}`;
      const targetBucket = change.bucket || displayedIn;
      setCompletedExpanded((exp) =>
        exp[targetBucket] ? exp : { ...exp, [targetBucket]: true },
      );
    }

    // A refresh started before this write must not overwrite its local state.
    ++sequence.current;
    const generation = sessionGeneration.current;
    boardUpdates.current.begin(task, change);
    displayBoard();
    setSync("saving");
    updatingTaskIdsRef.current.add(task.id);
    setUpdatingTaskIds(new Set(updatingTaskIdsRef.current));

    let saved = false;
    let failure: Error | undefined;
    try {
      const serverTask = await request<Task>(`/api/tasks/${task.id}`, {
        method: "PATCH",
        body: jsonBody({ version: task.version, ...change }),
      });
      if (generation !== sessionGeneration.current) return false;
      ++sequence.current;
      boardUpdates.current.finish(task.id, serverTask);
      saved = true;
    } catch (error) {
      if (generation !== sessionGeneration.current) return false;
      ++sequence.current;
      boardUpdates.current.finish(task.id);
      failure = error as Error;
      if (error instanceof ApiError && error.status === 401) {
        setSession({ configured: true, user: null });
        clearBoard();
        notify(failure.message, true);
        return false;
      }
    }
    displayBoard();

    // Refresh placement and statistics after the server confirms the write.
    const refreshed = await loadBoardRef.current();
    if (generation !== sessionGeneration.current) return false;
    updatingTaskIdsRef.current.delete(task.id);
    setUpdatingTaskIds(new Set(updatingTaskIdsRef.current));
    setSync(
      updatingTaskIdsRef.current.size
        ? "saving"
        : refreshed
          ? "synced"
          : "offline",
    );
    if (failure) {
      notify(failure.message, true);
    } else {
      const refreshingElsewhere = updatingTaskIdsRef.current.size > 0;
      notify(
        refreshed || refreshingElsewhere
          ? message
          : "已保存；暂时无法刷新，请稍后重试",
        !refreshed && !refreshingElsewhere,
      );
    }
    return saved;
  }
  async function moveTask(task: Task, bucket: Bucket, date: string) {
    if (
      busyRef.current ||
      !currentBoard ||
      updatingTaskIdsRef.current.has(task.id)
    )
      return false;
    // A custom deadline can place a plan outside its saved bucket.
    const saved = await update(
      task,
      { bucket, date, deadline: "" },
      `已移到${PLAN_BUCKETS[bucket].name}`,
    );
    if (saved && task.done)
      setCompletedExpanded((expanded) => ({ ...expanded, [bucket]: true }));
    return saved;
  }
  function navigate(nextView: View) {
    if (nextView === "chat") setChatDestination({ section: "chat" });
    if (nextView === "diary") setPersonalDiaryOpened(true);
    if (nextView === view) return;
    // Start the import during navigation. LazySection handles any failure.
    if (isHealthView(nextView)) void loadHealthPage().catch(() => {});
    if (isQuitView(nextView)) void loadQuitPanel().catch(() => {});
    setView(nextView);
  }
  function resetView() {
    if (view === "board" && expandedBucket === null) return;
    setView("board");
    setExpandedBucket(null);
  }
  function applyBoardView({
    focus,
    completed,
    refreshQuote: refresh,
  }: BoardView) {
    if (focus || completed) navigate("board");
    if (focus) setExpandedBucket(focus === "all" ? null : focus);
    if (completed)
      setCompletedExpanded((current) => ({
        ...current,
        [completed.bucket]: completed.expanded,
      }));
    if (refresh) void refreshQuote();
  }
  async function logout() {
    try {
      await request("/api/logout", { method: "POST" });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) {
        notify((error as Error).message, true);
        return;
      }
    }
    setSession({ configured: true, user: null });
    clearBoard();
    clearQuitWarningCache();
    setExpandedBucket(null);
    endDrag();
    setDailyQuote(null);
    setView("board");
  }
  if (!session)
    return (
      <div className="loading-page">
        {themeToggle}
        {initialError ? (
          <LoadFailure />
        ) : (
          <PageLoading>正在打开你的计划…</PageLoading>
        )}
      </div>
    );
  if (!session.user)
    return (
      <>
        {themeToggle}
        <AuthScreen
          key={String(session.configured)}
          configured={session.configured}
          onSuccess={(user) => {
            resetPlanWelcome(user.username);
            setSession({ configured: true, user });
          }}
        />
      </>
    );

  // 首屏插图与页面脚本并行下载。其余图片由对应页面按需请求。
  if (view === "health") {
    const groups =
      theme === "dark"
        ? new URL("./assets/health-groups-dark.avif", import.meta.url)
        : new URL("./assets/health-groups.avif", import.meta.url);
    preload(groups.href, { as: "image", fetchPriority: "high" });
  }
  if (view === "quit") {
    const poster = new URL("./assets/quit-lung.avif", import.meta.url);
    preload(poster.href, { as: "image", fetchPriority: "high" });
  }

  function movePlans(items: ReviewPlan[], toShelf: boolean) {
    return mutate(
      () => moveReviewPlans(items, toShelf),
      `已将 ${items.length} 项计划移入${toShelf ? "搁置箱" : "回收站"}`,
    );
  }

  const recurringActions: RecurringPlanActions = {
    busy,
    onReloadBoard: () => void loadBoard(),
    onDelete: (plan) =>
      mutate(
        () =>
          request(`/api/recurring/${plan.id}`, {
            method: "DELETE",
            body: jsonBody({ version: plan.version }),
          }),
        "持久计划已删除",
      ),
    onSave: (plan, input) =>
      mutate(
        () =>
          request(plan ? `/api/recurring/${plan.id}` : "/api/recurring", {
            method: plan ? "PATCH" : "POST",
            body: jsonBody(plan ? { version: plan.version, ...input } : input),
          }),
        plan
          ? plan.status === "stopped"
            ? "目标已更新"
            : "目标已更新，明日起生效"
          : "持久目标已创建",
      ),
  };
  const planTags = board?.tags.filter((tag) => tag.scope === "plan") ?? [];
  const tagsById = new Map(planTags.map((tag) => [tag.id, tag]));
  const todayTasks = currentBoard?.buckets.today || [];
  const todayFocus = todayTasks.find((task) => !task.done);
  const completedToday = todayTasks.filter((task) => task.done).length;
  const ratio = todayTasks.length
    ? Math.round((completedToday / todayTasks.length) * 100)
    : 0;
  const row = (task: Task, bucket: Bucket) => {
    const isTaskUpdating = updatingTaskIds.has(task.id);
    return (
      <TaskRow
        key={task.id}
        task={task}
        tags={task.tagIds
          .map((id) => tagsById.get(id))
          .filter((tag) => tag !== undefined)}
        bucket={bucket}
        anchor={anchor}
        busy={busy || isTaskUpdating}
        isUpdating={isTaskUpdating}
        onToggle={() =>
          void update(
            task,
            { done: !task.done },
            task.done ? "已恢复为未完成" : "又完成了一步",
            bucket,
          )
        }
        onImportanceChange={(importance) =>
          void update(task, { importance }, `重要程度已设为 ${importance} 星`)
        }
        onEdit={() => setEditor({ bucket: task.bucket, task })}
        onSaveDeadline={(deadline) =>
          update(task, { deadline }, "剩余天数已更新")
        }
        onShelve={() => void movePlans([{ source: "task", plan: task }], true)}
        onDelete={() => setRemove(task)}
        dragging={activeDrag?.task.id === task.id}
        onPointerDown={(event) => {
          if (!busyRef.current && !isTaskUpdating && currentBoard)
            startDrag(event, task, bucket, anchor);
        }}
        onPointerMove={moveDrag}
        onPointerUp={finishDrag}
        onPointerCancel={endDrag}
      />
    );
  };

  function openSettingsSection(
    section: SettingsTarget["section"],
    providerKind?: SettingsTarget["providerKind"],
  ) {
    setSettingsTarget({ section, providerKind });
    navigate("settings");
  }

  function navButton(
    [key, label, Icon]: (typeof navigation)[number],
    mobile = false,
    compact = false,
  ) {
    const active = view === key;
    return (
      <Button
        variant="ghost"
        key={key}
        type="button"
        className={`nav-item${active ? " active" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => navigate(key)}
      >
        {active && !mobile && <SidebarActivePill />}
        <Icon size={mobile ? 16 : compact ? 15 : 18} aria-hidden="true" />
        {mobile && key === "savings-settings" ? "攒钱设置" : label}
        {active && !mobile && <span className="nav-active-dot" />}
      </Button>
    );
  }

  function sectionNavItems(mobile = false) {
    function group(
      item: (typeof navigation)[number],
      children: readonly (typeof navigation)[number][],
    ) {
      if (!children.length) return navButton(item, mobile);
      return (
        <div key={item[0]} className="section-nav-group">
          {navButton(item, mobile)}
          <div
            className="section-nav-children"
            role="group"
            aria-label={item[1] + "子菜单"}
          >
            {children.map((child) => navButton(child, mobile, true))}
          </div>
        </div>
      );
    }
    if (inHealth)
      return (
        <>
          {healthNavigation.map((item) => navButton(item, mobile))}
          {group(quitNavigation[0], [quitNavigation[1]])}
        </>
      );
    return otherNavigation.map((item) =>
      group(item, otherNavigationChildren[item[0]]),
    );
  }

  const pageLoading = <PageLoading>正在打开{pageTitle}…</PageLoading>;
  return (
    <div className={view === "chat" ? "app-shell is-ai-chat" : "app-shell"}>
      <SidebarQuickRail
        view={view}
        user={session.user}
        appearance={appearance}
        onNavigate={navigate}
        onShowRules={() => setShowRules(true)}
        onOpenProfile={() => openSettingsSection("profile")}
        onLogout={() => void logout()}
      />
      <div className="workspace-masthead">
        <Brand
          mascot={
            <div
              className="mascot-reply-anchor"
              ref={setReplyAnchor}
              aria-live="polite"
            >
              <BoopFaceMascot
                ref={playTaskDoneMascot}
                name={mascotAppearance.name}
                skin={mascotAppearance.skins[theme]}
                expressions={mascotAppearance.expressions}
                rules={mascotAppearance.rules}
                listening={mascot.aiChat.listening}
                speaking={mascotSpeaking}
                waiting={mascot.aiChat.waiting || mascot.quit.waiting}
                typing={mascot.aiChat.typing || mascot.quit.typing}
                feedback={mascot.feedback}
                onOpenAssistant={
                  view === "chat"
                    ? () => setChatDestination({ section: "mascot" })
                    : undefined
                }
              />
              {personalityLabel && (
                <Badge
                  variant="secondary"
                  className="pointer-events-none absolute top-full left-1/2 h-4.5 min-w-9 -translate-x-1/2 -translate-y-2 px-1 shadow-xs ring-1 ring-foreground/10"
                >
                  <span className="sr-only">当前性格：</span>
                  <span className="max-w-14 truncate" title={personalityLabel}>
                    {personalityLabel}
                  </span>
                </Badge>
              )}
            </div>
          }
          onResetView={resetView}
        />
        <div className="user-profile">
          <Button
            variant="ghost"
            className="profile-open"
            aria-label="打开个人设置"
            onClick={() => openSettingsSection("profile")}
          >
            <AccountAvatar user={session.user} />
            <div>
              <strong>
                {session.user.displayName || session.user.username}
              </strong>
            </div>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="退出登录"
            onClick={() => void logout()}
          >
            <LogOut size={16} />
          </Button>
        </div>
      </div>
      <div className="workspace">
        <aside className="sidebar">
          {view === "board" && (
            <SidebarWidget
              kind={sidebarWidget}
              date={anchor}
              board={currentBoard}
            />
          )}
          {view === "diary" && (
            <div
              ref={setDiaryMonthSlot}
              className="sidebar-widget diary-month-slot"
            />
          )}
          <div className="sidebar-section-label">
            {view === "settings" || view === "blog"
              ? pageTitle
              : (section ?? "我的空间")}
          </div>
          {view === "settings" || view === "blog" ? (
            <nav
              key={view}
              ref={setPageNavigation}
              className={view === "settings" ? "settings-nav" : undefined}
              aria-label={view === "settings" ? "设置分组" : "博客文章"}
            />
          ) : section ? (
            <nav key={section} aria-label={section + "分组"}>
              {sectionNavItems()}
            </nav>
          ) : (
            <nav key="plans" aria-label="主导航">
              {workspaceNavigation.map((item) => navButton(item))}
            </nav>
          )}
        </aside>
        <header className="page-header workspace-header">
          <WorkspaceBreadcrumb
            page={pageTitle}
            parent={
              parentView === "health"
                ? "健康"
                : navigation.find(([key]) => key === parentView)?.[1]
            }
            onOpenParent={parentView && (() => navigate(parentView))}
            onOpenOverview={resetView}
          />
          {(view === "blog" || view === "diary") && (
            <div
              ref={setPageActions}
              className={
                view === "blog"
                  ? "blog-actions ml-auto flex items-center gap-1 empty:hidden"
                  : "diary-actions ml-auto empty:hidden"
              }
            />
          )}
          <MobileWorkspaceNavigation
            view={view}
            onNavigate={navigate}
            onShowRules={() => setShowRules(true)}
          />
        </header>
        <main ref={mainContent} className="main-content" tabIndex={0}>
          {section && (
            <nav
              className="mobile-section-navigation"
              data-section={section}
              aria-label={section + "分组"}
            >
              {sectionNavItems(true)}
            </nav>
          )}
          {view === "chat" && (
            <DeferredSection fallback={pageLoading}>
              <AiChatPage
                username={session.user.username}
                config={mascotSettings}
                mascotName={mascotAppearance.name}
                mascotSkin={mascotAppearance.skins[theme]}
                destination={chatDestination}
                onDestinationOpened={() => setChatDestination(null)}
                onReloadBoard={() => void loadBoard()}
                onBoardView={applyBoardView}
                assistantSettings={(voiceProviderId, onManageRoles) => (
                  <DeferredSection
                    fallback={<PageLoading>正在打开助手配置…</PageLoading>}
                  >
                    <MascotSettingsPanel
                      speechSettings={speechSettings}
                      voiceProviderId={voiceProviderId}
                      onManageRoles={onManageRoles}
                      onOpenProviders={() =>
                        openSettingsSection("llm-providers", "speech")
                      }
                      appearance={mascotAppearance}
                      theme={theme}
                      config={mascotSettings}
                    />
                  </DeferredSection>
                )}
                onOpenOverview={resetView}
                onOpenProviders={() => openSettingsSection("llm-providers")}
                onMascotChange={updateAiChatMascot}
                onUnauthorized={handleSessionExpired}
              />
            </DeferredSection>
          )}
          <WorkspaceContent hidden={view === "chat"}>
            {personalDiaryOpened && (
              <div className="personal-diary-wrap" hidden={view !== "diary"}>
                <DeferredSection fallback={pageLoading}>
                  <DiaryPage
                    kind="personal"
                    theme={theme}
                    actionsContainer={view === "diary" ? pageActions : null}
                    monthContainer={diaryMonthSlot}
                    active={view === "diary"}
                    onUnauthorized={handleSessionExpired}
                  />
                </DeferredSection>
              </div>
            )}
            {(view === "blog" || blogDirty) && (
              <DeferredSection fallback={pageLoading}>
                <BlogPage
                  active={view === "blog"}
                  dirty={blogDirty}
                  onDirtyChange={setBlogDirty}
                  tags={board?.tags.filter((tag) => tag.scope === "blog")}
                  onSaveTag={saveTag}
                  actionsContainer={view === "blog" ? pageActions : null}
                  navigationContainer={pageNavigation}
                  onUnauthorized={handleSessionExpired}
                />
              </DeferredSection>
            )}
            {view === "diary" ||
            view === "chat" ||
            view === "blog" ? null : view === "recurring" ? (
              <DeferredSection key="recurring" fallback={pageLoading}>
                <RecurringPanel
                  plans={board?.recurringPlans}
                  recurringDate={board?.recurringDate ?? anchor}
                  loading={sync === "loading"}
                  {...recurringActions}
                />
              </DeferredSection>
            ) : view === "statistics" ? (
              <DeferredSection key="statistics" fallback={pageLoading}>
                <StatisticsPanel
                  ref={refreshStatistics}
                  statistics={board?.statistics}
                  autoRipple={autoRipple}
                  loading={sync === "loading"}
                  onRetry={() => void loadBoard()}
                  onOpenToday={() => navigate("board")}
                />
              </DeferredSection>
            ) : view === "review" ? (
              <DeferredSection key="review" fallback={pageLoading}>
                <PlanReviewPanel
                  board={currentBoard}
                  offline={sync === "offline"}
                  onRetry={() => void loadBoard()}
                  onEdit={(task) =>
                    setEditor({ bucket: task.bucket, task, fromReview: true })
                  }
                  onRestore={(task, bucket) =>
                    void mutate(
                      () =>
                        request(
                          `/api/${task.shelvedAt ? "shelved" : "trash"}/${task.id}/restore`,
                          {
                            method: "POST",
                            body: jsonBody({ version: task.version, bucket }),
                          },
                        ),
                      "计划已恢复",
                    )
                  }
                  onRestoreRecurring={(plan, schedule) =>
                    mutate(
                      () =>
                        request(`/api/recurring/${plan.id}/restore`, {
                          method: "POST",
                          body: jsonBody({
                            version: plan.version,
                            ...schedule,
                          }),
                        }),
                      "持久计划已恢复",
                    )
                  }
                  onMove={movePlans}
                  onPurgeSelected={(items) =>
                    mutate(
                      () => purgeSelectedTrash(items),
                      `已永久删除 ${items.length} 项计划`,
                    )
                  }
                  recurringActions={recurringActions}
                />
              </DeferredSection>
            ) : view === "tags" ? (
              <DeferredSection key="tags" fallback={pageLoading}>
                <TagManagement
                  tags={board?.tags}
                  taskRelations={board?.taskTagRelations}
                  blogRelations={board?.blogTagRelations}
                  offline={sync === "offline"}
                  busy={busy}
                  onRetry={() => void loadBoard()}
                  onSave={(draft) => saveTag(draft, true)}
                  onDelete={(ids) =>
                    mutate(
                      () =>
                        request("/api/tags", {
                          method: "DELETE",
                          body: jsonBody({ ids }),
                        }),
                      `已删除 ${ids.length} 个标签`,
                    )
                  }
                />
              </DeferredSection>
            ) : view === "life-map" ||
              view === "life-map-places" ||
              view === "life-map-calendar" ||
              view === "life-map-assets" ? (
              <>
                {(view !== "life-map-assets" || mapOpened) && (
                  <div hidden={view === "life-map-assets"}>
                    <DeferredSection fallback={pageLoading}>
                      <LifeMapPage
                        showingPlaces={view === "life-map-places"}
                        showingCalendar={view === "life-map-calendar"}
                        onNavigate={navigate}
                        username={session.user.username}
                        dark={theme === "dark"}
                        board={currentBoard}
                        onUnauthorized={handleSessionExpired}
                        onNotify={notify}
                      />
                    </DeferredSection>
                  </div>
                )}
                {view === "life-map-assets" && (
                  <DeferredSection fallback={pageLoading}>
                    <SceneryLibrary
                      username={session.user.username}
                      dark={theme === "dark"}
                      onNotify={notify}
                    />
                  </DeferredSection>
                )}
              </>
            ) : isHealthView(view) ? (
              <DeferredSection key="health" fallback={pageLoading}>
                <HealthPage
                  view={view}
                  onNavigate={navigate}
                  onUnauthorized={handleSessionExpired}
                  onNotify={notify}
                />
              </DeferredSection>
            ) : inSavings ? (
              <DeferredSection key="savings" fallback={pageLoading}>
                <SavingsPage
                  view={view}
                  onNavigate={navigate}
                  onUnauthorized={handleSessionExpired}
                  onNotify={notify}
                />
              </DeferredSection>
            ) : isQuitView(view) ? (
              <DeferredSection key="quit" fallback={pageLoading}>
                <QuitSmokingPanel
                  view={view}
                  title={pageTitle}
                  replyAnchor={replyAnchor}
                  mascotName={mascotAppearance.name}
                  onNotify={notify}
                  onMascotChange={updateMascot}
                  onOpenSettings={() => openSettingsSection("ai-advice")}
                  adviceConfigVersion={adviceConfigVersion}
                  onUnauthorized={handleSessionExpired}
                />
              </DeferredSection>
            ) : view === "settings" ? (
              <DeferredSection key="settings" fallback={pageLoading}>
                <SettingsPage
                  user={session.user}
                  onProfileSaved={(user) =>
                    setSession((current) =>
                      current?.user?.username === user.username
                        ? { ...current, user }
                        : current,
                    )
                  }
                  mascotSettings={mascotSettings}
                  onPickVoice={(voiceProviderId) => {
                    setChatDestination({
                      section: "assistant-config",
                      voiceProviderId,
                    });
                    setView("chat");
                  }}
                  navigationContainer={pageNavigation}
                  target={settingsTarget}
                  onSectionOpened={clearSettingsTarget}
                  appearance={appearance}
                  autoRipple={autoRipple}
                  onChangeAutoRipple={setAutoRipple}
                  sidebarWidget={sidebarWidget}
                  onChangeSidebarWidget={changeSidebarWidget}
                  reminderSettings={board?.reminderSettings}
                  loadingBoard={sync === "loading"}
                  onReloadBoard={() => void loadBoard()}
                  onReminderSaved={(newSettings) => {
                    boardUpdates.current.setReminderSettings(newSettings);
                    displayBoard();
                  }}
                  onAdviceChanged={() => setAdviceConfigVersion((v) => v + 1)}
                  onNotify={(msg, isError) => notify(msg, isError)}
                  onUnauthorized={handleSessionExpired}
                />
              </DeferredSection>
            ) : !currentBoard && sync === "loading" ? (
              <PageLoading>正在读取计划…</PageLoading>
            ) : (
              <>
                <section className="heading-row">
                  <div>
                    <h1>
                      让每一天，都有方向<span className="heading-dot">.</span>
                    </h1>
                    {dailyQuote?.date === anchor && (
                      <p className="daily-quote">
                        <span aria-live="polite">{dailyQuote.text}</span>
                        <span className="quote-actions">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            type="button"
                            className="quote-refresh"
                            aria-label="刷新语录"
                            title="刷新语录"
                            disabled={refreshingQuote}
                            onClick={() => void refreshQuote()}
                          >
                            <RotateCw
                              size={12}
                              className={refreshingQuote ? "spin" : undefined}
                              aria-hidden="true"
                            />
                          </Button>
                          {!dailyQuote.fallback && (
                            <a
                              className="quote-credit"
                              href="https://api.vsaa.cn/detail/19"
                              target="_blank"
                              rel="noreferrer"
                            >
                              {dailyQuote.author
                                ? `${dailyQuote.author} · `
                                : ""}
                              万象语录
                            </a>
                          )}
                        </span>
                      </p>
                    )}
                  </div>
                </section>
                {sync === "offline" && (
                  <div className="connection-banner" role="alert">
                    <CloudOff size={17} />
                    <span>
                      暂时连接不上服务，已显示的计划仍然保留。请重试后再操作。
                    </span>
                    <Button variant="ghost" onClick={() => void loadBoard()}>
                      重新连接
                    </Button>
                  </div>
                )}
                <section className="day-overview">
                  <StarSea theme={theme} />
                  <div className="day-progress">
                    <div>
                      <span className="overview-label">今日进度</span>
                      <strong>
                        <NumberFlow value={completedToday} />
                        <small>
                          {" "}
                          / <NumberFlow value={todayTasks.length} /> 项
                        </small>
                      </strong>
                    </div>
                    <Progress
                      className="w-20 shrink-0 gap-1"
                      value={ratio}
                      aria-label="今日计划完成率"
                    >
                      <ProgressValue>
                        {() => <NumberFlow value={ratio} suffix="%" />}
                      </ProgressValue>
                    </Progress>
                  </div>
                  <div className="overview-divider" />
                  <div className="day-date">
                    <span className="overview-label">
                      {dateLabel(anchor, true)}
                      {todayFocus && <span>今日重点</span>}
                    </span>
                    {currentBoard && (
                      <p
                        className="truncate"
                        title={todayFocus?.title}
                        aria-live="polite"
                      >
                        {todayFocus?.title ??
                          (todayTasks.length
                            ? "今日计划已全部完成"
                            : "今天暂无计划")}
                      </p>
                    )}
                  </div>
                </section>
                <LayoutGroup>
                  <motion.section
                    ref={boardGrid}
                    layout={!reduceMotion}
                    layoutDependency={expandedBucket}
                    onLayoutAnimationComplete={revealExpandedCard}
                    className={`board-grid${expandedBucket ? " is-focused" : ""}`}
                    aria-label="计划四宫格"
                    aria-busy={sync === "loading"}
                  >
                    {BUCKET_ORDER.map((bucket) => {
                      const definition = definitions[bucket],
                        Icon = definition.icon;
                      const tasks = currentBoard?.buckets[bucket] || [],
                        pending = tasks.filter((task) => !task.done),
                        completed = tasks.filter((task) => task.done);
                      return (
                        <motion.article
                          layout={!reduceMotion}
                          layoutDependency={expandedBucket}
                          initial={false}
                          style={{
                            borderRadius:
                              planCardRadius[appearance.palettes[theme]],
                            zIndex: expandedBucket === bucket ? 2 : 1,
                          }}
                          onLayoutAnimationComplete={() => {
                            if (expandedBucket === bucket) revealExpandedCard();
                          }}
                          className={`plan-card ${bucket} ${expandedBucket === bucket ? "is-expanded" : expandedBucket ? "is-condensed" : ""} ${activeDrag && activeDrag.sourceBucket !== bucket ? "drop-ready" : ""} ${dropBucket === bucket ? "drop-active" : ""}`}
                          key={bucket}
                          data-plan-bucket={bucket}
                        >
                          {dropBucket === bucket && (
                            <div className="drop-prompt" aria-hidden="true">
                              <MoveRight size={19} />
                              松手，移到{PLAN_BUCKETS[bucket].name}
                            </div>
                          )}
                          <motion.header
                            layout={!reduceMotion}
                            layoutDependency={expandedBucket}
                            className="card-header"
                          >
                            <motion.div
                              layout={reduceMotion ? false : "position"}
                              layoutDependency={expandedBucket}
                              className="card-heading"
                            >
                              <span className="card-icon">
                                <Icon size={21} />
                              </span>
                              <div>
                                <h2>
                                  {PLAN_BUCKETS[bucket].name}
                                  <span className="task-count">
                                    <NumberFlow value={tasks.length} />
                                  </span>
                                </h2>
                                <p className="card-subtitle">
                                  {definition.subtitle}
                                </p>
                              </div>
                            </motion.div>
                            <motion.div
                              layout={reduceMotion ? false : "position"}
                              layoutDependency={expandedBucket}
                              className="card-toolbar"
                            >
                              {bucket === "today" && (
                                <RecurringCutoffSettings
                                  cutoffTime={currentBoard?.recurringCutoffTime}
                                  disabled={busy || Boolean(activeDrag)}
                                  onSave={(cutoffTime) =>
                                    mutate(
                                      () =>
                                        request(
                                          "/api/settings/recurring-cutoff",
                                          {
                                            method: "PUT",
                                            body: jsonBody({ cutoffTime }),
                                          },
                                        ),
                                      "每日任务过期时间已保存",
                                    )
                                  }
                                />
                              )}
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="card-expand"
                                aria-label={`${expandedBucket === bucket ? "还原" : "放大"}${PLAN_BUCKETS[bucket].name}`}
                                aria-pressed={expandedBucket === bucket}
                                title={
                                  expandedBucket === bucket
                                    ? "还原四宫格"
                                    : "放大这一格"
                                }
                                onClick={() =>
                                  setExpandedBucket(
                                    expandedBucket === bucket ? null : bucket,
                                  )
                                }
                                disabled={!!activeDrag}
                              >
                                {expandedBucket === bucket ? (
                                  <Minimize2 size={16} />
                                ) : (
                                  <Maximize2 size={16} />
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="card-add"
                                aria-label={definition.action}
                                onClick={() => setEditor({ bucket })}
                                disabled={busy || !currentBoard}
                              >
                                <Plus size={20} />
                              </Button>
                            </motion.div>
                          </motion.header>
                          <motion.div
                            layout={reduceMotion ? false : "position"}
                            layoutDependency={expandedBucket}
                            layoutScroll
                            className="card-content"
                          >
                            {pending.length ? (
                              <div className="task-list">
                                {pending.map((task) => row(task, bucket))}
                              </div>
                            ) : (
                              <div className="empty-state">
                                <span className="empty-illustration">
                                  <Icon size={27} strokeWidth={1.4} />
                                  <span className="empty-spark">+</span>
                                </span>
                                <strong>
                                  {completed.length
                                    ? "这一格的计划都完成了"
                                    : definition.empty}
                                </strong>
                                {!completed.length && <p>{definition.hint}</p>}
                              </div>
                            )}
                            {completed.length > 0 && (
                              <Collapsible
                                className="completed-group"
                                open={completedExpanded[bucket]}
                                onOpenChange={(open) =>
                                  setCompletedExpanded((expanded) => ({
                                    ...expanded,
                                    [bucket]: open,
                                  }))
                                }
                              >
                                <CollapsibleTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      className="completed-toggle"
                                    />
                                  }
                                >
                                  <ChevronDown size={13} />
                                  已完成 <NumberFlow
                                    value={completed.length}
                                  />{" "}
                                  项
                                </CollapsibleTrigger>
                                <CollapsibleContent
                                  keepMounted
                                  id={`completed-${bucket}`}
                                >
                                  {completed.map((task) => row(task, bucket))}
                                </CollapsibleContent>
                              </Collapsible>
                            )}
                          </motion.div>
                        </motion.article>
                      );
                    })}
                  </motion.section>
                </LayoutGroup>
              </>
            )}
            {view !== "chat" && view !== "diary" && !hideMascot && (
              <BoardChatInput
                key={session.user.username}
                board={sync === "synced" ? currentBoard : null}
                onOverview={view === "board"}
                username={session.user.username}
                openingBlocked={Boolean(
                  busy || editor || remove || showRules || activeDrag,
                )}
                speechBinding={
                  mascotAppearance.readAloud &&
                  mascotSettings.providers?.some(
                    (p) =>
                      p.protocol === "openai" &&
                      p.hasApiKey &&
                      p.id === speechSettings.binding?.providerId,
                  )
                    ? speechSettings.binding
                    : null
                }
                onSpeaking={setMascotSpeaking}
                config={mascotSettings}
                mascotName={mascotAppearance.name}
                replyAnchor={replyAnchor}
                onReloadBoard={() => void loadBoard()}
                onBoardView={applyBoardView}
                onReviewProposal={() => {
                  setChatDestination({ section: "mascot" });
                  setView("chat");
                }}
                onMascotChange={updateAiChatMascot}
                onUnauthorized={handleSessionExpired}
              />
            )}
          </WorkspaceContent>
        </main>
      </div>
      {activeDrag && (
        <div className="drag-preview" aria-hidden="true" ref={dragPreview}>
          <GripVertical size={16} />
          <span>{activeDrag.task.title}</span>
        </div>
      )}
      {editor && (
        <DeferredSection
          fallback={null}
          failure={
            <Modal title="计划编辑器加载失败" onClose={() => setEditor(null)}>
              <div className="px-6 py-2">
                <LoadFailure compact />
              </div>
            </Modal>
          }
        >
          <TaskEditor
            task={editor.task}
            bucket={editor.bucket}
            anchor={anchor}
            fromReview={editor.fromReview}
            tags={planTags}
            defaultReminderAdvance={board?.reminderSettings.defaultAdvance ?? 0}
            busy={busy}
            onSaveTag={saveTag}
            onClose={() => setEditor(null)}
            onSave={(input) => {
              const task = editor.task;
              if (!task) {
                return mutate(
                  () =>
                    request("/api/tasks", {
                      method: "POST",
                      body: jsonBody(input),
                    }),
                  "计划已添加",
                );
              }
              if (!editor.fromReview) return update(task, input, "计划已更新");
              const { date, bucket, ...changes } = input;
              return mutate(
                () =>
                  request(
                    `/api/${task.shelvedAt ? "shelved" : "trash"}/${task.id}`,
                    {
                      method: "PATCH",
                      body: jsonBody({ version: task.version, ...changes }),
                    },
                  ),
                "计划已更新",
              );
            }}
          />
        </DeferredSection>
      )}
      {remove && (
        <ConfirmDialog
          title={`将「${remove.title}」移入回收站？`}
          action="移入回收站"
          busy={busy}
          onCancel={() => setRemove(null)}
          onConfirm={async () => {
            if (
              await mutate(
                () =>
                  request(`/api/tasks/${remove.id}`, {
                    method: "DELETE",
                    body: jsonBody({ version: remove.version }),
                  }),
                "计划已移入回收站",
              )
            )
              setRemove(null);
          }}
        />
      )}
      {showRules && (
        <Modal title="四格，怎么用更轻松" onClose={() => setShowRules(false)}>
          <div className="rules-grid">
            {BUCKET_ORDER.map((bucket) => {
              const Icon = definitions[bucket].icon;
              return (
                <div key={bucket} className={`rule-item ${bucket}`}>
                  <Icon size={21} />
                  <h3>{PLAN_BUCKETS[bucket].name}</h3>
                  <p>
                    {bucket === "today"
                      ? "写可以立即开始的具体行动。选一件优先事项，再安排少量次要事项。"
                      : `默认从加入当天起算 ${PLAN_BUCKETS[bucket].days} 天。点击剩余天数可调整，到期未完成会进入回收站。`}
                  </p>
                </div>
              );
            })}
          </div>
          <div className="rules-note">
            <strong>同一个行动，不用抄四遍。</strong>
            <p>
              计划可以拖到任意一格，移动会保留原来的内容和完成状态。昨天未完成的事，每天重新选择。日期均按北京时间计算。
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
