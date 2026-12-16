import { addDays, beijingDate } from "../../shared/planDates.mts";
import { lazy, Suspense, useImperativeHandle, useState, type Ref } from "react";
import { LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { type RecurringPlan } from "./api";
import { TASK_NOTES_LIMIT, TASK_TITLE_LIMIT } from "../../shared/contracts";
import ConfirmDialog from "./ConfirmDialog";
import RecurringScheduleFields, {
  useRecurringSchedule,
} from "./RecurringScheduleFields";
import { joinTaskMarkdown, splitTaskMarkdown } from "./taskMarkdown";
import "./mascot-diary.css";

const DiaryMarkdownEditor = lazy(() => import("./DiaryMarkdownEditor"));

export default function RecurringPlanEditor({
  ref,
  plan,
  embeddedDialog,
  toolbarContainer,
  fromReview = false,
  busy,
  onClose,
  onSave,
}: {
  ref?: Ref<() => void>;
  plan: RecurringPlan | null;
  embeddedDialog?: HTMLElement | null;
  toolbarContainer?: HTMLElement | null;
  fromReview?: boolean;
  busy: boolean;
  onClose: () => void;
  onSave: (input: Record<string, unknown>) => Promise<boolean>;
}) {
  const embedded = embeddedDialog !== undefined;
  const currentDate = beijingDate();
  const isStopped = plan?.status === "stopped";
  const [initialMarkdown] = useState(() =>
    joinTaskMarkdown(plan?.title ?? "", plan?.notes ?? ""),
  );
  const [markdown, setMarkdown] = useState(initialMarkdown);
  const [initialStart] = useState(() => plan?.start ?? currentDate);
  const [initialEnd] = useState(() => plan?.end ?? addDays(initialStart, 29));
  const schedule = useRecurringSchedule(initialStart, initialEnd);
  const { start, end: selectedEnd } = schedule;
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const { title, notes } =
    plan && markdown === initialMarkdown ? plan : splitTaskMarkdown(markdown);
  const scheduleChanged = start !== initialStart || selectedEnd !== initialEnd;
  let scheduleError = isStopped ? "" : schedule.error;
  if (
    !isStopped &&
    !scheduleError &&
    plan &&
    selectedEnd !== initialEnd &&
    selectedEnd < addDays(currentDate, 1)
  ) {
    scheduleError = "新的截止日期不能早于明天。";
  }
  const validationError =
    [...title].length > TASK_TITLE_LIMIT
      ? `目标标题最多 ${TASK_TITLE_LIMIT} 字。`
      : [...notes].length > TASK_NOTES_LIMIT
        ? `备注最多 ${TASK_NOTES_LIMIT} 字。`
        : scheduleError;
  const closeError =
    validationError || (!title ? "请在第一行填写目标标题。" : "");
  const contentChanged = plan
    ? title !== plan.title || notes !== plan.notes
    : Boolean(markdown.trim());
  const dirty = contentChanged || scheduleChanged || Boolean(scheduleError);
  const showEndDate = !isStopped && schedule.mode === "days";

  const closeLabel = busy
    ? "正在保存目标"
    : dirty && !closeError
      ? "关闭并保存"
      : "关闭编辑";

  function requestClose() {
    if (busy || confirmDiscard) return;
    if (!dirty) onClose();
    else if (closeError) setConfirmDiscard(true);
    else void saveAndClose();
  }

  useImperativeHandle(ref, () => requestClose);

  async function saveAndClose() {
    if (busy || closeError) return;
    const input: Record<string, unknown> = { title, notes };
    if (!plan) input.start = start;
    if (!isStopped && selectedEnd !== plan?.end) input.end = selectedEnd;
    setSaveFailed(false);
    try {
      if (await onSave(input)) onClose();
      else setSaveFailed(true);
    } catch {
      setSaveFailed(true);
    }
  }

  const editor = (
    <div className="diary-dialog-form">
      {!embedded && (
        <header className="diary-dialog-header min-w-0">
          <DialogTitle className="truncate text-sm">
            {plan ? "修改持久计划" : "新建持久计划"}
          </DialogTitle>
        </header>
      )}
      {!embedded && (
        <div className="diary-dialog-controls">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={busy}
            onClick={requestClose}
            aria-label={closeLabel}
            title={closeLabel}
          >
            {busy ? (
              <LoaderCircle className="spin" aria-hidden="true" />
            ) : (
              <X aria-hidden="true" />
            )}
          </Button>
        </div>
      )}
      {!isStopped && (
        <RecurringScheduleFields
          schedule={schedule}
          minStart={plan ? undefined : currentDate}
          lockStart={Boolean(plan)}
          busy={busy}
          className="diary-dialog-schedule grid grid-cols-2 gap-3 sm:grid-cols-3"
        />
      )}
      <div className="diary-dialog-body">
        <Suspense
          fallback={
            <p className="mascot-diary-status" role="status">
              正在打开编辑器…
            </p>
          }
        >
          <DiaryMarkdownEditor
            markdown={initialMarkdown}
            label="持久计划"
            placeholder="第一行写目标，下一行写备注…"
            placeholderMode="doc"
            readOnly={busy}
            dialog={embedded ? embeddedDialog : dialog}
            toolbarContainer={toolbarContainer}
            onChange={setMarkdown}
          />
        </Suspense>
      </div>
      {(fromReview || validationError || saveFailed || showEndDate) && (
        <footer className="diary-dialog-footer flex flex-wrap items-center gap-2">
          <div className="flex flex-col gap-1">
            {fromReview && plan && (
              <p className="text-sm text-muted-foreground">
                {isStopped && `${plan.start} 至 ${plan.end} · `}
                已打卡 {plan.completed} 天 · 漏打卡 {plan.missed ?? 0} 天
              </p>
            )}
            {validationError || saveFailed ? (
              <p role="alert" className="text-sm text-destructive">
                {validationError || "目标未保存，请再试一次关闭。"}
              </p>
            ) : (
              showEndDate && (
                <p className="text-sm text-muted-foreground">
                  截至 {selectedEnd}（含当天）
                </p>
              )
            )}
          </div>
          {saveFailed && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="ml-auto"
              disabled={busy}
              onClick={() => setConfirmDiscard(true)}
            >
              放弃修改
            </Button>
          )}
        </footer>
      )}
    </div>
  );

  const discardConfirmation = confirmDiscard && (
    <ConfirmDialog
      title="放弃未保存的修改？"
      description={`${closeError}放弃后，这次编辑的内容将丢失。`}
      action="放弃修改"
      busy={busy}
      onCancel={() => setConfirmDiscard(false)}
      onConfirm={onClose}
    />
  );

  if (embedded) {
    return (
      <>
        {editor}
        {discardConfirmation}
      </>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        details.cancel();
        requestClose();
      }}
    >
      <DialogContent
        ref={setDialog}
        className="diary-dialog"
        showCloseButton={false}
      >
        {editor}
      </DialogContent>
      {discardConfirmation}
    </Dialog>
  );
}
