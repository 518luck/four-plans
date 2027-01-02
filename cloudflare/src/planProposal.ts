import { rescheduleParameters } from "../../shared/chatToolParameters";
import type { AgentTool } from "./agent/messages";
import type { PlanProposal, Task } from "../../shared/contracts";
import { beijingDate, taskDeadline } from "../../shared/planDates.mjs";
import { bad, HttpError, parseDate, taskFromRow, type Row } from "./domain";
import { mascotSessionId } from "./mascotConversation";
import { decideBoardChanges } from "./boardChanges";
import { requireFutureReminder } from "./planTools";

type DB = Pick<D1Database, "prepare" | "batch">;
const movable =
  "user_id=1 AND done=0 AND deleted_at IS NULL AND shelved_at IS NULL AND recurring_id=''";

async function movableTasks(db: DB, ids: string[]) {
  const { results } = await db
    .prepare(
      `SELECT * FROM tasks WHERE ${movable} AND id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all<Row>();
  return results.map(taskFromRow);
}

function checkMovedReminder(task: Task, date: string, now: Date) {
  if (task.reminderTime && task.reminderDate !== date)
    requireFutureReminder({ ...task, reminderDate: date }, now);
}

export function proposalTool(
  db: DB,
  now: Date,
  onDraft: (proposal: PlanProposal) => void,
  label = "预览计划改期",
): AgentTool {
  const today = beijingDate(now);
  let drafting = false;
  return {
    name: "propose_reschedule",
    label,
    description:
      "用户要求改期时，先用 read_history 查询计划 ID。将所有改动一次提交为待确认草案。不支持已搁置的计划。只支持将未完成的非持久计划改为指定日期的单日计划，提醒随日期移动。补充要求后重新提交完整草案。不能直接执行。",
    parameters: rescheduleParameters,
    execute: async (_, input) => {
      if (drafting) return bad("本轮已有改期草案，请等待确认。");
      const { moves } = input as { moves: { id: string; date: string }[] };
      const ids = new Set(moves.map((m) => m.id));
      if (ids.size !== moves.length || !ids.size || ids.size > 6)
        return bad("请提交 1–6 个不同计划");
      for (const move of moves) {
        parseDate(move.date);
        if (move.date < today) return bad("不能改到过去的日期");
      }
      drafting = true;
      try {
        const tasks = await movableTasks(db, [...ids]);
        const draft = moves.map(({ id, date }) => {
          const task = tasks.find((t) => t.id === id);
          if (!task)
            return bad(
              "计划不存在、已完成、已搁置、已删除或属于持久计划，请重新查询",
            );
          if (task.bucket === "today" && task.date === date)
            return bad("请去掉日期不变的计划");
          checkMovedReminder(task, date, now);
          return {
            id,
            date,
            version: task.version,
            title: task.title,
            from: task.date,
            deadline: taskDeadline(task),
            reminderTime: task.reminderTime,
            reminderDate: task.reminderDate,
          };
        });
        onDraft({ state: "pending", moves: draft });
        return {
          content: [
            {
              type: "text",
              text: "已生成待确认改期卡片，尚未执行。请提示用户查看卡片确认或继续补充要求。",
            },
          ],
          details: undefined,
        };
      } catch (error) {
        drafting = false;
        throw error;
      }
    },
  };
}

export async function decideProposal(
  db: DB,
  id: string,
  decision: unknown,
  now: Date,
) {
  if (decision !== "apply" && decision !== "cancel")
    return bad("请选择确认或取消");
  const stored = await db
    .prepare(
      `SELECT session_id, proposal_json FROM ai_chat_messages WHERE id=? AND role='assistant'
     AND session_id IN (SELECT id FROM ai_chat_sessions WHERE user_id=1)`,
    )
    .bind(id)
    .first<{ session_id: string; proposal_json: string | null }>();
  const draft: PlanProposal | null = stored?.proposal_json
    ? JSON.parse(stored.proposal_json)
    : null;
  if (draft?.kind === "board")
    return decideBoardChanges(db, id, draft, decision === "cancel", now);
  const today = beijingDate(now);
  const session = await mascotSessionId(today);
  const cancel = decision === "cancel";
  // 草案只保存展示用的提醒日期和时间，确认时从同版本计划读取提前量。
  if (
    !cancel &&
    stored?.session_id === session &&
    draft?.state === "pending" &&
    draft.moves.some((m) => m.reminderTime && m.reminderDate !== m.date)
  ) {
    const tasks = await movableTasks(
      db,
      draft.moves.map((m) => m.id),
    );
    for (const { id, version, date } of draft.moves) {
      const task = tasks.find((t) => t.id === id && t.version === version);
      if (task && date >= today) checkMovedReminder(task, date, now);
    }
  }
  // Claim the stored draft and verify the entire batch inside the same D1 transaction.
  const claim = db
    .prepare(
      `UPDATE ai_chat_messages SET proposal_json=json_set(proposal_json,'$.state',?1)
     WHERE id=?2 AND session_id=?3 AND role='assistant' AND proposal_json->>'$.state'='pending'
     AND (?4 OR NOT EXISTS (
        SELECT 1 FROM json_each(proposal_json,'$.moves') m
        WHERE m.value->>'$.date' < ?5 OR NOT EXISTS (
          SELECT 1 FROM tasks WHERE ${movable}
            AND id=m.value->>'$.id' AND version=m.value->>'$.version'
        )
     )) RETURNING proposal_json`,
    )
    .bind(cancel ? "cancelled" : "applied", id, session, Number(cancel), today);
  const writes = [claim];
  if (!cancel)
    writes.push(
      db
        .prepare(
          `UPDATE tasks SET bucket='today',scheduled_date=move.value->>'$.date',deadline=NULL,
       reminded_at=CASE WHEN reminder_time<>'' AND reminder_date<>move.value->>'$.date' THEN '' ELSE reminded_at END,
       reminder_date=CASE WHEN reminder_time<>'' THEN move.value->>'$.date' ELSE '' END,
       updated_at=?1,version=version+1
     FROM json_each((SELECT proposal_json FROM ai_chat_messages WHERE id=?2),'$.moves') AS move
     WHERE changes()=1 AND tasks.id=move.value->>'$.id' AND tasks.version=move.value->>'$.version'`,
        )
        .bind(now.toISOString(), id),
    );
  const [saved] = await db.batch<{ proposal_json: string }>(writes);
  if (!saved.results.length)
    throw new HttpError(
      409,
      "草案已失效或计划有变化，请让助手重新整理。",
      "conflict",
    );
  return JSON.parse(saved.results[0].proposal_json) as PlanProposal;
}
