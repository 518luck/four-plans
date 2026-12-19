import type { Board, Task, TaskTagRelation } from "../../shared/contracts";
import { addDays, beijingDate, taskDeadline } from "../../shared/planDates.mjs";
import { listBlogTagRelations } from "./blog";
import { parseDate, statistics, taskPlacement } from "./domain";
import {
  generateRecurringTasks,
  listRecurringPlans,
  loadRecurringSchedule,
} from "./recurringTasks";
import { loadReminderSettings, pendingReminderAt } from "./reminders";
import { listTags } from "./tags";
import { readTasks } from "./tasks";

type DB = Pick<D1Database, "prepare" | "batch">;

function expiredAt(end: string, cutoff = "00:00") {
  return new Date(`${addDays(end, 1)}T${cutoff}:00+08:00`).toISOString();
}

export async function loadBoard(
  db: DB,
  now: Date,
  params: URLSearchParams,
): Promise<Board> {
  const calendarDate = beijingDate(now);
  const date = params.get("date") || calendarDate;
  parseDate(date);
  const schedule = await loadRecurringSchedule(db, now);
  const recurringDate = date === calendarDate ? schedule.date : date;
  await generateRecurringTasks(db, now);
  // Read only after newly generated occurrences and their tasks are committed.
  const includeRelations = params.get("tagRelations") === "1";
  const [tasks, plans, tags, reminderSettings, blogTagRelations] =
    await Promise.all([
      readTasks(db),
      listRecurringPlans(db, schedule.date),
      listTags(db),
      loadReminderSettings(db),
      includeRelations ? listBlogTagRelations(db) : undefined,
    ]);
  const taskTagRelations: TaskTagRelation[] | undefined = includeRelations
    ? []
    : undefined;
  const buckets: Record<Task["bucket"], Task[]> = {
    today: [],
    three: [],
    week: [],
    month: [],
  };
  const trash: Task[] = [];
  const shelved: Task[] = [];
  let nextReminder: Board["nextReminder"];
  let nextReminderTime = Infinity;
  const nowTime = now.getTime();
  for (const task of tasks) {
    const time = pendingReminderAt(task, calendarDate);
    if (time >= nowTime && time < nextReminderTime) {
      nextReminderTime = time;
      nextReminder = {
        taskId: task.id,
        title: task.title,
        at: new Date(time).toISOString(),
      };
    }
    const placement = taskPlacement(task, date, recurringDate);
    if (taskTagRelations && task.tagIds.length) {
      taskTagRelations.push({
        id: task.id,
        title: task.title,
        date: task.date,
        tagIds: task.tagIds,
        status:
          placement === "trash" || placement === "shelved"
            ? placement
            : task.done
              ? "done"
              : "pending",
      });
    }
    if (placement === "trash") {
      task.trashedAt = task.deletedAt ?? expiredAt(taskDeadline(task));
      trash.push(task);
    } else if (placement === "shelved") shelved.push(task);
    else if (placement) buckets[placement].push(task);
  }
  const recurringPlans: Board["recurringPlans"] = [];
  const endedRecurringPlans: Board["endedRecurringPlans"] = [];
  const shelvedRecurringPlans: Board["shelvedRecurringPlans"] = [];
  for (const plan of plans) {
    if (plan.shelvedAt) shelvedRecurringPlans.push(plan);
    else if (plan.status === "stopped" || plan.end < schedule.date) {
      plan.trashedAt ??= expiredAt(plan.end, schedule.cutoffTime);
      endedRecurringPlans.push(plan);
    } else recurringPlans.push(plan);
  }
  return {
    date,
    recurringDate,
    recurringCutoffTime: schedule.cutoffTime,
    buckets,
    trash,
    shelved,
    tags,
    taskTagRelations,
    blogTagRelations,
    recurringPlans,
    endedRecurringPlans,
    shelvedRecurringPlans,
    statistics: statistics(tasks, now),
    reminderSettings,
    nextReminder,
    syncedAt: now.toISOString(),
  };
}
