import {
  addDays,
  beijingDate,
  inclusiveDays,
} from "../../shared/planDates.mts";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import Modal from "./Modal";
import RecurringScheduleFields, {
  useRecurringSchedule,
} from "./RecurringScheduleFields";
import type { RecurringPlan } from "./api";

export default function RecurringRestoreDialog({
  plan,
  busy,
  onClose,
  onRestore,
}: {
  plan: RecurringPlan;
  busy: boolean;
  onClose: () => void;
  onRestore: (schedule: Pick<RecurringPlan, "start" | "end">) => Promise<void>;
}) {
  const currentDate = beijingDate();
  const schedule = useRecurringSchedule(
    currentDate,
    addDays(currentDate, inclusiveDays(plan.start, plan.end) - 1),
  );
  const { start, end, error } = schedule;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && !error) void onRestore({ start, end });
  }

  return (
    <Modal
      title="恢复持久计划"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-6">
        <p className="wrap-anywhere text-sm font-medium">{plan.title}</p>
        <RecurringScheduleFields
          schedule={schedule}
          minStart={currentDate}
          busy={busy}
          className="gap-3"
        />
        <div className="flex items-center justify-end gap-3">
          {!error && (
            <span className="mr-auto text-sm text-muted-foreground">
              截至 {end}（含当天）
            </span>
          )}
          <Button type="submit" disabled={busy || Boolean(error)}>
            {busy ? "正在恢复…" : "恢复"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
