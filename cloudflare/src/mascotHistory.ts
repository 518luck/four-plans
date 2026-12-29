import { historyParameters } from "../../shared/chatToolParameters";
import type { AgentTool } from "./agent/messages";
import { taskDeadline } from "../../shared/planDates.mjs";
import { trimmedDiaryContent } from "./diaryNotes";
import { bad, parseDate, taskFromRow, type Row } from "./domain";

type Search = {
  source: "plans" | "memory" | "diary";
  start?: string;
  end?: string;
  keyword?: string;
  alternatives?: string[];
  page?: number;
  offset?: number;
};

export function historyTool(
  db: Pick<D1Database, "prepare">,
  today: string,
  plans: boolean,
  personal: boolean,
  budget: number,
): AgentTool {
  const sources = [
    "memory",
    ...(plans ? ["plans"] : []),
    ...(personal ? ["diary"] : []),
  ];
  const size = Math.min(4, Math.max(1, Math.floor(budget / 2400)));
  return {
    name: "read_history",
    label: "查找历史记录",
    description: [
      "按日期和关键词查已保存的多云日记（memory，长期记忆）",
      plans && "计划（plans，按计划开始日，含已过期和已完成）",
      personal && "个人日记（diary，仅在用户需要回顾时查）",
    ]
      .filter(Boolean)
      .join("、"),
    parameters: historyParameters(sources),
    execute: async (_, input) => {
      const {
        source,
        start = "0001-01-01",
        end = source === "plans" ? "9999-12-31" : today,
        keyword = "",
        alternatives = [],
        page = 1,
        offset,
      } = input as Search;
      if (!sources.includes(source)) return bad("该记录未授权");
      parseDate(start);
      parseDate(end);
      if (start > end || (source !== "plans" && end > today))
        return bad("请检查时间范围，日记只查到今天");
      const query =
        source === "plans"
          ? "SELECT *, scheduled_date AS day, title || char(10) || notes AS body FROM tasks WHERE user_id=1 AND deleted_at IS NULL"
          : source === "memory"
            ? `SELECT note_key AS id, note_key AS day, content AS body FROM mascot_notes WHERE ${trimmedDiaryContent} <> ''`
            : `SELECT id, date AS day, content AS body FROM personal_diary_entries WHERE ${trimmedDiaryContent} <> ''`;
      const terms = [
        ...new Set(
          [keyword, ...alternatives].map((t) => t.trim()).filter(Boolean),
        ),
      ];
      const match = terms.length
        ? " AND (" +
          terms.map(() => "instr(lower(body),lower(?))>0").join(" OR ") +
          ")"
        : "";
      const { results } = await db
        .prepare(
          `SELECT * FROM (${query}) WHERE day BETWEEN ? AND ?${match}
         ORDER BY day DESC, id DESC LIMIT ? OFFSET ?`,
        )
        .bind(start, end, ...terms, size + 1, (page - 1) * size)
        .all<Row>();
      const records = results.slice(0, size).map((row) => {
        const body = String(row.body);
        const task = source === "plans" ? taskFromRow(row) : undefined;
        const chars = Array.from(body);
        const lower = body.toLowerCase();
        const hits = terms
          .map((t) => lower.indexOf(t.toLowerCase()))
          .filter((i) => i >= 0);
        const hit = hits.length ? Math.min(...hits) : 0;
        const at =
          offset ?? Math.max(0, Array.from(body.slice(0, hit)).length - 80);
        const excerpt = chars.slice(at, at + 360).join("");
        return {
          date: row.day,
          ...(task && {
            id: task.id,
            title: task.title,
            done: task.done,
            ...(task.shelvedAt && { shelved: true }),
            recurring: !!task.recurringId,
            deadline: taskDeadline(task),
          }),
          excerpt,
          offset: at,
          nextOffset: chars.length > at + 360 ? at + 360 : undefined,
        };
      });
      const text = JSON.stringify({
        source,
        records,
        nextPage: results.length > size ? page + 1 : undefined,
      });
      return { content: [{ type: "text", text }], details: undefined };
    },
  };
}
