import { useState } from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { Board, Bucket, ReviewPlan, RecurringPlan, Task } from "./api";
import PageLoading from "./PageLoading";
import PlanReviewList, { type PlanReviewListProps } from "./PlanReviewList";
import type { RecurringPlanActions } from "./RecurringPanel";
import RecurringPlanEditor from "./RecurringPlanEditor";
import RecurringRestoreDialog from "./RecurringRestoreDialog";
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
  onMove: (items: ReviewPlan[], toShelf: boolean) => Promise<boolean>;
  onPurgeSelected: (items: ReviewPlan[]) => Promise<boolean>;
  recurringActions: RecurringPlanActions;
}

type ReviewListProps = Omit<
  PlanReviewListProps,
  "board" | "inTrash" | "toolbarLeading" | "toolbarTrailing"
>;

function ReviewIntro() {
  return (
    <div className="shrink-0">
      <h1 className="sr-only">搁置箱</h1>
      <p className="text-sm text-muted-foreground">
        暂时不跟进的计划，随时可以恢复。
      </p>
    </div>
  );
}

function TrashButton({ count }: { count: number }) {
  return (
    <DialogTrigger
      render={
        <Button
          variant="ghost"
          size="icon"
          className="trash-trigger h-16 w-auto min-w-16"
          title="打开回收站"
          aria-label={`打开回收站，共 ${count} 项`}
        />
      }
    >
      <svg
        className="size-12 text-muted-foreground sm:size-14"
        viewBox="0 -6 56 60"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {count > 0 && (
          <g className="text-primary" strokeWidth="2">
            <path
              d="m16 24 -4 -17 10 -3 7 15m-3 2 5 -14 10 4 -3 13"
              fill="var(--background)"
            />
            <path d="m16 10 5 -2m11 4 3 2" />
          </g>
        )}
        <path
          d="M11 18h34l-3.4 28a5 5 0 0 1-5 4.4H19.4a5 5 0 0 1-5-4.4Z"
          fill="var(--background)"
        />
        <path
          d="M11 18h34l-3.4 28a5 5 0 0 1-5 4.4H19.4a5 5 0 0 1-5-4.4Z"
          fill="currentColor"
          fillOpacity=".10"
        />
        <path d="m20 26 1.5 16M28 26v16m8-16-1.5 16" />
        <g className="trash-lid" data-full={count > 0}>
          <path d="M21 12V9a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3" />
          <rect
            x="7"
            y="12"
            width="42"
            height="6"
            rx="3"
            fill="var(--background)"
          />
        </g>
      </svg>
      {count > 0 && (
        <Badge className="mt-1 mr-1 -ml-1 min-w-5 self-start px-1 tabular-nums">
          {count}
        </Badge>
      )}
    </DialogTrigger>
  );
}

function TrashDialog({
  board,
  listProps,
}: {
  board: Board;
  listProps: ReviewListProps;
}) {
  return (
    <Dialog>
      <TrashButton
        count={board.trash.length + board.endedRecurringPlans.length}
      />
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(44rem,92dvh)] flex-col gap-4 p-4 sm:max-w-4xl sm:p-6"
        initialFocus={(type) => type === "keyboard"}
      >
        <DialogHeader className="flex-row items-center justify-between">
          <DialogTitle className="text-xl">回收站</DialogTitle>
          <DialogClose
            render={
              <Button variant="ghost" size="icon-sm" aria-label="关闭回收站" />
            }
          >
            <X />
          </DialogClose>
        </DialogHeader>
        <PlanReviewList {...listProps} board={board} inTrash />
      </DialogContent>
    </Dialog>
  );
}

export default function PlanReviewPanel({
  board,
  offline,
  onRetry,
  onRestoreRecurring,
  recurringActions,
  ...actions
}: PlanReviewPanelProps) {
  const [editing, setEditing] = useState<RecurringPlan | null>(null);
  const [restoring, setRestoring] = useState<RecurringPlan | null>(null);
  const { busy, onSave } = recurringActions;
  const listProps = {
    ...actions,
    busy,
    onEditRecurring: setEditing,
    onRestoreRecurring: setRestoring,
  };

  return (
    <div className="plan-page trash-page">
      {board ? (
        <PlanReviewList
          {...listProps}
          board={board}
          inTrash={false}
          toolbarLeading={<ReviewIntro />}
          toolbarTrailing={<TrashDialog board={board} listProps={listProps} />}
        />
      ) : (
        <>
          <header className="flex items-center">
            <ReviewIntro />
          </header>
          {offline ? (
            <div className="plan-empty-state" role="status">
              <p>暂时无法读取计划。</p>
              <Button variant="outline" onClick={onRetry}>
                重新连接
              </Button>
            </div>
          ) : (
            <PageLoading>正在读取计划…</PageLoading>
          )}
        </>
      )}
      {editing && (
        <RecurringPlanEditor
          key={editing.id}
          plan={editing}
          fromReview
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={(input) => onSave(editing, input)}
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
