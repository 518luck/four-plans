import { readPreference, savePreference } from "./localPreferences";
import PageLoading from "./PageLoading";
import NumberFlow from "@number-flow/react";
import { addDays, beijingDate } from "../../shared/planDates.mts";
import { timeLabel } from "./dateLabels";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import ClockNumber from "./ClockNumber";
import ConfirmDialog from "./ConfirmDialog";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Activity,
  Check,
  ChevronDown,
  Cigarette,
  CigaretteOff,
  CircleCheck,
  Coins,
  Flame,
  HeartPulse,
  LoaderCircle,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  Trash2,
  Wind,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  FilterToggleGroup,
  RulerSlider,
  type BoopFaceUpdate,
} from "./interactions";
import {
  ApiError,
  createQuitEvent,
  deleteQuitEvent,
  getQuitState,
  resetQuitState,
  saveQuitProfile,
  type QuitAdviceFavorite,
  type QuitEventKind,
  type QuitState,
} from "./api";
import QuitAdviceCard from "./QuitAdviceCard";
import LazyDatePicker from "./LazyDatePicker";
import QuitCoachPanel from "./QuitCoachPanel";
import type { QuitView } from "./SidebarQuickRail";
import QuitLungDemo from "./QuitLungDemo";
import QuitWarningGallery, {
  preloadCurrentGallery,
} from "./QuitWarningGallery";
import "./quit-smoking.css";

const MotionButton = motion.create(Button);

const TRIGGER_PRESETS = [
  "压力焦虑",
  "饭后习惯",
  "熬夜疲惫",
  "社交聚会",
  "咖啡饮酒",
  "无聊空虚",
];

const START_MOTIVATIONS = [
  "种一棵树最好的时间是十年前，其次是现在。",
  "戒烟不需要等“抽完这一条”或“下周一”，就从放下这支烟的这一秒开始。",
  "未来的你，一定会感谢今天咬牙做出这个决定的自己。",
  "改变从来不是惊天动地的誓言，而是此刻决定不再点燃的那一下克制。",
  "无论烟龄有多长，停下来后的第 20 分钟，身体就已经开始修复。",
  "与其纠结能不能彻底戒掉，不如先把今天的这一天过成无烟日。",
  "只要还没有开始，任何“以后再戒”都是在帮旧习惯延长寿命。",
  "自由呼吸的滋味，比指尖那几分钟短暂的尼古丁刺激值得太多。",
  "别把“再抽最后一包”当安慰，真正有用的永远是眼前这第一分钟。",
  "每次你忍住不去买烟，都是在给以后的自己攒下干净的肺与底气。",
  "难熬的烟瘾期不过短短几天，撑过去以后，往后几十年都是顺风路。",
  "你不需要做到完美无缺，只需要比昨天多一份离开香烟的决心。",
  "好身体是一寸一寸攒出来的，清醒也是从这一次说“不”开始的。",
  "别让一根小纸卷，决定你什么时候才能喘一口干净的气。",
  "哪怕之前失败过很多次，只要今天愿意重新计时，就永远不算晚。",
  "今天省下的烟钱只是小事，更重要的是把身体和注意力的主导权拿回来。",
  "先给自己赢下前 24 小时，你会惊讶于自己其实比想象中更扛得住。",
  "停止伤害自己的最佳时机永远不是某个吉祥的日子，而是此时此刻。",
  "香烟从不解决你的疲惫与压力，离开它，清澈的睡眠与精力才会慢慢回来。",
  "你不必急着想一年后怎样，只需专注守住眼前的这一小时。",
  "真正的轻松不是点烟后的短暂麻木，而是不再被瘾控制的心安。",
  "把用于找打火机和找抽烟角落的时间留给自己，生活会安静从容很多。",
  "别等身体亮起红灯才被迫戒断，趁现在还能主动选择，是最划算的止损。",
  "走一步有走一步的底气；按下开始键这一刻，你已经走在了恢复的路上。",
  "哪怕慢一点，只要方向是对的，每一秒不抽烟都是在往前走。",
  "清醒地生活、痛快地呼吸，这种踏实感值得你跨出今天的第一步。",
  "你比上一秒更接近不再依赖任何尼古丁的自己。",
  "习惯是可以被重写的代码，今天就先写下第一行干净的注释。",
  "不要怀疑自己能不能做到，先开始计时，让时间帮你见证变化。",
  "从这一刻起，呼吸归你，时间归你，健康也一点点回到你手里。",
];

const MOTIVATION_STORAGE_KEY = "four-plans-quit-start-motivation-idx";

function pickNextMotivationIndex(current?: number): number {
  let prev = current;
  if (prev === undefined) {
    const saved = readPreference(MOTIVATION_STORAGE_KEY);
    if (saved !== null) prev = Number(saved);
  }
  const len = START_MOTIVATIONS.length;
  const next =
    prev !== undefined && Number.isInteger(prev) && prev >= 0 && prev < len
      ? (prev + 1) % len
      : 0;
  savePreference(MOTIVATION_STORAGE_KEY, String(next));
  return next;
}

type StartPreset =
  "now" | "today_morning" | "yesterday" | "three_days" | "custom";

