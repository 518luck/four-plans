import { Button } from "@/components/ui/button";
import { RotateCcw, Trash2 } from "./icons";
import type { Task } from "./api";
import PlanBucketTag from "./PlanBucketTag";

interface TrashPlanListProps {
  tasks: Task[];
  busy: boolean;
  onRestore: (task: Task) => void;
  onPurge: (task: Task) => void;
}

export default function TrashPlanList({
  tasks,
  busy,
  onRestore,
  onPurge,
}: TrashPlanListProps) {
  if (!tasks.length) {
    return (
      <div className="plan-empty-state">
        <Trash2 size={40} className="empty-icon trash-icon" />
        <h3>回收站是空的</h3>
        <p>移入回收站的计划会出现在这里。</p>
      </div>
    );
  }

  return (
    <div className="reschedule-list">
      {tasks.map((task) => (
        <article key={task.id} className="reschedule-card">
          <div className="card-main">
            <div className="card-tags">
              <PlanBucketTag bucket={task.bucket} />
              <span className="date-info">原定于 {task.date}</span>
              <span className="date-info">
                {task.done ? "已完成" : "未完成"}
              </span>
            </div>
            <h3 className="card-title">{task.title}</h3>
            {task.notes && <p className="card-notes">{task.notes}</p>}
            {task.deletedAt && (
              <time className="date-info" dateTime={task.deletedAt}>
                删除于{" "}
                {new Date(task.deletedAt).toLocaleString("zh-CN", {
                  timeZone: "Asia/Shanghai",
                  hour12: false,
                })}
              </time>
            )}
          </div>
          <div className="card-actions">
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={busy}
              onClick={() => onRestore(task)}
            >
              <RotateCcw size={14} />
              恢复
            </Button>
            <Button
              variant="destructive"
              size="sm"
              type="button"
              disabled={busy}
              onClick={() => onPurge(task)}
            >
              永久删除
            </Button>
          </div>
        </article>
      ))}
    </div>
  );
}
