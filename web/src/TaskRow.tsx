import { useId, useState, type PointerEvent } from "react";
import { cn } from "cn";
import {
  Archive,
  Bell,
  CalendarDays,
  CalendarX,
  Ellipsis,
  GripVertical,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Checkbox } from "@/components/ui/checkbox";
import type {
  Bucket,
  Task,
  TaskImportance,
  TaskTag,
} from "../../shared/contracts";
import { addDays } from "../../shared/planDates.mts";
import { dateLabel, timeLabel } from "./dateLabels";
import { Pencil } from "./icons";
import TaskDeadlinePopover from "./TaskDeadlinePopover";
import TaskImportancePicker from "./TaskImportancePicker";
import TaskNotePreview from "./TaskNotePreview";
import { TaskTagBadge } from "./TaskTagBadge";

function scheduledDateLabel(date: string, anchor: string) {
  if (date === addDays(anchor, 1)) return "明天";
  if (date === addDays(anchor, 2)) return "后天";
  return dateLabel(date);
}

export default function TaskRow({
  task,
  tags,
  bucket,
  anchor,
  busy,
  isUpdating,
  onToggle,
  onImportanceChange,
  onEdit,
  onSaveDeadline,
  onShelve,
  onDelete,
  dragging,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: {
  task: Task;
  tags: TaskTag[];
  bucket: Bucket;
  anchor: string;
  busy: boolean;
  isUpdating?: boolean;
  onToggle: () => void;
  onImportanceChange: (importance: TaskImportance) => void;
  onEdit: () => void;
  onSaveDeadline: (deadline: string) => Promise<boolean>;
  onShelve: () => void;
  onDelete: () => void;
  dragging: boolean;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const canShelve = !task.recurringId && !task.done;
  const canEditDeadline = task.bucket !== "today" && !task.done;
  const notesId = useId();
  const detailsId = useId();
  const hasHeadingDetails = canEditDeadline || tags.length > 0;
  const contentDescription = [
    task.notes ? notesId : "",
    hasHeadingDetails ? detailsId : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={cn(
        "task-row",
        task.done && "done",
        dragging && "dragging",
        isUpdating && "is-updating",
      )}
      onContextMenu={(event) => {
        if (!canShelve || busy) return;
        event.preventDefault();
        setMenuOpen(true);
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
    >
      <span className="task-grip" aria-hidden="true" title="拖到任意计划格">
        <GripVertical size={15} />
      </span>
      <Checkbox
        className="task-check"
        checked={task.done}
        disabled={busy}
        aria-label={`${task.done ? "撤销完成" : "完成"}：${task.title}`}
        onCheckedChange={onToggle}
      />
      <div className="task-body">
        <div className="task-row-heading">
          <Button
            variant="ghost"
            className="task-content task-title"
            type="button"
            aria-describedby={contentDescription || undefined}
            title={task.title}
            onClick={onEdit}
          >
            <span className="block truncate">{task.title}</span>
          </Button>
          {hasHeadingDetails && (
            <div className="task-row-heading-details" id={detailsId}>
              {tags.length > 0 && (
                <span className="task-row-tags">
                  <span className="sr-only">标签</span>
                  {tags.map((tag) => (
                    <TaskTagBadge key={tag.id} tag={tag} />
                  ))}
                </span>
              )}
              {canEditDeadline && (
                <TaskDeadlinePopover
                  task={task}
                  anchor={anchor}
                  disabled={busy}
                  onSave={onSaveDeadline}
                />
              )}
            </div>
          )}
        </div>
        {task.notes && (
          <Button
            variant="ghost"
            className="task-content"
            type="button"
            tabIndex={-1}
            onClick={onEdit}
          >
            <TaskNotePreview
              as="span"
              id={notesId}
              notes={task.notes}
              className="task-notes"
            />
          </Button>
        )}
        <div className="task-meta">
          {task.reminderTime && (
            <span
              className={cn("task-reminder-tag", task.remindedAt && "reminded")}
              title={
                task.remindedAt
                  ? `已于 ${timeLabel(task.remindedAt)} 提醒`
                  : task.reminderAdvance
                    ? `将在 ${task.reminderDate || task.date} ${task.reminderTime} 提前 ${task.reminderAdvance} 分钟提醒`
                    : `将在 ${task.reminderDate || task.date} ${task.reminderTime} 准时提醒`
              }
            >
              <Bell size={11} />
              {task.reminderTime}
              {task.reminderAdvance ? ` (-${task.reminderAdvance}m)` : ""}
            </span>
          )}
          {bucket === "three" && task.date > anchor && (
            <span title={task.date}>
              <CalendarDays size={11} />
              {scheduledDateLabel(task.date, anchor)}
              {task.bucket === "three" ? "开始" : ""}
            </span>
          )}
        </div>
      </div>
      <div className="task-actions">
        <TaskImportancePicker
          value={task.importance}
          onChange={onImportanceChange}
          taskTitle={task.title}
          disabled={busy}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`编辑：${task.title}`}
          title={isUpdating ? "正在同步变更…" : undefined}
          disabled={busy}
          onClick={onEdit}
        >
          {isUpdating ? <Spinner aria-label="正在同步变更" /> : <Pencil />}
        </Button>
        {canShelve ? (
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={busy}
                  aria-label={`${task.title}的操作`}
                  title="更多操作"
                />
              }
            >
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={onShelve}>
                  <Archive />
                  移入搁置箱
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={onDelete}>
                  <Trash2 />
                  移入回收站
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            variant="ghost"
            size="icon-sm"
            className="danger-hover"
            aria-label={`移入回收站：${task.title}`}
            title="移入回收站"
            disabled={busy}
            onClick={onDelete}
          >
            <CalendarX />
          </Button>
        )}
      </div>
    </div>
  );
}
