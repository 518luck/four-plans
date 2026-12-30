import {
  Archive,
  CheckCheck,
  Clock,
  ListChecks,
  Pencil,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { boardTools, type BoardToolName } from "../../shared/boardTools";
import type { chatExtensionSource } from "../scripts/chatExtensionSource";

const exampleId = "8f2d107d69a9430d9c210a21";
const entries = {
  read_plan_board: {
    Icon: ListChecks,
    example: "周计划里还有哪些没做？",
    args: { bucket: "week", done: false },
    scope:
      "读取今天、三天、周、月四格，含今日重点、完成率和每日任务过期时间。可按格、完成状态、标题、备注或标签查找。指定计划编号可读取完整备注、标签和提醒，tagsOnly 可按名称查计划标签，quoteOnly 只读取今天已保存的语录。",
    step: "boardRead",
    note: "看板上的周计划可能来自月计划。按当前显示位置筛选，每页最多 6 项。模型可以用 nextPage 继续查，按 id 查看完整备注、标签和提醒。",
  },
  update_plan: {
    Icon: Pencil,
    example:
      "把「周报」改名为「本周总结」，备注写周五提交，移到周计划并调到 5 星，下午 3 点提前 10 分钟提醒，再加「工作」标签。",
    args: {
      id: exampleId,
      title: "本周总结",
      notes: "周五提交",
      bucket: "week",
      importance: 5,
      reminderTime: "15:00",
      reminderAdvance: 10,
      tagIds: ["3af04c96d9851c7df4c24aba"],
      mode: "add",
    },
    scope:
      "一次可修改标题、备注、星级、所在格、日期、截止日、提醒或标签，省略的字段保持原值，空备注表示清空。",
    step: "boardEdit",
    note: "程序先校验每个字段再生成确认卡片。星级取 1–5；换格或改日期时清除旧的自定义截止日，已有提醒跟随移动。deadline 与 remainingDays 二选一，提供 reminderTime 才能修改提醒，提前量为 0–120 分钟；设置标签需同时提供 tagIds 和 mode。最多合并 6 项，确认后重新读取计划并核对版本。",
  },
  set_plan_completion: {
    Icon: CheckCheck,
    example: "帮我勾掉今天的「整理书桌」。",
    args: { id: exampleId, done: true },
    scope: "完成或撤销完成一项计划。持久计划只影响所选这次打卡。",
    step: "boardEdit",
    note: "done 为 true 时记录确认时刻，false 会清除完成时间。刷新后，今日进度和今日重点会根据新的完成状态重新计算。",
  },
  set_plan_state: {
    Icon: Archive,
    example: "把「换书架」先放进搁置箱。",
    args: { id: exampleId, state: "shelved" },
    scope:
      "把未完成计划移入搁置箱，或把看板计划移入回收站。只可搁置未完成的普通计划，移入回收站可从回收站恢复。",
    step: "boardRemove",
    note: "shelved 写入搁置时间，计划从四格移入搁置箱，保留标签和提醒，搁置期间暂停提醒；trashed 只记录移入时间并增加版本号，工具没有永久删除权限。移出看板不能与该项的其他操作同时执行。",
  },
  create_plan_tag: {
    Icon: Tag,
    example: "新建一个绿色的「工作」计划标签。",
    args: { name: "工作", color: "#30946b" },
    scope:
      "创建计划类标签，可设置颜色和说明。每条回复最多新建一个，已有同名标签时返回原编号。",
    step: "boardTag",
    note: "程序强制使用计划分类。新编号可以在本轮创建或修改计划时使用。新标签随回复保存，即便后续取消关联草案，标签也会保留。",
  },
  set_recurring_cutoff: {
    Icon: Clock,
    example: "把每日任务的过期时间调整到凌晨 4 点半。",
    args: { cutoffTime: "04:30" },
    scope: "修改所有持久计划打卡共用的每日过期时间，普通计划的截止日不变。",
    step: "boardCutoff",
    note: "程序按北京时间划分打卡日。例如改为 04:30 后，凌晨 4 点仍属于前一天。确认时会检查原设置，调整受影响的持久计划状态。",
  },
} satisfies Record<
  BoardToolName,
  {
    Icon: LucideIcon;
    example: string;
    args: Record<string, unknown>;
    scope: string;
    step: keyof typeof chatExtensionSource;
    note: string;
  }
>;

export const boardCatalog = (Object.keys(entries) as BoardToolName[]).map(
  (name) => {
    const { Icon, example, args, scope, step, note } = entries[name];
    const access = boardTools[name].access;
    const confirmation = access === "task" || access === "cutoff";
    const condition =
      "默认关闭。开启后仅用于允许结合记录的普通聊天和多云对话。" +
      (access === "read"
        ? "还需开启「查看近期计划」。"
        : access === "task"
          ? "需同时开启「查看近期计划」和「查看计划总览」。助手先查找计划，最多合并 6 项，确认后一起保存。"
          : confirmation
            ? "查看新旧时间并确认后才保存。"
            : "回复成功后执行，无需再确认。");
    return {
      name,
      details: { Icon, page: "计划总览" as const, scope, condition, example },
      guide: {
        entry: {
          step: "boardEntry" as const,
          guide: "查看 boardTurn 的来源和 prepareBoardTools 的开关筛选。",
          text: condition + "定时任务不会获得此工具。",
        },
        args,
        note:
          access === "task"
            ? "id 来自本轮查看计划总览的结果。这里使用示例编号。"
            : "这里只演示调用参数，查看示例不会触发工具。",
        result: {
          step,
          title: confirmation ? "确认后怎样保存？" : "调用后会发生什么？",
          guide: confirmation
            ? "对照生成草案、确认时的校验和最终写入语句。"
            : "从工具的执行分支继续追踪实际处理逻辑。",
          text: note,
          example: confirmation
            ? "如果确认前记录已变动，整份草案都不会执行。"
            : undefined,
        },
      },
    };
  },
);
