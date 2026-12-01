import { useState } from "react";
import {
  CalendarX,
  Clock,
  Trash2,
  CalendarPlus,
  Calendar,
  CheckCircle2,
  Bell,
  ArrowRight,
} from "lucide-react";
import { today, type Task, type Bucket } from "./api";
import PlanBucketTag from "./PlanBucketTag";

export interface RescheduleActions {
  busy: boolean;
  updatingTaskIds: Set<string>;
  onUpdate: (
    task: Task,
    change: Partial<Task>,
    message: string,
  ) => Promise<boolean>;
  onOpenEditor: (params: {
    bucket: Bucket;
    task: Task;
    reschedule?: boolean;
  }) => void;
  onDelete: (task: Task) => void;
  onBackToBoard: () => void;
  onScheduledToday: (date: string) => void;
}

export default function ReschedulePanel({
  carryovers,
  cancelled,
  busy,
  updatingTaskIds,
  onUpdate,
  onOpenEditor,
  onDelete,
  onBackToBoard,
  onScheduledToday,
}: RescheduleActions & { carryovers: Task[]; cancelled: Task[] }) {
  const [filter, setFilter] = useState("all");
  const totalCount = carryovers.length + cancelled.length;
  const displayList =
    filter === "overdue"
      ? carryovers
      : filter === "cancelled"
        ? cancelled
        : [...carryovers, ...cancelled];

  const handleContinueToday = async (task: Task) => {
    const date = today();
    const saved = await onUpdate(
      task,
      { bucket: "today", date, cancelledAt: "" },
      task.cancelledAt ? "已重新激活并安排到今天" : "已重新选入今天继续执行",
    );
    if (saved) onScheduledToday(date);
  };

  const handleCancelTask = async (task: Task) => {
    await onUpdate(
      task,
      { cancelledAt: new Date().toISOString() },
      "计划已取消，可在「已取消计划」中查看或重新激活",
    );
  };

  return (
    <section className="reschedule-content" aria-label="待重新安排">
      {totalCount > 0 && (
        <select
          className="reschedule-filter"
          aria-label="待重新安排计划筛选"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="all">全部（{totalCount}）</option>
          <option value="overdue">未按时完成（{carryovers.length}）</option>
          <option value="cancelled">已取消计划（{cancelled.length}）</option>
        </select>
      )}
      {displayList.length === 0 ? (
        <div className="reschedule-empty">
          <CheckCircle2 size={40} className="empty-icon" />
          <h3>
            {totalCount === 0
              ? "没有待重新安排的计划"
              : filter === "overdue"
                ? "没有未按时完成的计划"
                : "没有已取消的计划"}
          </h3>
          <button
            type="button"
            className="button secondary back-board-btn"
            onClick={onBackToBoard}
          >
            返回计划总览
            <ArrowRight size={14} />
          </button>
        </div>
      ) : (
        <div className="reschedule-list">
          {displayList.map((task) => {
            const isCancelled = !!task.cancelledAt;
            const isUpdating = updatingTaskIds.has(task.id);

            return (
              <article
                key={task.id}
                className={`reschedule-card ${isCancelled ? "is-cancelled" : "is-overdue"}`}
              >
                <div className="card-main">
                  <div className="card-tags">
                    <PlanBucketTag bucket={task.bucket} />
                    {isCancelled ? (
                      <span className="status-tag tag-cancelled">
                        <CalendarX size={12} />
                        已取消
                      </span>
                    ) : (
                      <span className="status-tag tag-overdue">
                        <Clock size={12} />
                        未按时完成
                      </span>
                    )}
                    <span className="date-info">原定于 {task.date}</span>
                    {task.reminderTime && (
                      <span className="reminder-info" title="曾配置提醒">
                        <Bell size={11} />
                        {task.reminderTime}
                      </span>
                    )}
                  </div>

                  <h3 className="card-title">{task.title}</h3>

                  {task.notes && <p className="card-notes">{task.notes}</p>}
                </div>

                <div className="card-actions">
                  <button
                    type="button"
                    className="button small primary"
                    disabled={busy || isUpdating}
                    onClick={() => void handleContinueToday(task)}
                    title="选入今天行动清单继续执行"
                  >
                    <CalendarPlus size={14} />
                    {isCancelled ? "重新放入今天" : "放入今天继续"}
                  </button>

                  <button
                    type="button"
                    className="button small secondary"
                    disabled={busy || isUpdating}
                    onClick={() =>
                      onOpenEditor({
                        bucket: task.bucket,
                        task,
                        reschedule: true,
                      })
                    }
                    title="修改日期与所属计划格"
                  >
                    <Calendar size={14} />
                    改期
                  </button>

                  {!isCancelled && (
                    <button
                      type="button"
                      className="button small secondary cancel-action-btn"
                      disabled={busy || isUpdating}
                      onClick={() => void handleCancelTask(task)}
                      title="取消此计划，移入已取消分类"
                    >
                      <CalendarX size={14} />
                      取消计划
                    </button>
                  )}

                  <button
                    type="button"
                    className="icon-button danger-hover"
                    disabled={busy || isUpdating}
                    onClick={() => onDelete(task)}
                    title="移入回收站"
                    aria-label={`移除计划：${task.title}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
