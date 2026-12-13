import { dequal } from "dequal/lite";
import {
  BUCKET_ORDER,
  type Board,
  type ReminderSettings,
  type Task,
  type TaskTag,
} from "../../shared/contracts.ts";
import { reminderAt } from "../../shared/planDates.mts";

type PendingUpdate = { change: Partial<Task>; date: string };

function changesPlacement(task: Task, change: Partial<Task>) {
  return (
    (change.bucket !== undefined && change.bucket !== task.bucket) ||
    (change.date !== undefined && change.date !== task.date)
  );
}

function findTask(board: Board, id: string): Task | undefined {
  for (const bucket of BUCKET_ORDER) {
    const task = board.buckets[bucket].find((item) => item.id === id);
    if (task) return task;
  }
  return board.trash.find((task) => task.id === id);
}

function optimisticTask(task: Task, change: Partial<Task>): Task {
  const next = { ...task, ...change };
  if (change.done === true && !task.done && !change.completedAt) {
    next.completedAt = new Date().toISOString();
  } else if (change.done === false) {
    next.completedAt = undefined;
  }
  return next;
}

function updateNextReminder(
  current: Board["nextReminder"],
  next: Task,
): Board["nextReminder"] {
  if (current?.taskId !== next.id) return current;
  // Only the server knows which off-board task might be next.
  if (
    next.done ||
    next.deletedAt ||
    next.remindedAt ||
    reminderAt(next) !== Date.parse(current.at)
  )
    return undefined;
  return { ...current, title: next.title };
}

function replaceTask(board: Board, task: Task, next: Task): Board {
  const nextReminder = updateNextReminder(board.nextReminder, next);
  if (changesPlacement(task, next)) return { ...board, nextReminder };
  const replace = (list: Task[]) =>
    list.map((item) => (item === task ? next : item));
  const nextBuckets = { ...board.buckets };
  for (const bucket of BUCKET_ORDER) {
    const list = board.buckets[bucket];
    if (!list.includes(task)) continue;
    nextBuckets[bucket] = replace(list).sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        b.importance - a.importance ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
    break;
  }
  const counted = (item: Task) => !item.deletedAt;
  const completed = (item: Task) => counted(item) && item.done;
  const statistics = {
    ...board.statistics,
    totalPlans:
      board.statistics.totalPlans +
      Number(counted(next)) -
      Number(counted(task)),
    completedPlans:
      board.statistics.completedPlans +
      Number(completed(next)) -
      Number(completed(task)),
  };
  statistics.completionRate = statistics.totalPlans
    ? Math.round((statistics.completedPlans * 100) / statistics.totalPlans)
    : 0;
  return {
    ...board,
    nextReminder,
    buckets: nextBuckets,
    trash: board.trash.includes(task) ? replace(board.trash) : board.trash,
    statistics,
  };
}

/** Keep confirmed data separate so failing one request cannot undo another. */
export class BoardUpdates {
  private board: Board | null = null;
  private pending = new Map<string, PendingUpdate>();

  replace(board: Board): void {
    // A fresh server timestamp alone does not change any rendered data.
    if (
      this.board &&
      dequal({ ...this.board, syncedAt: board.syncedAt }, board)
    )
      return;
    this.board = board;
  }

  clear(): void {
    this.board = null;
    this.pending.clear();
  }

  begin(task: Task, change: Partial<Task>): void {
    if (!this.board) return;
    this.pending.set(task.id, { change, date: this.board.date });
  }

  finish(id: string, serverTask?: Task): void {
    if (!this.pending.delete(id) || !this.board || !serverTask) return;
    const current = findTask(this.board, id);
    if (!current || current.version > serverTask.version) return;
    // PATCH returns a complete task. Omitted fields have been cleared.
    this.board = replaceTask(this.board, current, serverTask);
  }

  setReminderSettings(settings: ReminderSettings): void {
    if (this.board) this.board = { ...this.board, reminderSettings: settings };
  }

  setTaskTag(tag: TaskTag): void {
    if (!this.board) return;
    const taskTags = [...this.board.taskTags];
    const index = taskTags.findIndex((item) => item.id === tag.id);
    if (index === -1) taskTags.push(tag);
    else taskTags[index] = tag;
    this.board = { ...this.board, taskTags };
  }

  snapshot(): Board | null {
    let result = this.board;
    if (!result) return null;
    for (const [id, { change, date }] of this.pending) {
      if (date !== result.date) continue;
      const task = findTask(result, id);
      if (!task || changesPlacement(task, change)) continue;
      result = replaceTask(result, task, optimisticTask(task, change));
    }
    return result;
  }
}
