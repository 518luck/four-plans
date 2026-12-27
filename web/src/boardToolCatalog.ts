import {
  Archive,
  ArrowLeftRight,
  Bell,
  CalendarDays,
  CheckCheck,
  Clock,
  LayoutGrid,
  ListChecks,
  Pencil,
  RefreshCw,
  Star,
  Tag,
  Tags,
  Trash2,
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
      "读取今天、三天、周、月四格，含今日重点、完成率和每日任务过期时间。可按格、完成状态、标题、备注或标签查找。指定计划编号可读取备注，tagsOnly 可按名称查计划标签，quoteOnly 只读取今天已保存的语录。",
    step: "boardRead",
    note: "看板上的周计划可能来自月计划。按当前显示位置筛选，每页最多 6 项。模型可以用 nextPage 继续查，按 id 查看完整备注。",
  },
  update_plan: {
    Icon: Pencil,
    example: "把「周报」改名为「本周总结」，备注写上周五提交。",
    args: { id: exampleId, title: "本周总结", notes: "周五提交" },
    scope: "只改标题和备注。省略的字段保持原值，空备注表示清空。",
    step: "boardEdit",
    note: "程序只把 title 和 notes 交给看板的校验函数。卡片展示改名和新备注，确认后重新读取计划并核对版本。",
  },
  set_plan_completion: {
    Icon: CheckCheck,
    example: "帮我勾掉今天的「整理书桌」。",
    args: { id: exampleId, done: true },
    scope: "完成或撤销完成一项计划。持久计划只影响所选这次打卡。",
    step: "boardEdit",
    note: "done 为 true 时记录确认时刻，false 会清除完成时间。刷新后，今日进度和今日重点会根据新的完成状态重新计算。",
  },
  set_plan_importance: {
    Icon: Star,
    example: "把今天的「写周报」调到 5 星。",
    args: { id: exampleId, importance: 5 },
    scope: "调整指定计划的星级，取值为 1 到 5。",
    step: "boardEdit",
    note: "importance 会影响排序。未完成计划在前，同一完成状态内星级高的排在前面。今日重点取今天格里第一项未完成计划。",
  },
  move_plan: {
    Icon: ArrowLeftRight,
    example: "把「整理资料」从今天移到周计划。",
    args: { id: exampleId, bucket: "week" },
    scope:
      "指定目标计划格和可选的开始日期。默认从今天开始，换格时清除旧的自定义截止日，日期改变时已有提醒跟随移动。",
    step: "boardEdit",
    note: "移动和拖拽都将 deadline 清空。week 表示从开始日期起计 7 天，开始日算第 1 天。明天的单日计划会预先出现在三天格。",
  },
  set_plan_deadline: {
    Icon: CalendarDays,
    example: "把「读完这本书」的剩余时间改成 5 天。",
    args: { id: exampleId, remainingDays: 5 },
    scope: "调整未完成的多日计划。剩余天数包含今天，也能直接给出截止日期。",
    step: "boardEdit",
    note: "remainingDays 为 5 时，截止日是今天加 4 天。也可以用 deadline 填写日期。两者只填一项，截止日不能早于今天或计划开始日。",
  },
  set_plan_reminder: {
    Icon: Bell,
    example: "把今天的「开会」改为下午 3 点，提前 10 分钟提醒我。",
    args: { id: exampleId, reminderTime: "15:00", reminderAdvance: 10 },
    scope:
      "设置提醒日期、时间和提前 0 到 120 分钟，时间留空可取消提醒。飞书推送还需启用飞书提醒并完成配置。",
    step: "boardEdit",
    note: "按北京时间计算，示例的实际提醒时刻是 14:50。程序检查提醒是否已经过期，提醒设置有变化时会清除原发送标记。",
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
  set_plan_tags: {
    Icon: Tags,
    example: "给「写周报」加上「工作」标签，保留其他标签。",
    args: { id: exampleId, mode: "add", tagIds: ["3af04c96d9851c7df4c24aba"] },
    scope: "用计划标签的编号添加、移除或替换关联。不会更改标签本身。",
    step: "boardEdit",
    note: "add 追加标签，remove 移除指定标签，replace 替换全部。空数组配合 replace 可清空标签。保存前会核对标签分类。",
  },
  shelve_plan: {
    Icon: Archive,
    example: "把「换书架」先放进搁置箱。",
    args: { id: exampleId },
    scope: "只可搁置未完成的普通计划。保留标签和提醒设置，搁置期间暂停提醒。",
    step: "boardRemove",
    note: "确认后写入搁置时间，计划从四格移入搁置箱。已完成项和持久计划的单次打卡无法搁置。",
  },
  trash_plan: {
    Icon: Trash2,
    example: "把「整理旧票据」移入回收站。",
    args: { id: exampleId },
    scope:
      "只移除当前看板中选定的记录，可从回收站恢复。持久计划仅移除这次打卡。",
    step: "boardRemove",
    note: "确认时只记录移入时间并增加版本号。工具没有永久删除权限。",
  },
  set_recurring_cutoff: {
    Icon: Clock,
    example: "把每日任务的过期时间调整到凌晨 4 点半。",
    args: { cutoffTime: "04:30" },
    scope: "修改所有持久计划打卡共用的每日过期时间，普通计划的截止日不变。",
    step: "boardCutoff",
    note: "程序按北京时间划分打卡日。例如改为 04:30 后，凌晨 4 点仍属于前一天。确认时会检查原设置，调整受影响的持久计划状态。",
  },
  show_plan_board: {
    Icon: LayoutGrid,
    example: "放大周计划，收起里面已完成的任务。",
    args: { focus: "week", completed: { bucket: "week", expanded: false } },
    scope:
      "在当前页面打开计划总览，放大一格或还原四宫格，切换各格已完成项的显示。",
    step: "boardView",
    note: "focus 选择计划格，all 还原四宫格。expanded 控制已完成项是否展开。这些指令随回复返回，由当前浏览器执行，不改变任务记录。",
  },
  refresh_daily_quote: {
    Icon: RefreshCw,
    example: "换一句今天的语录。",
    args: {},
    scope: "刷新今天计划总览顶部的语录。",
    step: "boardQuote",
    note: "收到回复后，页面通过现有刷新按钮使用的接口提交旧语录。服务端尝试取回不同的语录，未获取到新语录时保留原内容。",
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
