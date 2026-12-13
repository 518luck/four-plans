import { useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Link2,
  Move,
  Pencil,
  Trash2,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field";
import {
  type Board,
  type LifeMapFlag,
  type LifeMapScene,
  type MapPoint,
  type PersonalDiaryNote,
} from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mts";
import { ApiError } from "../api";
import DiaryPage, { DiaryExcerpt } from "../DiaryPage";
import DiaryGallery from "../DiaryGallery";
import FlagForm, { type FlagChanges } from "./FlagForm";
import { paintings } from "./MapArt";

type Props = {
  target: LifeMapFlag | MapPoint;
  board: Board | null;
  scene: LifeMapScene;
  onSave: (flag: LifeMapFlag | null, data: FlagChanges) => Promise<LifeMapFlag>;
  onDiarySaved: (note: PersonalDiaryNote) => void;
  onRemove: (flag: LifeMapFlag) => Promise<void>;
  onMove: (flag: LifeMapFlag) => void;
  onClose: () => void;
  onReload: () => void;
  onUnauthorized: () => void;
  onNotify: (text: string) => void;
};

export default function FlagDialog({
  target,
  board,
  scene,
  onSave,
  onDiarySaved,
  onRemove,
  onMove,
  onClose,
  onReload,
  onUnauthorized,
  onNotify,
}: Props) {
  const { image, Pennant } = paintings[scene];
  const flag = "id" in target ? target : null;
  const [editing, setEditing] = useState(!flag);
  const [diary, setDiary] = useState<"choose" | "write" | "read" | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  const [confirm, setConfirm] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);

  function failed(cause: unknown) {
    if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
    else setError(cause as Error);
  }

  async function save(changes: FlagChanges) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const saved = await onSave(
        flag,
        flag ? changes : { x: target.x, y: target.y, ...changes },
      );
      if (!flag?.completedOn && saved.completedOn)
        onNotify("目标已达成，小旗变成了金色");
      if (!flag && !saved.completedOn) onClose();
      else setEditing(false);
    } catch (cause) {
      failed(cause);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!flag || busy) return;
    setBusy(true);
    try {
      await onRemove(flag);
    } catch (cause) {
      setConfirm(false);
      failed(cause);
    } finally {
      setBusy(false);
    }
  }

  function closeDiary(saved?: PersonalDiaryNote) {
    setDiary(null);
    if (!saved || !flag) return;
    if (diary === "write") void save({ diaryId: saved.id });
    else onDiarySaved(saved);
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (busy) details.cancel();
        else onClose();
      }}
    >
      <DialogContent
        ref={dialog}
        className="map-flag-dialog"
        initialFocus={() =>
          editing
            ? (dialog.current?.querySelector<HTMLInputElement>("#flag-title") ??
              false)
            : dialog.current
        }
      >
        <div
          className="map-flag-banner"
          data-scene={scene}
          style={{
            backgroundImage: `url(${image})`,
            backgroundPosition: `${target.x * 100}% ${target.y * 100}%`,
          }}
        >
          <span
            style={{ left: `clamp(26px, ${target.x * 100}%, 100% - 84px)` }}
            data-reached={!!flag?.completedOn}
          >
            <Pennant reached={!!flag?.completedOn} />
          </span>
        </div>
        <DialogHeader>
          {!editing && flag && (
            <div className="map-flag-date" data-reached={!!flag.completedOn}>
              {flag.completedOn ? (
                <>
                  <Trophy />
                  {flag.completedOn} 达成
                </>
              ) : (
                "待达成"
              )}
            </div>
          )}
          <DialogTitle>
            {editing ? (flag ? "编辑小旗" : "插一面小旗") : flag?.title}
          </DialogTitle>
        </DialogHeader>
        {error && (
          <FieldError>
            {error.message}
            {error instanceof ApiError && [404, 409].includes(error.status) && (
              <Button variant="link" size="sm" onClick={onReload}>
                重新读取
              </Button>
            )}
          </FieldError>
        )}
        {editing ? (
          <FlagForm
            flag={flag}
            board={board}
            busy={busy}
            onCancel={() => {
              if (flag) {
                setEditing(false);
                setError(undefined);
              } else onClose();
            }}
            onSubmit={save}
          />
        ) : (
          flag && (
            <>
              {flag.taskTitle && (
                <p className="map-task-link">
                  <Link2 /> 关联计划 · {flag.taskTitle}
                </p>
              )}
              {flag.diaryId && (
                <div className="map-reference">
                  <div className="map-excerpt">
                    <Button
                      className="w-full"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setDiary("read")}
                    >
                      <BookOpen data-icon="inline-start" /> 查看日记 ·{" "}
                      {flag.diaryDate}
                      <ChevronRight
                        data-icon="inline-end"
                        className="ml-auto"
                      />
                    </Button>
                    <div className="diary-markdown" inert>
                      {diary !== "read" && (
                        <DiaryExcerpt
                          id={flag.diaryId}
                          onUnauthorized={onUnauthorized}
                        />
                      )}
                    </div>
                  </div>
                  <Button
                    variant="link"
                    size="sm"
                    disabled={busy}
                    onClick={() => void save({ diaryId: null })}
                  >
                    取消引用
                  </Button>
                </div>
              )}
              <div className="map-flag-actions">
                <AlertDialog open={confirm} onOpenChange={setConfirm}>
                  <AlertDialogTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="删除小旗"
                        title="删除小旗"
                        disabled={busy}
                      />
                    }
                  >
                    <Trash2 />
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>删除这面小旗？</AlertDialogTitle>
                      <AlertDialogDescription className="wrap-anywhere">
                        「{flag.title}」会从地图上移除。关联的计划和日记会保留。
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={busy}>
                        取消
                      </AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={remove}
                        disabled={busy}
                      >
                        确认删除
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="移动小旗"
                  title="移动小旗"
                  onClick={() => onMove(flag)}
                  disabled={busy}
                >
                  <Move />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="编辑小旗"
                  title="编辑小旗"
                  onClick={() => setEditing(true)}
                  disabled={busy}
                >
                  <Pencil />
                </Button>
                {flag.completedOn ? (
                  <Button
                    className="ml-auto"
                    disabled={busy}
                    onClick={() => setDiary("choose")}
                  >
                    <BookOpen data-icon="inline-start" />
                    {flag.diaryId ? "更换日记" : "引用日记"}
                  </Button>
                ) : !flag.taskId ? (
                  <Button
                    className="ml-auto"
                    disabled={busy}
                    onClick={() => void save({ completedOn: beijingDate() })}
                  >
                    <Check data-icon="inline-start" />
                    标记达成
                  </Button>
                ) : (
                  <small className="ml-auto">在看板勾选后达成</small>
                )}
              </div>
              {diary === "choose" && (
                <Dialog
                  open
                  onOpenChange={(open) => {
                    if (!open) setDiary(null);
                  }}
                >
                  <DialogContent className="map-diary-picker">
                    <DialogTitle>引用我的日记</DialogTitle>
                    <div>
                      <DiaryGallery
                        forReference
                        active
                        month={month}
                        today={beijingDate()}
                        onMonth={setMonth}
                        onOpen={(entry) => {
                          setDiary(null);
                          void save({ diaryId: entry.id });
                        }}
                        onWrite={() => setDiary("write")}
                        onUnauthorized={onUnauthorized}
                      />
                    </div>
                  </DialogContent>
                </Dialog>
              )}
              {(diary === "read" || diary === "write") && (
                <DiaryPage
                  kind="entry"
                  active
                  id={
                    diary === "read" ? (flag.diaryId ?? undefined) : undefined
                  }
                  date={
                    (diary === "read" ? flag.diaryDate : flag.completedOn) ??
                    beijingDate()
                  }
                  onUnauthorized={onUnauthorized}
                  onClose={closeDiary}
                />
              )}
            </>
          )
        )}
      </DialogContent>
    </Dialog>
  );
}
