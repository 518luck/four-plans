import {
  PLAN_BUCKETS,
  type BoardChange,
  type BoardProposal,
  type Tag,
  type Task,
} from "../../shared/contracts";
import {
  beijingDate,
  reminderAt,
  taskDeadline,
} from "../../shared/planDates.mjs";
import { bad, conflict, taskPlacement } from "./domain";
import type { DB } from "./http";
import {
  cutoffStatements,
  defaultRecurringCutoff,
  loadRecurringSchedule,
  recurringCutoffQuery,
} from "./recurringTasks";
import {
  editStatement,
  findTask,
  prepareTaskEdit,
  reminderChanged,
  shelveStatement,
  trashStatement,
} from "./tasks";

export async function previewEdit(
  db: DB,
  task: Task,
  patch: BoardChange["patch"],
  now: Date,
  tags: Tag[],
  pendingTag?: Tag,
) {
  const updated = await prepareTaskEdit(
    db,
    task,
    patch,
    now,
    undefined,
    pendingTag,
  );
  const lines: string[] = [];
  if (task.title !== updated.title)
    lines.push("改名为「" + updated.title + "」");
  if (task.notes !== updated.notes)
    lines.push(
      updated.notes ? "备注改为「" + updated.notes + "」" : "清空备注",
    );
  if (task.done !== updated.done)
    lines.push(updated.done ? "标为已完成" : "撤销完成");
  if (task.importance !== updated.importance)
    lines.push(`星级 ${task.importance} → ${updated.importance}`);
  if (
    task.bucket !== updated.bucket ||
    task.date !== updated.date ||
    task.deadline !== updated.deadline
  ) {
    const placement = taskPlacement(updated, beijingDate(now));
    lines.push(
      `${PLAN_BUCKETS[updated.bucket].name} · ${updated.date} 至 ${taskDeadline(updated)}` +
        (!placement ? "（暂不在四格显示）" : ""),
    );
  }
  if (reminderChanged(task, updated)) {
    if (updated.reminderTime && reminderAt(updated) <= now.getTime())
      bad("提醒时间已过，请选择未来的时间");
    lines.push(
      updated.reminderTime
        ? `提醒改为 ${updated.reminderDate} ${updated.reminderTime}，提前 ${updated.reminderAdvance ?? 0} 分钟`
        : "取消提醒",
    );
  }
  if (JSON.stringify(task.tagIds) !== JSON.stringify(updated.tagIds)) {
    const names = updated.tagIds.map(
      (id) => tags.find((tag) => tag.id === id)?.name ?? bad("计划标签不存在"),
    );
    lines.push(names.length ? "标签改为 " + names.join("、") : "清空标签");
  }
  if (!lines.length) bad("计划没有变化，无需提交");
  return lines;
}

// Only server-generated, stored changes are accepted. The browser sends a message ID and a decision.
export async function decideBoardChanges(
  db: DB,
  id: string,
  draft: BoardProposal,
  cancel: boolean,
  now: Date,
) {
  const today = beijingDate(now);
  if (draft.state !== "pending" || draft.date !== today) conflict();
  const writes = [];
  if (!cancel) {
    const schedule = await loadRecurringSchedule(db, now);
    for (const { id, version, action, patch } of draft.changes) {
      const task = await findTask(db, id);
      const placement = taskPlacement(task, today, schedule.date);
      if (
        task.version !== version ||
        !placement ||
        placement === "trash" ||
        placement === "shelved"
      )
        conflict();
      if (action === "edit") {
        const updated = await prepareTaskEdit(db, task, patch, now);
        if (
          reminderChanged(task, updated) &&
          updated.reminderTime &&
          reminderAt(updated) <= now.getTime()
        )
          bad("提醒时间已过，请重新设置");
        writes.push(editStatement(db, task, updated, true));
      } else if (action === "shelve") {
        if (task.done || task.recurringId) conflict();
        writes.push(shelveStatement(db, id, version, now.toISOString(), true));
      } else {
        writes.push(trashStatement(db, id, version, now.toISOString(), true));
      }
    }
    if (draft.cutoff)
      writes.push(
        ...cutoffStatements(db, now, schedule, draft.cutoff.to, true),
      );
  }
  // Recheck the whole set at claim time. Every following statement requires the previous write to have succeeded.
  const claim = db
    .prepare(
      `UPDATE ai_chat_messages SET proposal_json=json_set(proposal_json,'$.state',?1)
     WHERE id=?2 AND role='assistant' AND proposal_json->>'$.state'='pending'
     AND session_id IN (SELECT id FROM ai_chat_sessions WHERE user_id=1)
     AND (?3 OR (
       (json_extract(proposal_json,'$.cutoff') IS NULL OR
         proposal_json->>'$.cutoff.from'=COALESCE((${recurringCutoffQuery}),?4))
       AND NOT EXISTS (
         SELECT 1 FROM json_each(proposal_json,'$.changes') c WHERE NOT EXISTS (
           SELECT 1 FROM tasks WHERE user_id=1 AND deleted_at IS NULL AND shelved_at IS NULL
           AND id=c.value->>'$.id' AND version=c.value->>'$.version'
         )
       )
     )) RETURNING proposal_json`,
    )
    .bind(
      cancel ? "cancelled" : "applied",
      id,
      Number(cancel),
      defaultRecurringCutoff,
    );
  const [saved] = await db.batch<{ proposal_json: string }>([claim, ...writes]);
  if (!saved.results.length) conflict();
  return JSON.parse(saved.results[0].proposal_json) as BoardProposal;
}
