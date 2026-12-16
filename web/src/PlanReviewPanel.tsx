import PageLoading from "./PageLoading";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import type {
  Board,
  Bucket,
  PlanPurgeTarget,
  RecurringPlan,
  Task,
} from "./api";
import ConfirmDialog from "./ConfirmDialog";
import type { RecurringPlanActions } from "./RecurringPanel";
import RecurringPlanEditor from "./RecurringPlanEditor";
import RecurringRestoreDialog from "./RecurringRestoreDialog";
import TrashPlanList from "./TrashPlanList";
import "./trash.css";

interface PlanReviewPanelProps {
  board: Board | null;
  offline: boolean;
  onRetry: () => void;
  onEdit: (task: Task) => void;
  onRestore: (task: Task, bucket?: Bucket) => void;
  onRestoreRecurring: (
    plan: RecurringPlan,
    schedule: Pick<RecurringPlan, "start" | "end">,
  ) => Promise<boolean>;
  onPurge: (task: Task) => void;
  onPurgeSelected: (items: PlanPurgeTarget[]) => Promise<boolean>;
  recurringActions: RecurringPlanActions;
}

export default function PlanReviewPanel({
  board,
  offline,
  onRetry,
  onEdit,
  onRestore,
  onRestoreRecurring,
  onPurge,
  onPurgeSelected,
  recurringActions,
}: PlanReviewPanelProps) {
  const [editing, setEditing] = useState<RecurringPlan | null>(null);
  const [restoring, setRestoring] = useState<RecurringPlan | null>(null);
  const [purging, setPurging] = useState<RecurringPlan | null>(null);
  const { busy, onSave } = recurringActions;

  return (
    <div className="plan-page trash-page gap-4">
      <h1>回收站</h1>
      {!board && !offline ? (
        <PageLoading>正在读取计划…</PageLoading>
      ) : !board ? (
        <div className="plan-empty-state" role="status">
          <p>暂时无法读取计划。</p>
          <Button variant="outline" onClick={onRetry}>
            重新连接
          </Button>
        </div>
      ) : (
        <TrashPlanList
          board={board}
          busy={busy}
          onEdit={onEdit}
          onRestore={onRestore}
          onPurge={onPurge}
          onPurgeSelected={onPurgeSelected}
          onEditRecurring={setEditing}
          onRestoreRecurring={setRestoring}
          onPurgeRecurring={setPurging}
        />
      )}
      {editing && (
        <RecurringPlanEditor
          key={editing.id}
          plan={editing}
          fromTrash
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={(input) => onSave(editing, input)}
        />
      )}
      {purging && (
        <ConfirmDialog
          title="永久删除这项持久计划？"
          description={`「${purging.title}」及其生成的每日任务和打卡记录将被永久删除。`}
          action="永久删除"
          busy={busy}
          onCancel={() => setPurging(null)}
          onConfirm={async () => {
            if (await onPurgeSelected([{ source: "recurring", plan: purging }]))
              setPurging(null);
          }}
        />
      )}
      {restoring && (
        <RecurringRestoreDialog
          key={restoring.id}
          plan={restoring}
          busy={busy}
          onClose={() => setRestoring(null)}
          onRestore={async (schedule) => {
            if (await onRestoreRecurring(restoring, schedule))
              setRestoring(null);
          }}
        />
      )}
    </div>
  );
}
