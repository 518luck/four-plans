import PageLoading from "./PageLoading";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  AlarmClock,
  CalendarDays,
  CalendarRange,
  Clock3,
  Ellipsis,
  ListFilter,
  NotebookPen,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat2,
  Trash2,
  X,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type {
  MascotDiarySchedule,
  ScheduledChat,
  ScheduledChatRun,
  ScheduledTaskList,
} from "../../shared/contracts";
import { diaryNextRun, diarySchedule } from "../../shared/chatSchedule.mts";
import { featureModel } from "../../shared/modelDefaults.mts";
import { ApiError, jsonBody, request } from "./api";
import { ChatCatalogKind, ChatCatalogNoResults } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import ConfirmDialog from "./ConfirmDialog";
import DiaryScheduleDetails from "./DiaryScheduleDetails";
import ScheduledTaskEditor from "./ScheduledTaskEditor";
import ScheduledRunHistory from "./ScheduledRunHistory";
import {
  diaryDescription,
  formatRunTime,
  nextRunLabel,
  repeatLabel,
  states,
} from "./scheduledChatView";
import type { MascotSettingsState } from "./useMascotSettings";
import "./scheduled-tasks.css";

const endpoint = "/api/scheduled-tasks";
const icons = {
  once: AlarmClock,
  daily: Clock3,
  weekdays: Repeat2,
  weekly: CalendarDays,
  monthly: CalendarRange,
};
const filters = { all: "全部任务", ...states };

export type ScheduleNavigation = {
  selectedId?: string;
  revision: number;
  onSelect: (id?: string) => void;
  onOpenChat?: (run: ScheduledChatRun) => void;
  onChatUpdated: () => void;
  onOpenProviders: () => void;
  onOpenDiary: () => void;
};

function listRows(
  data: ScheduledTaskList,
  mascotName: string,
  settings: MascotSettingsState["settings"],
) {
  function modelLabel(task: ScheduledChat | MascotDiarySchedule) {
    if (task.model) return task.model;
    const model =
      settings &&
      featureModel(settings, "id" in task ? "scheduled" : "diary").model;
    return model ? `跟随默认模型 · ${model}` : "跟随默认模型";
  }
  const { diary } = data;
  const next = diaryNextRun(diary);
  const state = !diary.enabled ? "paused" : next ? "active" : "completed";
  const lastStatus =
    diary.state === "running" || diary.state === "failed" ? diary.state : null;
  const rows = data.tasks.map((task) => ({
    id: task.id,
    name: task.name,
    model: modelLabel(task),
    prompt: task.prompt,
    state: task.state,
    lastStatus: task.lastStatus,
    icon: icons[task.schedule.repeat],
    next: task.nextRunAt,
    nextLabel: nextRunLabel(task),
    repeat: repeatLabel(task.schedule),
    task: task as ScheduledChat | undefined,
  }));
  rows.push({
    id: "mascot-diary",
    name: diary.name ?? `${mascotName}日记`,
    model: modelLabel(diary),
    prompt: diary.prompt ?? diaryDescription,
    state,
    lastStatus,
    icon: NotebookPen,
    next,
    nextLabel: nextRunLabel({ state, lastStatus, nextRunAt: next }),
    repeat: repeatLabel(diarySchedule(diary)),
    task: undefined,
  });
  return rows.sort((a, b) =>
    a.next && b.next
      ? a.next.localeCompare(b.next)
      : Number(Boolean(b.next)) - Number(Boolean(a.next)),
  );
}