const HEALTH_MILESTONES = [
  {
    id: "20m",
    seconds: 20 * 60,
    title: "20 分钟 · 心率与血压回落",
    description: "心率和外周血压开始逐渐下降，接近正常水平。",
  },
  {
    id: "2h",
    seconds: 2 * 3600,
    title: "2 小时 · 尼古丁代谢过半",
    description: "血液中的尼古丁浓度下降约一半，手脚末梢微循环开始回暖。",
  },
  {
    id: "4h",
    seconds: 4 * 3600,
    title: "4 小时 · 撑过前几轮烟瘾波峰",
    description: "单次烟瘾通常只持续 10–15 分钟，你已顺利跨过多次冲动周期。",
  },
  {
    id: "8h",
    seconds: 8 * 3600,
    title: "8 小时 · 一氧化碳减半",
    description: "血液中有害的一氧化碳浓度减半，血氧水平开始明显回升。",
  },
  {
    id: "12h",
    seconds: 12 * 3600,
    title: "12 小时 · 血氧接近正常",
    description: "血液中的一氧化碳水平基本回落至正常范围，器官供氧改善。",
  },
  {
    id: "24h",
    seconds: 24 * 3600,
    title: "24 小时 · 完成首个无烟日",
    description: "熬过完整第一天，体内残留烟碱大幅减少，心血管负荷明显减轻。",
  },
  {
    id: "48h",
    seconds: 48 * 3600,
    title: "48 小时 · 味觉与嗅觉苏醒",
    description: "一氧化碳降至不吸烟者水平，受损神经末梢修复，嗅觉味觉更敏锐。",
  },
  {
    id: "72h",
    seconds: 72 * 3600,
    title: "72 小时 · 呼吸变得更顺畅",
    description:
      "支气管开始舒张，体内尼古丁基本代谢完毕，生理戒断高峰逐步过去。",
  },
  {
    id: "5d",
    seconds: 5 * 86400,
    title: "5 天 · 生理渴求频率回落",
    description: "尼古丁受体的敏感度开始下调，突发强烈烟瘾的次数逐步减少。",
  },
  {
    id: "7d",
    seconds: 7 * 86400,
    title: "1 周 · 建立无烟日常习惯",
    description: "完整走过工作与休息周期，早起、饭后等高频场景已形成新习惯。",
  },
  {
    id: "14d",
    seconds: 14 * 86400,
    title: "2 周 · 血液循环与体能提升",
    description: "外周血液循环明显改善，快走、爬楼梯或运动时呼吸更轻松。",
  },
  {
    id: "30d",
    seconds: 30 * 86400,
    title: "1 个月 · 呼吸道纤毛再生",
    description: "肺部纤毛开始恢复清理能力，咳嗽与气短逐步减少。",
  },
  {
    id: "90d",
    seconds: 90 * 86400,
    title: "3 个月 · 肺功能显著增强",
    description: "肺活量与呼吸效率明显提升，日常精力更加稳定。",
  },
  {
    id: "180d",
    seconds: 180 * 86400,
    title: "6 个月 · 呼吸系统大幅减负",
    description: "胸闷、咳痰与呼吸道感染风险明显降低。",
  },
  {
    id: "365d",
    seconds: 365 * 86400,
    title: "1 年 · 冠心病风险降至约一半",
    description: "冠心病等吸烟相关心脏病风险已降至继续吸烟者的一半左右。",
  },
];

function toBeijingInputValue(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  return `${beijingDate(date)}T${timeLabel(date.toISOString())}`;
}

function beijingInputToIso(value: string): string {
  return new Date(`${value}:00+08:00`).toISOString();
}

function resolveStartPresetIso(
  preset: StartPreset,
  customInput: string,
  nowMs: number,
  previous?: string,
): string {
  if (preset === "now") return new Date(nowMs).toISOString();
  const today = beijingDate(new Date(nowMs));
  if (preset === "today_morning") {
    const candidate = new Date(`${today}T08:00:00+08:00`).getTime();
    return new Date(Math.min(candidate, nowMs)).toISOString();
  }
  if (preset === "yesterday") {
    return new Date(nowMs - 86400 * 1000).toISOString();
  }
  if (preset === "three_days") {
    const dayStr = addDays(today, -3);
    return new Date(`${dayStr}T09:00:00+08:00`).toISOString();
  }
  // The picker displays minutes, while a timer started now also has seconds.
  if (previous && customInput === toBeijingInputValue(previous))
    return previous;
  return beijingInputToIso(customInput);
}

function formatBeijingTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

function splitDuration(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return { days, hours, minutes, seconds };
}

function shortDuration(totalSeconds: number, live = true) {
  const { days, hours, minutes, seconds } = splitDuration(totalSeconds);
  const unit = (value: number) => (live ? <NumberFlow value={value} /> : value);
  if (days > 0)
    return (
      <>
        {unit(days)} 天 {unit(hours)} 小时
      </>
    );
  if (hours > 0)
    return (
      <>
        {unit(hours)} 小时 {unit(minutes)} 分
      </>
    );
  if (minutes > 0) return <>{unit(minutes)} 分钟</>;
  return <>{unit(seconds)} 秒</>;
}

