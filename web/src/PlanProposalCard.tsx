import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { PlanProposal } from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mts";

const labels = {
  pending: "待确认",
  applied: "已改期",
  cancelled: "已取消",
  superseded: "已失效",
};

export default function PlanProposalCard({
  proposal,
  disabled,
  onDecide,
  onRevise,
}: {
  proposal: PlanProposal;
  disabled: boolean;
  onDecide: (decision: "apply" | "cancel") => void;
  onRevise: () => void;
}) {
  const board = proposal.kind === "board";
  const state =
    board && proposal.state === "pending" && proposal.date !== beijingDate()
      ? "superseded"
      : proposal.state;
  const title = board ? "计划总览" : "计划改期";
  const status = board && state === "applied" ? "已执行" : labels[state];
  return (
    <Card size="sm" className="my-2 w-full max-w-md">
      <CardHeader>
        <CardTitle>
          {title} · {status}
        </CardTitle>
        {state === "pending" && (
          <CardDescription>
            {board
              ? "确认后一起执行。发送新消息或过了今天，这份草案将失效。"
              : "改为指定日期的单日计划，提醒随之移动。发送新消息后，这份草案将失效。"}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="grid gap-3">
        {board ? (
          <>
            {proposal.changes.map((change) => (
              <div key={change.id} className="grid gap-1 wrap-anywhere">
                <strong>{change.title}</strong>
                <span className="text-xs text-muted-foreground">
                  {change.location}
                </span>
                {change.preview.map((line) => (
                  <span key={line} className="whitespace-pre-wrap">
                    {line}
                  </span>
                ))}
              </div>
            ))}
            {proposal.cutoff && (
              <div>
                每日任务过期时间（北京时间） {proposal.cutoff.from} →{" "}
                {proposal.cutoff.to}
              </div>
            )}
          </>
        ) : (
          proposal.moves.map((move) => (
            <div key={move.id} className="grid gap-1 wrap-anywhere">
              <strong>{move.title}</strong>
              <span>
                {move.from}
                {move.from !== move.deadline && " 至 " + move.deadline} →{" "}
                {move.date}
              </span>
              {move.reminderTime && (
                <span className="text-muted-foreground">
                  提醒 {move.reminderDate} → {move.date} {move.reminderTime}
                </span>
              )}
            </div>
          ))
        )}
      </CardContent>
      {state === "pending" && (
        <CardFooter className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            onClick={() => onDecide("apply")}
          >
            {board ? "确认执行" : `确认改期（${proposal.moves.length}）`}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={onRevise}
          >
            补充要求
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => onDecide("cancel")}
          >
            取消
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
