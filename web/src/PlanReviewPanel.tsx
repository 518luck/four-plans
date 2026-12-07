import { Button } from "@/components/ui/button";
import { useState } from "react";
import type { Board, Task } from "./api";
import { FilterToggleGroup } from "./interactions";
import ReschedulePanel, { type RescheduleActions } from "./ReschedulePanel";
import TrashPlanList from "./TrashPlanList";
import "./reschedule.css";

interface PlanReviewPanelProps extends RescheduleActions {
  board: Board | null;
  offline: boolean;
  onRetry: () => void;
  onRestore: (task: Task) => void;
  onPurge: (task: Task) => void;
}

export default function PlanReviewPanel({
  board,
  offline,
  onRetry,
  onRestore,
  onPurge,
  ...rescheduleActions
}: PlanReviewPanelProps) {
  const [section, setSection] = useState<"reschedule" | "trash">("reschedule");

  return (
    <div className="plan-page reschedule-panel">
      <header className="reschedule-heading">
        <div className="reschedule-heading-main">
          <h1>找回计划</h1>
          <p className="reschedule-subtitle">
            {section === "reschedule"
              ? "把未按时完成或已取消的计划放入今天，也可以另选日期。"
              : "已删除的计划会一直保留。恢复时保留原日期和状态，永久删除后无法找回。"}
          </p>
        </div>
        <FilterToggleGroup
          ariaLabel="找回计划"
          value={section}
          onChange={setSection}
          items={[
            {
              value: "reschedule",
              label: "待重新安排",
              count: board
                ? board.carryovers.length + board.cancelled.length
                : undefined,
            },
            { value: "trash", label: "回收站", count: board?.trash.length },
          ]}
        />
      </header>
      {!board ? (
        <div className="plan-empty-state" role="status">
          <p>{offline ? "暂时无法读取计划。" : "正在读取计划…"}</p>
          {offline && (
            <Button variant="outline" onClick={onRetry}>
              重新连接
            </Button>
          )}
        </div>
      ) : section === "trash" ? (
        <TrashPlanList
          tasks={board.trash}
          busy={rescheduleActions.busy}
          onRestore={onRestore}
          onPurge={onPurge}
        />
      ) : (
        <ReschedulePanel
          carryovers={board.carryovers}
          cancelled={board.cancelled}
          {...rescheduleActions}
        />
      )}
    </div>
  );
}