export default function ScheduledTasksPanel({
  visible,
  search,
  searchField,
  clearSearch,
  mascotName,
  config,
  navigation,
  onUnauthorized,
}: {
  visible: boolean;
  search: string;
  searchField: ReactNode;
  clearSearch: () => void;
  mascotName: string;
  config: MascotSettingsState;
  navigation: ScheduleNavigation;
  onUnauthorized: () => void;
}) {
  const id = useId();
  const {
    selectedId,
    onSelect,
    onOpenDiary,
    onOpenChat,
    onChatUpdated,
  } = navigation;
  const [data, setData] = useState<ScheduledTaskList>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("all");
  const [editor, setEditor] = useState<
    "create" | MascotDiarySchedule | ScheduledChat
  >();
  const [deleting, setDeleting] = useState<ScheduledChat>();
  const [pending, setPending] = useState<{
    id: string;
    action: "run" | "toggle" | "delete";
  }>();
  const details = useRef<HTMLElement>(null);
  const refreshing = useRef(false);
  const rows =
    visible && data ? listRows(data, mascotName, config.settings) : [];
  const selected = rows.find((item) => item.id === selectedId);
  const task = selected?.task;
  const busy = Boolean(pending || selected?.lastStatus === "running");
  const matches = rows.filter(
    (row) =>
      (filter === "all" || row.state === filter) &&
      matchesCatalog(search, row.name, row.prompt, row.repeat, row.model),
  );

  function refresh() {
    setRevision((n) => n + 1);
  }

  useEffect(() => {
    if (!visible || pending) return;
    const controller = new AbortController();
    const { signal } = controller;
    refreshing.current = true;
    void request<ScheduledTaskList>(endpoint, { signal })
      .then((result) => {
        if (!signal.aborted) {
          setData(result);
          setLoadError("");
        }
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setLoadError(cause.message);
      })
      .finally(() => {
        if (!signal.aborted) refreshing.current = false;
      });
    return () => controller.abort();
  }, [visible, revision, navigation.revision, pending, onUnauthorized]);

  useEffect(() => {
    if (!visible || pending || !data) return;
    const running =
      data.diary.state === "running" ||
      data.tasks.some((item) => item.lastStatus === "running");
    const timer = window.setInterval(
      () => {
        if (!document.hidden && !refreshing.current) refresh();
      },
      running ? 3000 : 30_000,
    );
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [data, pending, visible]);

  useEffect(() => {
    if (visible && selected) details.current?.focus();
  }, [visible, selected?.id]);

  if (!visible) return null;

  function closeDetails() {
    onSelect(undefined);
    requestAnimationFrame(() =>
      document.getElementById(id + "-" + selectedId)?.focus(),
    );
  }

  function saved(item: ScheduledChat | MascotDiarySchedule) {
    setEditor(undefined);
    setError("");
    clearSearch();
    setFilter("all");
    if (!("id" in item)) {
      updateDiary(item);
      return;
    }
    setData(
      (previous) =>
        previous && {
          ...previous,
          tasks: [
            item,
            ...previous.tasks.filter((other) => other.id !== item.id),
          ],
        },
    );
    onSelect(item.id);
    refresh();
  }

  function updateDiary(diary: MascotDiarySchedule) {
    setData((previous) => previous && { ...previous, diary });
  }

  async function act(
    item: ScheduledChat | MascotDiarySchedule,
    action: NonNullable<typeof pending>["action"],
  ) {
    if (pending) return;
    const id = "id" in item ? item.id : "mascot-diary";
    const path = `${endpoint}/${id}`;
    setPending({ id, action });
    setError("");
    try {
      if (!("id" in item)) {
        if (action === "toggle") {
          updateDiary(
            await request<MascotDiarySchedule>(path, {
              method: "PATCH",
              body: jsonBody({ enabled: !item.enabled }),
            }),
          );
        } else if (action === "run") {
          const diary = await request<MascotDiarySchedule>(path + "/run", {
            method: "POST",
            body: jsonBody({}),
            timeoutMs: 25_000,
          });
          updateDiary(diary);
          if (
            diary.state === "saved" ||
            (diary.date === item.date &&
              item.state === "ai" &&
              diary.state === "ai")
          ) {
            toast.add({
              id: "mascot-diary-already-written",
              type: "info",
              title:
                diary.state === "saved"
                  ? "今天的日记已保存或清空，不会覆盖。"
                  : "今天已经写过日记了，每天只写一次。",
            });
          }
        }
        return;
      }
      if (action === "delete") {
        await request<void>(path, { method: "DELETE" });
        setData(
          (previous) =>
            previous && {
              ...previous,
              tasks: previous.tasks.filter((other) => other.id !== item.id),
            },
        );
        onSelect(undefined);
        return;
      }
      const updated =
        action === "run"
          ? await request<ScheduledChat>(path + "/run", {
              method: "POST",
              body: jsonBody({}),
              timeoutMs: 70_000,
            })
          : await request<ScheduledChat>(path, {
              method: "PATCH",
              body: jsonBody({ enabled: item.state !== "active" }),
            });
      setData(
        (previous) =>
          previous && {
            ...previous,
            tasks: previous.tasks.map((entry) =>
              entry.id === item.id ? updated : entry,
            ),
          },
      );
      if (action === "run" && updated.lastStatus === "succeeded")
        onChatUpdated();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setPending(undefined);
      setDeleting(undefined);
    }
  }

  return (
    <section
      className="schedule-page"
      aria-labelledby={id}
      data-detail={Boolean(selected)}
    >
      {(loadError || error) && (
        <Alert variant="destructive">
          <AlertDescription>
            {loadError || error}
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                setError("");
                refresh();
              }}
            >
              重新读取
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <div className="schedule-master">
        <header className="schedule-toolbar">
          <h1 id={id}>定时任务</h1>
          <div className="schedule-search">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    data-filtered={filter !== "all"}
                    aria-label="筛选定时任务"
                    title="筛选定时任务"
                  />
                }
              >
                <ListFilter />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-36">
                <DropdownMenuGroup>
                  <DropdownMenuRadioGroup
                    value={filter}
                    onValueChange={setFilter}
                  >
                    {Object.entries(filters).map(([value, label]) => (
                      <DropdownMenuRadioItem
                        key={value}
                        value={value}
                        closeOnClick
                      >
                        {label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {searchField}
          </div>
          <Button
            size="sm"
            className="rounded-full px-4"
            onClick={() => setEditor("create")}
            disabled={!data}
          >
            <Plus data-icon="inline-start" /> 添加
          </Button>
        </header>
        {!data && !loadError && <PageLoading>正在读取定时任务…</PageLoading>}
        {data &&
          (matches.length ? (
            <>
              <div className="schedule-columns" aria-hidden="true">
                <span>任务</span>
                <span>下次运行</span>
                <span>已安排</span>
              </div>
              <ul aria-label="定时任务列表" className="schedule-list">
                {matches.map(
                  ({
                    id: key,
                    icon: Icon,
                    name,
                    lastStatus,
                    nextLabel,
                    repeat,
                  }) => (
                    <li key={key}>
                      <Button
                        id={id + "-" + key}
                        variant="ghost"
                        aria-current={key === selectedId ? "true" : undefined}
                        onClick={() => onSelect(key)}
                      >
                        <span className="schedule-name">
                          {lastStatus === "running" ? (
                            <Spinner />
                          ) : (
                            <Icon aria-hidden="true" />
                          )}
                          <span className="truncate" title={name}>
                            {name}
                          </span>
                          <ChatCatalogKind kind="Scheduler" />
                          {lastStatus === "failed" && <small>上次失败</small>}
                        </span>
                        <span>{nextLabel}</span>
                        <span className="truncate" title={repeat}>
                          {repeat}
                        </span>
                      </Button>
                    </li>
                  ),
                )}
              </ul>
            </>
          ) : (
            <ChatCatalogNoResults />
          ))}
      </div>

      {data && selected && (
        <aside
          className="schedule-detail"
          ref={details}
          tabIndex={-1}
          key={selected.id}
          aria-label={`${selected.name}的任务详情`}
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              !event.defaultPrevented &&
              event.currentTarget.contains(event.target as Node)
            )
              closeDetails();
          }}
        >
          <header>
            <selected.icon aria-hidden="true" />
            <div>
              <h2 title={selected.name}>{selected.name}</h2>
              <p className="schedule-meta">
                {selected.lastStatus === "running"
                  ? "运行中"
                  : states[selected.state]}
                {selected.next && (
                  <>
                    {" "}
                    · 下次运行{" "}
                    <time
                      dateTime={selected.next}
                      className="whitespace-nowrap"
                    >
                      {formatRunTime(selected.next)}
                    </time>
                  </>
                )}
              </p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger
                disabled={busy}
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="更多任务操作"
                    title="更多任务操作"
                  />
                }
              >
                <Ellipsis />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-40">
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onClick={() => void act(task ?? data.diary, "run")}
                  >
                    <Play /> 立即运行
                  </DropdownMenuItem>
                  {selected.state !== "completed" && (
                    <DropdownMenuItem
                      onClick={() => void act(task ?? data.diary, "toggle")}
                    >
                      {selected.state === "active" ? (
                        <>
                          <Pause /> 暂停任务
                        </>
                      ) : (
                        <>
                          <Play /> 恢复任务
                        </>
                      )}
                    </DropdownMenuItem>
                  )}
                  {task && (
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => setDeleting(task)}
                    >
                      <Trash2 /> 删除任务
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="编辑任务"
              title="编辑任务"
              disabled={busy}
              onClick={() => setEditor(task ?? data.diary)}
            >
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="关闭任务详情"
              title="关闭任务详情"
              onClick={closeDetails}
            >
              <X />
            </Button>
          </header>
          <div className="schedule-detail-body">
            {task ? (
              <>
                <div className="schedule-quick">
                  <span>
                    {repeatLabel(task.schedule)} · 北京时间 {task.schedule.time}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void act(task, "run")}
                  >
                    {(pending?.id === task.id && pending.action === "run") ||
                    task.lastStatus === "running" ? (
                      <>
                        <Spinner data-icon="inline-start" /> 运行中
                      </>
                    ) : (
                      <>
                        <Play data-icon="inline-start" /> 立即运行
                      </>
                    )}
                  </Button>
                </div>
                <ScheduledRunHistory
                  key={`${task.lastRunId}-${task.lastStatus}-${navigation.revision}`}
                  task={task}
                  modelLabel={selected.model}
                  onOpenChat={onOpenChat}
                  onUnauthorized={onUnauthorized}
                />
              </>
            ) : data.diary.state === "running" ||
              (pending?.id === selected.id &&
                pending.action === "run" &&
                (data.diary.state === "idle" ||
                  data.diary.state === "failed")) ? (
              <p className="ai-chat-wait" role="status">
                <Spinner /> 正在写日记…
              </p>
            ) : (
              <DiaryScheduleDetails
                schedule={data.diary}
                onOpenDiary={onOpenDiary}
                onUnauthorized={onUnauthorized}
              />
            )}
          </div>
        </aside>
      )}
      {editor && (
        <ScheduledTaskEditor
          task={editor === "create" ? undefined : editor}
          mascotName={mascotName}
          config={config}
          onSaved={saved}
          onClose={() => setEditor(undefined)}
          onUnauthorized={onUnauthorized}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`删除「${deleting.name}」？`}
          description="任务和运行记录将被删除。已经生成的聊天会保留。"
          busy={Boolean(pending)}
          action="删除任务"
          onCancel={() => setDeleting(undefined)}
          onConfirm={() => act(deleting, "delete")}
        />
      )}
    </section>
  );
}