export default function QuitSmokingPanel({
  view,
  title,
  replyAnchor,
  mascotName,
  onNotify,
  onMascotChange,
  onUnauthorized,
  onOpenSettings,
  adviceConfigVersion = 0,
}: {
  view: QuitView;
  title: string;
  replyAnchor: HTMLDivElement | null;
  mascotName: string;
  onNotify: (msg: string, error?: boolean) => void;
  onMascotChange: (update: BoopFaceUpdate) => void;
  onUnauthorized: () => void;
  onOpenSettings?: () => void;
  adviceConfigVersion?: number;
}) {
  const showTracking = view === "quit";
  const reduceMotion = useReducedMotion();
  const [state, setState] = useState<QuitState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [showSettings, setShowSettings] = useState(false);
  const [settingsSaveError, setSettingsSaveError] = useState("");
  const profileFormHeading = useRef<HTMLHeadingElement>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [eventComposer, setEventComposer] = useState<QuitEventKind | null>(
    null,
  );
  const [eventSaveError, setEventSaveError] = useState("");
  const eventFormId = useId();
  const eventFormHeading = useRef<HTMLHeadingElement>(null);
  const [showAllMilestones, setShowAllMilestones] = useState(false);
  const milestonesId = useId();
  const milestonesPanel = useRef<HTMLDivElement>(null);
  const milestonesGrid = useRef<HTMLDivElement>(null);
  const milestoneHeightBeforeToggle = useRef<number | null>(null);
  const [eventFilter, setEventFilter] = useState<"all" | QuitEventKind>("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [coachRefreshVersion, setCoachRefreshVersion] = useState(0);

  // 档案表单状态
  const [startPreset, setStartPreset] = useState<StartPreset>("now");
  const [startedInput, setStartedInput] = useState(() => toBeijingInputValue());
  const [cigarettesPerDay, setCigarettesPerDay] = useState("20");
  const [pricePerPack, setPricePerPack] = useState("23");
  const [cigarettesPerPack, setCigarettesPerPack] = useState("20");
  const [showCustomPackSize, setShowCustomPackSize] = useState(false);
  const [motivationIndex, setMotivationIndex] = useState(() =>
    pickNextMotivationIndex(),
  );

  // 未开启戒烟计时停留在页面时，每 5 分钟轮换一句开始激励语
  useEffect(() => {
    if (!showTracking || state?.profile) return;
    const timer = window.setInterval(
      () => {
        if (!document.hidden) {
          setMotivationIndex((idx) => pickNextMotivationIndex(idx));
        }
      },
      5 * 60 * 1000,
    );
    return () => window.clearInterval(timer);
  }, [showTracking, state?.profile]);

  // 事件表单状态
  const [triggerTag, setTriggerTag] = useState("压力焦虑");
  const [notes, setNotes] = useState("");
  const [useCustomEventTime, setUseCustomEventTime] = useState(false);
  const [occurredInput, setOccurredInput] = useState(() =>
    toBeijingInputValue(),
  );

  function syncServerClock(next: QuitState) {
    setState(next);
    const serverMs = Date.parse(next.serverNow);
    const localMs = Date.now();
    if (Number.isFinite(serverMs)) {
      setClockOffsetMs(serverMs - localMs);
      setNowMs(serverMs);
    }
  }

  function handleError(
    err: unknown,
    fallback: string,
    report = (message: string) => onNotify(message, true),
  ) {
    if (err instanceof ApiError && err.status === 401) {
      onUnauthorized();
      return;
    }
    const msg = err instanceof Error ? err.message : fallback;
    onMascotChange({ action: "failure" });
    report(msg);
  }

  async function load() {
    setLoading(true);
    setLoadError("");
    try {
      const next = await getQuitState();
      syncServerClock(next);
      if (next.profile) {
        setStartPreset("custom");
        setStartedInput(toBeijingInputValue(next.profile.startedAt));
        setCigarettesPerDay(String(next.profile.cigarettesPerDay));
        setPricePerPack(String(next.profile.pricePerPack));
        setCigarettesPerPack(String(next.profile.cigarettesPerPack));
        setShowCustomPackSize(next.profile.cigarettesPerPack !== 20);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setLoadError(err instanceof Error ? err.message : "暂时无法读取戒烟数据");
      onMascotChange({ action: "failure" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  // 只在追踪页与个人记录并行加载。演示组件负责处理 WebGL 和脚本加载失败。
  if (showTracking && loading) preloadCurrentGallery();
  useEffect(() => {
    if (showTracking && loading) void import("./quitLungScene").catch(() => {});
  }, [showTracking, loading]);

  useEffect(() => {
    if (!showTracking || !state?.profile) return;
    let timer: number | undefined;
    const tick = () => setNowMs(Date.now() + clockOffsetMs);
    const start = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      tick();
      timer = window.setInterval(tick, 1000);
    };
    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", start);
    };
  }, [showTracking, state?.profile, clockOffsetMs]);

  function openSettings() {
    if (!profile) return;
    setSettingsSaveError("");
    setStartPreset("custom");
    setStartedInput(toBeijingInputValue(profile.startedAt));
    setCigarettesPerDay(String(profile.cigarettesPerDay));
    setPricePerPack(String(profile.pricePerPack));
    setCigarettesPerPack(String(profile.cigarettesPerPack));
    setShowCustomPackSize(profile.cigarettesPerPack !== 20);
    setEventComposer(null);
    setShowResetConfirm(false);
    setShowSettings(true);
  }

  function openEventComposer(kind: QuitEventKind) {
    setShowSettings(false);
    setShowResetConfirm(false);
    setEventSaveError("");
    setTriggerTag("压力焦虑");
    setNotes("");
    setUseCustomEventTime(false);
    setOccurredInput(
      toBeijingInputValue(new Date(Date.now() + clockOffsetMs).toISOString()),
    );
    setEventComposer(kind);
  }

  async function handleSaveProfile(event: FormEvent) {
    event.preventDefault();
    setSettingsSaveError("");
    setBusy(true);
    try {
      const currentServerNowMs = Date.now() + clockOffsetMs;
      const startedAt = resolveStartPresetIso(
        startPreset,
        startedInput,
        currentServerNowMs,
        profile?.startedAt,
      );
      const next = await saveQuitProfile({
        startedAt,
        cigarettesPerDay: Number(cigarettesPerDay),
        pricePerPack: Number(pricePerPack),
        cigarettesPerPack: Number(cigarettesPerPack),
      });
      syncServerClock(next);
      setShowSettings(false);
      onMascotChange({ action: "success" });
      onNotify(state?.profile ? "戒烟设定已更新" : "已开启戒烟追踪，加油！");
    } catch (err) {
      handleError(
        err,
        "保存设定失败",
        profile ? setSettingsSaveError : undefined,
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitEvent(event: FormEvent) {
    event.preventDefault();
    if (busy || !eventComposer) return;
    const kind = eventComposer;
    setEventSaveError("");
    setBusy(true);
    try {
      const next = await createQuitEvent({
        kind,
        triggerTag: triggerTag.trim(),
        notes: notes.trim(),
        ...(useCustomEventTime
          ? { occurredAt: beijingInputToIso(occurredInput) }
          : {}),
      });
      syncServerClock(next);
      if (kind === "relapse") setCoachRefreshVersion((value) => value + 1);
      onMascotChange({ action: "success" });
      setEventComposer(null);
      onNotify(
        kind === "craving"
          ? "又扛过一次烟瘾，太棒了！"
          : "已记录并重新开始本轮计时，别灰心",
      );
    } catch (err) {
      handleError(err, "保存记录失败", setEventSaveError);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteEvent(id: string) {
    setBusy(true);
    try {
      const next = await deleteQuitEvent(id);
      syncServerClock(next);
      setCoachRefreshVersion((value) => value + 1);
      setConfirmDeleteId(null);
      onNotify("记录已删除");
    } catch (err) {
      handleError(err, "删除记录失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleFavoritesChange(favorites: QuitAdviceFavorite[]) {
    setState((prev) => (prev ? { ...prev, favorites } : prev));
  }

  async function handleResetAll() {
    setBusy(true);
    try {
      const next = await resetQuitState();
      syncServerClock(next);
      setCoachRefreshVersion((value) => value + 1);
      setShowResetConfirm(false);
      setShowSettings(false);
      setEventComposer(null);
      setStartPreset("now");
      setStartedInput(toBeijingInputValue());
      setCigarettesPerDay("20");
      setPricePerPack("23");
      setCigarettesPerPack("20");
      setShowCustomPackSize(false);
      onNotify("已清空戒烟记录，可重新开始");
    } catch (err) {
      handleError(err, "重置戒烟记录失败");
    } finally {
      setBusy(false);
    }
  }

  const profile = state?.profile ?? null;
  const elapsedSeconds = useMemo(() => {
    if (!profile) return 0;
    const startedMs = Date.parse(profile.startedAt);
    return Math.max(0, (nowMs - startedMs) / 1000);
  }, [profile, nowMs]);

  const timer = splitDuration(elapsedSeconds);
  const avoidedCigarettes = profile
    ? (elapsedSeconds / 86400) * profile.cigarettesPerDay
    : 0;
  const savedMoney = profile
    ? (avoidedCigarettes / profile.cigarettesPerPack) * profile.pricePerPack
    : 0;
  const longestStreakSeconds = profile
    ? Math.max(elapsedSeconds, profile.longestStreakSeconds)
    : 0;

  const achievedCount = HEALTH_MILESTONES.filter(
    (m) => elapsedSeconds >= m.seconds,
  ).length;
  const nextMilestone = HEALTH_MILESTONES.find(
    (m) => elapsedSeconds < m.seconds,
  );
  const nextMilestoneProgress = nextMilestone
    ? Math.min(100, Math.round((elapsedSeconds / nextMilestone.seconds) * 100))
    : 100;

  const visibleMilestones = useMemo(() => {
    if (showAllMilestones) return HEALTH_MILESTONES;
    const firstPendingIdx = HEALTH_MILESTONES.findIndex(
      (m) => elapsedSeconds < m.seconds,
    );
    if (firstPendingIdx === -1) return HEALTH_MILESTONES.slice(-4);
    const start = Math.max(0, firstPendingIdx - 1);
    return HEALTH_MILESTONES.slice(start, start + 4);
  }, [showAllMilestones, elapsedSeconds]);

  useLayoutEffect(() => {
    const from = milestoneHeightBeforeToggle.current;
    milestoneHeightBeforeToggle.current = null;
    const panel = milestonesPanel.current;
    const to = milestonesGrid.current?.offsetHeight;
    if (
      reduceMotion ||
      from === null ||
      !panel ||
      to === undefined ||
      from === to
    ) {
      return;
    }

    const animation = panel.animate(
      [{ height: `${from}px` }, { height: `${to}px` }],
      { duration: 220, easing: "ease-out" },
    );
    return () => animation.cancel();
  }, [reduceMotion, showAllMilestones]);

  const filteredEvents = useMemo(() => {
    if (!state) return [];
    if (eventFilter === "all") return state.events;
    return state.events.filter((item) => item.kind === eventFilter);
  }, [state, eventFilter]);

  const totalTriggerEvents = useMemo(
    () =>
      state?.triggerStats.reduce((sum, item) => sum + item.totalCount, 0) || 0,
    [state],
  );

  // 引导/编辑实时测算每年预计节省金额与分阶段收益
  const formDailyCount = Math.max(1, Number(cigarettesPerDay) || 0);
  const formPrice = Math.max(0, Number(pricePerPack) || 0);
  const formPackSize = Math.max(1, Number(cigarettesPerPack) || 20);
  const dailySavedEstimate = (formDailyCount * formPrice) / formPackSize;
  const annualSavedEstimate = Math.round(dailySavedEstimate * 365);
  const annualCigsEstimate = Math.round(formDailyCount * 365);
  const twoDaySavedEstimate = Math.round(dailySavedEstimate * 2);
  const monthSavedEstimate = Math.round(dailySavedEstimate * 30);
  const quarterSavedEstimate = Math.round(dailySavedEstimate * 90);

  const profileForm = (
    <form className="quit-form-card" onSubmit={handleSaveProfile}>
      {profile ? (
        <DialogHeader className="quit-form-header">
          <div>
            <DialogTitle
              ref={profileFormHeading}
              className="outline-none"
              tabIndex={-1}
            >
              调整戒烟估算设定
            </DialogTitle>
            <DialogDescription>
              大致选择抽烟习惯与价位即可，保存后实时更新。
            </DialogDescription>
          </div>
        </DialogHeader>
      ) : (
        <div className="quit-form-header">
          <div>
            <h2>开始记录你的无烟时间</h2>
            <Button
              variant="ghost"
              type="button"
              className="quit-start-motivation"
              title="点击切换下一句激励语"
              onClick={() =>
                setMotivationIndex((idx) => pickNextMotivationIndex(idx))
              }
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={motivationIndex}
                  initial={reduceMotion ? false : { opacity: 0, y: 3 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -3 }}
                  transition={{ duration: 0.18 }}
                >
                  {START_MOTIVATIONS[motivationIndex]}
                </motion.span>
              </AnimatePresence>
            </Button>
          </div>
        </div>
      )}

      <div className="quit-form-field">
        <span className="quit-field-label">从什么时候开始戒烟？</span>
        <div className="quit-trigger-chips">
          {(
            [
              ["now", "就从现在"],
              ["today_morning", "今天 08:00"],
              ["yesterday", "昨天此时"],
              ["three_days", "3 天前"],
              ["custom", "自定义时间"],
            ] as [StartPreset, string][]
          ).map(([key, label]) => (
            <Button
              variant="ghost"
              key={key}
              type="button"
              className={`quit-chip ${startPreset === key ? "is-selected" : ""}`}
              onClick={() => setStartPreset(key)}
            >
              {label}
            </Button>
          ))}
        </div>
        {startPreset === "custom" && (
          <div className="quit-inline-datetime">
            <LazyDatePicker
              type="datetime"
              label="自定义开始戒烟时间"
              hideLabel
              value={startedInput}
              disabled={busy}
              onChange={setStartedInput}
            />
          </div>
        )}
      </div>

      <div className="quit-rulers-grid">
        <div className="quit-form-field">
          <span className="quit-field-label">平时一天大概抽多少？</span>
          <RulerSlider
            ariaLabel="原日均抽烟支数"
            value={formDailyCount}
            min={1}
            max={60}
            step={1}
            majorStep={10}
            tickGap={9}
            unit="支 / 天"
            onChange={(next) => setCigarettesPerDay(String(next))}
          />
        </div>

        <div className="quit-form-field">
          <span className="quit-field-label">平时买的烟大概什么价位？</span>
          <RulerSlider
            ariaLabel="每包香烟价格"
            value={formPrice}
            min={5}
            max={200}
            step={1}
            majorStep={20}
            tickGap={7}
            prefix="¥"
            unit="/ 包"
            onChange={(next) => setPricePerPack(String(next))}
          />
        </div>
      </div>

      {profile && settingsSaveError && (
        <Alert variant="destructive">
          <AlertTitle>{settingsSaveError}</AlertTitle>
        </Alert>
      )}

      <div className="quit-form-footer">
        <Collapsible
          open={showCustomPackSize}
          onOpenChange={setShowCustomPackSize}
        >
          <div className="quit-pack-note">
            <span>
              一年约省 <strong>¥{annualSavedEstimate.toLocaleString()}</strong>{" "}
              · 少抽 <strong>{annualCigsEstimate.toLocaleString()}</strong> 支 ·
              按 {cigarettesPerPack} 支/包折算
            </span>
            <CollapsibleTrigger
              render={<Button variant="ghost" className="quit-link-btn" />}
            >
              {showCustomPackSize ? "收起" : "改每包支数"}
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <div className="quit-custom-number">
              <Input
                type="number"
                aria-label="自定义每包支数"
                disabled={!showCustomPackSize}
                min={1}
                max={100}
                step={1}
                required
                value={cigarettesPerPack}
                onChange={(e) => setCigarettesPerPack(e.target.value)}
              />
              <span>支 / 包</span>
            </div>
          </CollapsibleContent>
        </Collapsible>
        <div className="quit-form-footer-actions">
          {profile && (
            <DialogClose disabled={busy} render={<Button variant="outline" />}>
              取消
            </DialogClose>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <Check size={15} />
            )}
            {profile
              ? "保存设定"
              : startPreset === "now"
                ? "就从现在开始戒烟"
                : "开启无烟计时"}
          </Button>
        </div>
      </div>
    </form>
  );

  function renderEventDialog(kind: QuitEventKind) {
    const isRelapse = kind === "relapse";
    const triggerId = `${eventFormId}-${kind}-trigger`;
    const notesId = `${eventFormId}-${kind}-notes`;

    const form = (
      <form className="quit-form-card" onSubmit={handleSubmitEvent}>
        <DialogHeader className="quit-form-header">
          <div>
            <DialogTitle
              ref={eventFormHeading}
              className="outline-none"
              tabIndex={-1}
            >
              {isRelapse ? "记录复吸并重新计时" : "记录一次成功扛住的烟瘾"}
            </DialogTitle>
            <DialogDescription>
              {isRelapse
                ? "偶尔反复并不代表前功尽弃，复盘触发原因会让你下一轮走得更远。"
                : "选个触发原因直接保存即可，不到 3 秒完成打卡。"}
            </DialogDescription>
          </div>
        </DialogHeader>

        {isRelapse && (
          <div className="quit-relapse-notice">
            提交后，当前无烟计时将重新开始。你本轮已坚持的{" "}
            <strong>{shortDuration(elapsedSeconds)}</strong>{" "}
            以及历史最长记录都会完整保留。
          </div>
        )}

        <Field className="quit-form-field">
          <FieldLabel htmlFor={triggerId} className="quit-field-label">
            触发原因（点击即选）
          </FieldLabel>
          <div className="quit-trigger-chips">
            {TRIGGER_PRESETS.map((preset) => (
              <Button
                variant="ghost"
                key={preset}
                type="button"
                aria-pressed={triggerTag === preset}
                className={`quit-chip ${triggerTag === preset ? "is-selected" : ""}`}
                onClick={() => setTriggerTag(preset)}
              >
                {preset}
              </Button>
            ))}
          </div>
          <Input
            id={triggerId}
            type="text"
            maxLength={32}
            placeholder="也可输入其他触发场景，如：加班、开车…"
            value={triggerTag}
            onChange={(e) => setTriggerTag(e.target.value)}
          />
        </Field>

        <Field className="quit-form-field">
          <FieldLabel htmlFor={notesId} className="quit-field-label">
            备注说明 <span className="optional">可选</span>
          </FieldLabel>
          <Input
            id={notesId}
            type="text"
            maxLength={500}
            placeholder={
              isRelapse
                ? "例如：情绪波动较大，下次提前准备口香糖"
                : "例如：喝了杯水、深呼吸两分钟挺过去了"
            }
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>

        <div className="quit-inline-toggle">
          <span>
            发生时间
            {!useCustomEventTime && (
              <>
                ：<strong>就刚才（当前时间）</strong>
              </>
            )}
          </span>
          {useCustomEventTime ? (
            <div className="quit-inline-datetime">
              <LazyDatePicker
                type="datetime"
                label="事件发生时间"
                hideLabel
                value={occurredInput}
                disabled={busy}
                onChange={setOccurredInput}
              />
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => setUseCustomEventTime(true)}
            >
              补记其他时间
            </Button>
          )}
        </div>

        {eventSaveError && (
          <Alert variant="destructive">
            <AlertTitle>{eventSaveError}</AlertTitle>
          </Alert>
        )}

        <div className="quit-form-footer">
          <div className="quit-form-footer-actions">
            <DialogClose disabled={busy} render={<Button variant="outline" />}>
              取消
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy ? (
                <LoaderCircle size={15} className="spin" />
              ) : (
                <Check size={15} />
              )}
              {isRelapse ? "确认记录并重置" : "保存这次胜利"}
            </Button>
          </div>
        </div>
      </form>
    );

    return (
      <Dialog
        open={eventComposer === kind}
        onOpenChange={(open, details) => {
          if (busy) {
            details.cancel();
          } else if (open) {
            openEventComposer(kind);
          } else {
            setEventComposer(null);
          }
        }}
      >
        <DialogTrigger
          disabled={busy}
          className={isRelapse ? "quit-relapse-button" : "quit-craving-button"}
          aria-label={isRelapse ? undefined : "扛住了一次烟瘾"}
          render={<Button variant="ghost" />}
        >
          {isRelapse ? (
            <>
              <Cigarette data-icon="inline-start" />
              记录复吸
            </>
          ) : (
            <>
              <CircleCheck data-icon="inline-start" />
              <span>
                扛住了
                <span className="quit-craving-detail">一次烟瘾</span>
              </span>
            </>
          )}
        </DialogTrigger>
        <DialogContent
          className="modal quit-form-dialog"
          initialFocus={eventFormHeading}
          showCloseButton={false}
        >
          {form}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <motion.section
      className="quit-page"
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, type: "tween" }}
      aria-label={title}
    >
      <QuitCoachPanel
        view={view}
        title={title}
        renderHeader={(rescueAction) => (
          <header className="quit-heading">
            <h1>
              {title}
              <span className="heading-dot">.</span>
            </h1>
            <div
              className="quit-heading-actions"
              role="group"
              aria-label="戒烟快捷操作"
            >
              {rescueAction}
              {profile && (
                <>
                  {renderEventDialog("craving")}
                  <Separator orientation="vertical" className="my-2" />
                  {renderEventDialog("relapse")}
                </>
              )}
            </div>
            {profile && (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                disabled={busy}
                onClick={() => {
                  setShowSettings(false);
                  setEventComposer(null);
                  setShowResetConfirm((v) => !v);
                }}
              >
                <Trash2 data-icon="inline-start" />
                重置
              </Button>
            )}
          </header>
        )}
        onOpenSettings={onOpenSettings}
        replyAnchor={replyAnchor}
        mascotName={mascotName}
        triggerPresets={TRIGGER_PRESETS}
        refreshVersion={coachRefreshVersion}
        onMascotChange={onMascotChange}
        onNotify={onNotify}
        onUnauthorized={onUnauthorized}
      />

      {!showTracking ? null : loading ? (
        <PageLoading>正在读取戒烟记录…</PageLoading>
      ) : loadError ? (
        <div className="quit-empty" role="alert">
          <p>{loadError}</p>
          <Button variant="outline" type="button" onClick={() => void load()}>
            重新读取
          </Button>
        </div>
      ) : (
        <>
          <QuitAdviceCard
            favorites={state?.favorites ?? []}
            aiEnabled={state?.aiEnabled ?? false}
            refreshTrigger={adviceConfigVersion}
            onFavoritesChange={(favs) => void handleFavoritesChange(favs)}
            onOpenSettings={onOpenSettings}
            onNotify={onNotify}
            onUnauthorized={onUnauthorized}
          />
          <section
            className="quit-benefits-strip"
            aria-label="戒烟带来的真实好处"
          >
            <div className="quit-benefit-col">
              <div className="quit-benefit-head">
                <strong>48 小时 · 呼吸变清</strong>
                {profile && elapsedSeconds >= 48 * 3600 && (
                  <span className="quit-benefit-done">已解锁</span>
                )}
              </div>
              <p>
                口鼻烟臭消散、晨起不再干苦，味觉和嗅觉苏醒，省约 ¥
                {twoDaySavedEstimate.toLocaleString()}
              </p>
            </div>
            <div className="quit-benefit-col">
              <div className="quit-benefit-head">
                <strong>1 个月 · 纤毛再生</strong>
                {profile && elapsedSeconds >= 30 * 86400 && (
                  <span className="quit-benefit-done">已解锁</span>
                )}
              </div>
              <p className="flex gap-1">
                <span className="truncate">排痰更顺，少咳、好睡</span>
                <span className="shrink-0 whitespace-nowrap">
                  · 省约 ¥{monthSavedEstimate.toLocaleString()}
                </span>
              </p>
            </div>
            <div className="quit-benefit-col">
              <div className="quit-benefit-head">
                <strong>3 个月 · 肺力回升</strong>
                {profile && elapsedSeconds >= 90 * 86400 && (
                  <span className="quit-benefit-done">已解锁</span>
                )}
              </div>
              <p>
                呼吸深度与肺活量提升、下午精力更稳，省约 ¥
                {quarterSavedEstimate.toLocaleString()} 够去一次短途旅行
              </p>
            </div>
            <div className="quit-benefit-col">
              <div className="quit-benefit-head">
                <strong>1 年 · 重回自由态</strong>
                {profile && elapsedSeconds >= 365 * 86400 && (
                  <span className="quit-benefit-done">已解锁</span>
                )}
              </div>
              <p>
                少吸 {annualCigsEstimate.toLocaleString()}{" "}
                支烟、心血管负担减半，实打实留下 ¥
                {annualSavedEstimate.toLocaleString()}
              </p>
            </div>
          </section>
          <QuitLungDemo />
          <QuitWarningGallery onUnauthorized={onUnauthorized} />
          {profile && showResetConfirm && (
            <ConfirmDialog
              title="重置全部戒烟记录？"
              description="将清空戒烟设定、历史最长无烟记录、烟瘾与复吸日志，以及回访记录。"
              action="清空并重置"
              busy={busy}
              onCancel={() => setShowResetConfirm(false)}
              onConfirm={handleResetAll}
            />
          )}

          {!profile && profileForm}

          {profile && (
            <>
              <section
                className="quit-hero-panel"
                aria-label="实时无烟时长与指标"
              >
                <div className="quit-hero-top">
                  <div className="quit-hero-main">
                    <div className="quit-hero-status-row">
                      <span className="quit-hero-status">
                        <Wind size={13} />
                        持续无烟中
                      </span>
                      <Dialog
                        open={showSettings}
                        onOpenChange={(open, details) => {
                          if (busy) {
                            details.cancel();
                          } else if (open) {
                            openSettings();
                          } else {
                            setShowSettings(false);
                          }
                        }}
                      >
                        <DialogTrigger
                          disabled={busy}
                          render={<Button variant="outline" size="sm" />}
                        >
                          <SlidersHorizontal data-icon="inline-start" />
                          编辑设定
                        </DialogTrigger>
                        <DialogContent
                          className="modal quit-form-dialog"
                          initialFocus={profileFormHeading}
                          showCloseButton={false}
                        >
                          {profileForm}
                        </DialogContent>
                      </Dialog>
                    </div>
                    <div className="quit-timer-display">
                      <div className="quit-timer-unit">
                        <strong>
                          <NumberFlow value={timer.days} />
                        </strong>
                        <span>天</span>
                      </div>
                      <div className="quit-timer-unit">
                        <strong>
                          <ClockNumber value={timer.hours} hours />
                        </strong>
                        <span>小时</span>
                      </div>
                      <div className="quit-timer-unit">
                        <strong>
                          <ClockNumber value={timer.minutes} />
                        </strong>
                        <span>分</span>
                      </div>
                      <div className="quit-timer-unit">
                        <strong>
                          <ClockNumber value={timer.seconds} />
                        </strong>
                        <span>秒</span>
                      </div>
                    </div>
                    <p className="quit-hero-meta">
                      本轮开始于 {formatBeijingTime(profile.startedAt)} ·
                      按日均约 {profile.cigarettesPerDay} 支、每包约 ¥
                      {profile.pricePerPack} 估算
                    </p>
                  </div>

                  <div className="quit-hero-next">
                    <div className="quit-hero-next-top">
                      <span>
                        {nextMilestone ? "下一阶段目标" : "全部里程碑已达成"}
                      </span>
                      <span>
                        <NumberFlow value={achievedCount} /> /{" "}
                        {HEALTH_MILESTONES.length}
                      </span>
                    </div>
                    <strong>
                      {nextMilestone
                        ? nextMilestone.title
                        : "已完成全部 1 年阶段恢复目标"}
                    </strong>
                    <Progress
                      value={nextMilestoneProgress}
                      aria-label={"下一阶段目标进度"}
                    />
                    <small className="quit-metric-sub">
                      {nextMilestone ? (
                        <>
                          进度{" "}
                          <NumberFlow
                            value={nextMilestoneProgress}
                            suffix="%"
                          />{" "}
                          · 还差{" "}
                          {shortDuration(
                            nextMilestone.seconds - elapsedSeconds,
                          )}
                        </>
                      ) : (
                        "继续保持无烟生活"
                      )}
                    </small>
                  </div>
                </div>

                <div className="quit-metrics-row" aria-label="戒烟累计指标">
                  <div className="quit-metric-col">
                    <div className="quit-metric-label">
                      <CigaretteOff size={14} />
                      大约少抽
                    </div>
                    <div className="quit-metric-value">
                      <NumberFlow
                        value={
                          avoidedCigarettes >= 10
                            ? Math.floor(avoidedCigarettes)
                            : avoidedCigarettes
                        }
                        format={{
                          minimumFractionDigits: avoidedCigarettes < 10 ? 1 : 0,
                          maximumFractionDigits: 1,
                          useGrouping: false,
                        }}
                        suffix=" 支"
                      />
                    </div>
                  </div>
                  <div className="quit-metric-col">
                    <div className="quit-metric-label">
                      <Coins size={14} />
                      大约省下
                    </div>
                    <div className="quit-metric-value">
                      <NumberFlow
                        prefix="¥ "
                        value={savedMoney}
                        format={{
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                          useGrouping: false,
                        }}
                      />
                    </div>
                  </div>
                  <div className="quit-metric-col">
                    <div className="quit-metric-label">
                      <Flame size={14} />
                      历史最长无烟
                    </div>
                    <div className="quit-metric-value">
                      {shortDuration(longestStreakSeconds)}
                    </div>
                  </div>
                  <div className="quit-metric-col">
                    <div className="quit-metric-label">
                      <ShieldCheck size={14} />
                      扛住烟瘾
                    </div>
                    <div className="quit-metric-value">
                      <NumberFlow
                        value={state?.cravingCount ?? 0}
                        suffix=" 次"
                      />
                    </div>
                  </div>
                </div>
              </section>

              <section
                className="quit-flat-section"
                aria-label="健康恢复里程碑"
              >
                <div className="quit-section-header">
                  <div className="quit-section-title">
                    <HeartPulse size={16} />
                    <h2>身体恢复里程碑</h2>
                    <span className="quit-section-count">
                      已达成 <NumberFlow value={achievedCount} /> /{" "}
                      {HEALTH_MILESTONES.length}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    aria-expanded={showAllMilestones}
                    aria-controls={milestonesId}
                    onClick={() => {
                      if (!reduceMotion) {
                        milestoneHeightBeforeToggle.current =
                          milestonesPanel.current?.getBoundingClientRect()
                            .height ?? null;
                      }
                      setShowAllMilestones((v) => !v);
                    }}
                  >
                    {showAllMilestones
                      ? "仅看近期阶段"
                      : `查看全部 ${HEALTH_MILESTONES.length} 项`}
                    <ChevronDown data-icon="inline-end" aria-hidden="true" />
                  </Button>
                </div>

                <div
                  id={milestonesId}
                  ref={milestonesPanel}
                  className="overflow-clip"
                >
                  <div ref={milestonesGrid} className="quit-milestones-grid">
                    <AnimatePresence initial={false} mode="popLayout">
                      {visibleMilestones.map((milestone) => {
                        const done = elapsedSeconds >= milestone.seconds;
                        const pct = Math.min(
                          100,
                          Math.round(
                            (elapsedSeconds / milestone.seconds) * 100,
                          ),
                        );
                        return (
                          <motion.article
                            key={milestone.id}
                            layout={reduceMotion ? false : "position"}
                            layoutDependency={showAllMilestones}
                            initial={reduceMotion ? false : { opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={reduceMotion ? undefined : { opacity: 0 }}
                            transition={{
                              duration: 0.14,
                              layout: { duration: 0.22, ease: "easeOut" },
                            }}
                            className={`quit-milestone-item ${done ? "is-done" : ""}`}
                          >
                            <div className="quit-milestone-top">
                              <strong>{milestone.title}</strong>
                              <span className="quit-milestone-status">
                                {done ? (
                                  <>
                                    <Check size={11} />
                                    已达成
                                  </>
                                ) : (
                                  <NumberFlow value={pct} suffix="%" />
                                )}
                              </span>
                            </div>
                            <p className="quit-milestone-desc">
                              {milestone.description}
                            </p>
                            <Progress
                              value={pct}
                              aria-label={milestone.title}
                            />
                          </motion.article>
                        );
                      })}
                    </AnimatePresence>
                  </div>
                </div>
              </section>

              <div className="quit-bottom-grid">
                <section
                  className="quit-flat-section"
                  aria-label="触发原因统计"
                >
                  <div className="quit-section-header">
                    <div className="quit-section-title">
                      <Activity size={16} />
                      <h2>触发原因分布</h2>
                    </div>
                    <span className="quit-section-count">
                      共 {totalTriggerEvents} 次记录
                    </span>
                  </div>
                  {!state?.triggerStats.length ? (
                    <div className="quit-sub-empty">
                      暂无记录。当你点击「扛住了一次烟瘾」或「记录复吸」后，这里会统计最常诱发烟瘾的场景。
                    </div>
                  ) : (
                    <div className="quit-trigger-list">
                      {state.triggerStats.map((item) => {
                        const pct = Math.round(
                          (item.totalCount / Math.max(totalTriggerEvents, 1)) *
                            100,
                        );
                        return (
                          <div key={item.tag} className="quit-trigger-row">
                            <div className="quit-trigger-meta">
                              <strong>{item.tag}</strong>
                              <span>
                                扛住 {item.cravingCount} · 复吸{" "}
                                {item.relapseCount} ({pct}%)
                              </span>
                            </div>
                            <Progress value={pct} aria-label={item.tag} />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section
                  className="quit-flat-section"
                  aria-label="烟瘾与复吸日志"
                >
                  <div className="quit-section-header">
                    <div className="quit-section-title">
                      <Timer size={16} />
                      <h2>烟瘾与复吸日志</h2>
                    </div>
                    <FilterToggleGroup
                      ariaLabel="烟瘾与复吸记录筛选"
                      value={eventFilter}
                      onChange={setEventFilter}
                      items={[
                        { value: "all", label: "全部" },
                        { value: "craving", label: "扛住烟瘾" },
                        { value: "relapse", label: "复吸重置" },
                      ]}
                    />
                  </div>

                  {!filteredEvents.length ? (
                    <div className="quit-sub-empty">
                      {eventFilter === "all"
                        ? "还没有烟瘾或复吸记录，继续稳步向前。"
                        : "当前筛选下暂无记录。"}
                    </div>
                  ) : (
                    <div className="quit-events-list">
                      {filteredEvents.map((item) => (
                        <article key={item.id} className="quit-event-item">
                          <div className="quit-event-body">
                            <div className="quit-event-tags">
                              <span
                                className={`quit-event-kind is-${item.kind}`}
                              >
                                {item.kind === "craving"
                                  ? "扛住烟瘾"
                                  : "复吸重置"}
                              </span>
                              {item.triggerTag && (
                                <span className="quit-event-trigger">
                                  {item.triggerTag}
                                </span>
                              )}
                              <span className="quit-event-time">
                                {formatBeijingTime(item.occurredAt)}
                              </span>
                            </div>
                            {item.kind === "relapse" && (
                              <span className="quit-event-streak">
                                重置前本轮坚持了{" "}
                                {shortDuration(item.streakSeconds, false)}
                              </span>
                            )}
                            {item.notes && (
                              <p className="quit-event-notes">{item.notes}</p>
                            )}
                          </div>
                          <div className="quit-event-actions">
                            <AnimatePresence mode="wait" initial={false}>
                              {confirmDeleteId === item.id ? (
                                <motion.div
                                  key="confirm"
                                  className="quit-event-actions"
                                  initial={
                                    reduceMotion
                                      ? false
                                      : { opacity: 0, scale: 0.94, x: 6 }
                                  }
                                  animate={{ opacity: 1, scale: 1, x: 0 }}
                                  exit={
                                    reduceMotion
                                      ? undefined
                                      : { opacity: 0, scale: 0.94 }
                                  }
                                  transition={{ duration: 0.14 }}
                                >
                                  <Button
                                    variant="destructive"
                                    size="sm"
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleDeleteEvent(item.id)
                                    }
                                  >
                                    确认删除
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    取消
                                  </Button>
                                </motion.div>
                              ) : (
                                <MotionButton
                                  variant="ghost"
                                  size="icon-sm"
                                  key="delete"
                                  type="button"
                                  className="danger-hover"
                                  disabled={busy}
                                  aria-label="删除记录"
                                  title="删除这条记录"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  initial={
                                    reduceMotion ? false : { opacity: 0 }
                                  }
                                  animate={{ opacity: 1 }}
                                  exit={
                                    reduceMotion ? undefined : { opacity: 0 }
                                  }
                                  transition={{ duration: 0.12 }}
                                >
                                  <Trash2 size={14} />
                                </MotionButton>
                              )}
                            </AnimatePresence>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
        </>
      )}
    </motion.section>
  );
}
