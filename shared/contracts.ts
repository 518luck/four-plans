export type Bucket = "today" | "three" | "week" | "month";
export interface Task {
  id: string;
  recurringId?: string;
  title: string;
  notes: string;
  bucket: Bucket;
  date: string;
  done: boolean;
  priority: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  completedAt?: string;
  completionDateEstimated?: boolean;
  reminderDate?: string;
  reminderTime?: string;
  reminderAdvance?: number;
  remindedAt?: string;
  cancelledAt?: string;
}
export interface ActivityDay {
  date: string;
  count: number;
  cumulative: number;
}
export interface PlanStatistics {
  totalPlans: number;
  completedPlans: number;
  completionRate: number;
  longestStreak: number;
  currentStreak: number;
  estimatedCompletions: number;
  start: string;
  end: string;
  days: ActivityDay[];
  years: number[];
}
export interface DayDetail {
  date: string;
  completed: Task[];
  uncompleted: Task[];
  total: number;
  rate: number;
}
export interface ReminderSettings {
  enabled: boolean;
  webhookUrl: string;
  webhookSecret?: string;
  defaultAdvance: number;
}
export interface Board {
  date: string;
  periods: Record<Bucket, { start: string; end: string }>;
  buckets: Record<Bucket, Task[]>;
  carryovers: Task[];
  cancelled: Task[];
  trash: Task[];
  syncedAt: string;
  statistics: PlanStatistics;
  recurringPlans: RecurringPlan[];
  reminderSettings?: ReminderSettings;
}
export interface Session {
  configured: boolean;
  bootstrapRequired?: boolean;
  user: { username: string } | null;
}
export interface RecurringPlan {
  id: string;
  title: string;
  notes: string;
  start: string;
  end: string;
  status: "active" | "paused" | "stopped";
  effectiveDate: string;
  version: number;
  generated: number;
  completed: number;
  missed?: number;
  createdAt: string;
  updatedAt: string;
}
export type RecurringDayStatus =
  | "completed"
  | "missed"
  | "pending"
  | "upcoming"
  | "paused";

export interface RecurringRecord {
  date: string;
  status: RecurringDayStatus;
  done: boolean;
  taskId?: string;
  version?: number;
  completedAt?: string;
}

export interface RecurringHistory {
  planId: string;
  totalDays: number;
  passedDays: number;
  completedDays: number;
  missedDays: number;
  currentStreak: number;
  longestStreak: number;
  records: RecurringRecord[];
}
export interface DailyQuote {
  date: string;
  text: string;
  author: string;
  source: string;
  fallback: boolean;
}
export type QuitEventKind = "craving" | "relapse";
export interface QuitProfile {
  startedAt: string;
  initialStartedAt: string;
  cigarettesPerDay: number;
  pricePerPack: number;
  cigarettesPerPack: number;
  longestStreakSeconds: number;
  relapseCount: number;
  updatedAt: string;
}
export interface QuitEvent {
  id: string;
  kind: QuitEventKind;
  triggerTag: string;
  notes: string;
  streakSeconds: number;
  occurredAt: string;
  createdAt: string;
}
export interface QuitTriggerStat {
  tag: string;
  cravingCount: number;
  relapseCount: number;
  totalCount: number;
}
export interface QuitAdvice {
  id: string;
  text: string;
  category: string;
  source: "ai" | "builtin";
  model?: string;
  fallbackReason?: string;
  createdAt: string;
}
export interface QuitAdviceFavorite {
  id: string;
  text: string;
  category: string;
  source: "ai" | "builtin" | "custom";
  createdAt: string;
}
export interface QuitAdviceSettings {
  enabled: boolean;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyMasked?: string;
}
export interface QuitWarningItem {
  id: string;
  title: string;
  category: string;
  summary: string;
  detail: string;
  imageUrl: string;
  sourceUrl: string;
  credit: string;
  license: string;
}
export type QuitWarningMode = "warning" | "recovery";
export interface QuitWarningsResponse {
  mode: QuitWarningMode;
  items: QuitWarningItem[];
  totalPoolSize: number;
  fetchedAt: string;
}
export interface QuitState {
  profile: QuitProfile | null;
  events: QuitEvent[];
  cravingCount: number;
  relapseCount: number;
  triggerStats: QuitTriggerStat[];
  favorites: QuitAdviceFavorite[];
  aiEnabled: boolean;
  serverNow: string;
}
