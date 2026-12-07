import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  DIARY_NOTE_LIMIT,
  type DiaryNote,
  type PersonalDiaryNote,
} from "../../shared/contracts";
import { addDays, ApiError, dateLabel, jsonBody, request, today } from "./api";
import DatePicker from "./DatePicker";
import DiaryGallery from "./DiaryGallery";
import DiaryWall from "./DiaryWall";
import "./mascot-diary.css";

const DiaryMarkdownEditor = lazy(() => import("./DiaryMarkdownEditor"));

type DiaryDay = {
  note: DiaryNote | PersonalDiaryNote;
  activities?: string[];
};

function useDiaryNote(
  endpoint: string,
  date: string | null,
  onUnauthorized: () => void,
) {
  const path = date ? `${endpoint}?date=${date}` : null;
  const [loaded, setLoaded] = useState<{
    path: string;
    value?: DiaryDay;
  }>();
  const current = loaded?.path === path ? loaded : undefined;
  const document = current?.value;
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<Error>();
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!path) {
      setLoaded(undefined);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setLoaded(undefined);
    setError(undefined);
    void request<DiaryDay>(path, { signal })
      .then((value) => {
        if (signal.aborted) return;
        setLoaded({ path, value });
        setDraft(value.note.content);
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        setLoaded({ path });
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, revision, onUnauthorized]);

  async function save(targetDate?: string) {
    if (
      !path ||
      !document ||
      saving ||
      (!targetDate && draft === document.note.content) ||
      draft.length > DIARY_NOTE_LIMIT
    )
      return;
    setSaving(true);
    setError(undefined);
    try {
      await request(path, {
        method: targetDate ? "PATCH" : "PUT",
        body: jsonBody({
          content: draft,
          version: document.note.version,
          targetDate,
        }),
      });
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError(cause as Error);
    } finally {
      setSaving(false);
    }
  }

  return {
    document,
    draft,
    error: current ? error : undefined,
    saving,
    loading: loading || !current,
    dirty: Boolean(document && draft !== document.note.content),
    edit: setDraft,
    save,
    clearError: () => setError(undefined),
    reload: () => setRevision((value) => value + 1),
    cancel: () => {
      if (document) setDraft(document.note.content);
      setError(undefined);
    },
  };
}

type Props = {
  active: boolean;
  onUnauthorized: () => void;
} & ({ kind: "personal" } | { kind: "mascot"; mascotName: string });

export default function DiaryPage(props: Props) {
  const { active, onUnauthorized } = props;
  const personal = props.kind === "personal";
  const title = personal ? "我的日记" : `${props.mascotName}日记`;
  const endpoint = personal ? "/api/diary" : "/api/assistant/diary";
  const currentDay = today();
  const [date, setDate] = useState<string | null>(null);
  const [month, setMonth] = useState(currentDay.slice(0, 7));
  const [galleryMonth, setGalleryMonth] = useState<string | null>(null);
  const [galleryRevision, setGalleryRevision] = useState(0);
  const [editorReset, setEditorReset] = useState(0);
  const [targetDate, setTargetDate] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const editor = useDiaryNote(endpoint, date, onUnauthorized);
  const overLimit = editor.draft.length > DIARY_NOTE_LIMIT;
  const activities = editor.document?.activities ?? [];
  const wasActive = useRef(active);
  const refreshDiary = useEffectEvent(() => {
    if (date && !editor.dirty && !editor.saving) editor.reload();
  });
  useEffect(() => {
    if (active && !wasActive.current) refreshDiary();
    wasActive.current = active;
  }, [active]);
  const showDialog = personal && active && date !== null;
  function changeDate(value: string) {
    if (!value || value > currentDay || editor.dirty || editor.saving) return;
    setDate(value);
    if (!personal) setMonth(value.slice(0, 7));
  }

  function closeEditor() {
    setTargetDate(null);
    setDate(null);
  }

  function chooseTargetDate(value: string | null) {
    setTargetDate(value);
    editor.clearError();
  }

  const canEdit = !editor.loading && Boolean(editor.document);
  const canMove = canEdit && editor.draft.trim().length > 0 && !overLimit;
  const moving = targetDate !== null && targetDate !== date;
  const canConfirmMove = moving && canMove && !editor.saving;

  async function moveDiary() {
    if (!canConfirmMove || !(await editor.save(targetDate))) return;
    setTargetDate(null);
    setDate(targetDate);
    setGalleryRevision((value) => value + 1);
    setGalleryMonth((value) => value && targetDate.slice(0, 7));
  }

  async function saveAndClose() {
    if (!(await editor.save())) return;
    if (personal) setGalleryRevision((value) => value + 1);
    closeEditor();
  }

  function requestClose() {
    if (editor.saving) return;
    if (moving) chooseTargetDate(null);
    else if (editor.dirty) void saveAndClose();
    else closeEditor();
  }

  const noteError = editor.error && (
    <p className="mascot-diary-status" role="alert">
      {editor.error.message}{" "}
      {(!moving ||
        (editor.error instanceof ApiError &&
          editor.error.code === "note_changed")) && (
        <Button
          variant="ghost"
          type="button"
          className="ai-chat-link"
          disabled={editor.saving}
          onClick={() => {
            setTargetDate(null);
            editor.reload();
          }}
        >
          {editor.dirty ? "放弃草稿并重新读取" : "重新读取"}
        </Button>
      )}
    </p>
  );

  const undoButton = canEdit && editor.dirty && (
    <Button
      variant="outline"
      type="button"
      disabled={editor.saving}
      onClick={() => {
        editor.cancel();
        if (personal) setEditorReset((value) => value + 1);
      }}
    >
      撤销修改
    </Button>
  );

  const noteForm = date && (
    <form
      className={
        personal ? "diary-dialog-form" : "mascot-diary-card diary-paper-editor"
      }
      onSubmit={(event) => {
        event.preventDefault();
        if (moving) void moveDiary();
        else void saveAndClose();
      }}
    >
      <header
        className={personal ? "diary-dialog-header" : "mascot-diary-header"}
      >
        <div>
          {personal ? (
            <DialogTitle>{dateLabel(date, true)}</DialogTitle>
          ) : (
            <h2>{dateLabel(date, true)}</h2>
          )}
          {!personal && (
            <p>保存后，{props.mascotName}会在聊天时参考这篇日记。</p>
          )}
        </div>
        {personal ? (
          <div className="mascot-diary-date">
            <span className="diary-dialog-date-label">改到</span>
            <DatePicker
              label="新的日记日期"
              hideLabel
              value={targetDate ?? date}
              max={currentDay}
              disabled={!canMove || editor.saving}
              onChange={chooseTargetDate}
            />
          </div>
        ) : (
          <div className="mascot-diary-date">
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label="前一天"
              disabled={editor.dirty || editor.saving || date === "0001-01-01"}
              onClick={() => changeDate(addDays(date, -1))}
            >
              <ChevronLeft size={16} />
            </Button>
            <DatePicker
              label="日记日期"
              hideLabel
              value={date}
              max={currentDay}
              disabled={editor.dirty || editor.saving}
              onChange={changeDate}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label="后一天"
              disabled={editor.dirty || editor.saving || date >= currentDay}
              onClick={() => changeDate(addDays(date, 1))}
            >
              <ChevronRight size={16} />
            </Button>
          </div>
        )}
      </header>
      <div className={personal ? "diary-dialog-body" : undefined}>
        {editor.loading ? (
          <p className="mascot-diary-status" role="status">
            正在读取日记…
          </p>
        ) : editor.document ? (
          personal ? (
            <Suspense
              fallback={
                <p className="mascot-diary-status" role="status">
                  正在打开编辑器…
                </p>
              }
            >
              <DiaryMarkdownEditor
                key={`${date}:${editorReset}`}
                markdown={editor.document.note.content}
                readOnly={editor.saving}
                dialog={dialog.current}
                onChange={editor.edit}
              />
            </Suspense>
          ) : (
            <Textarea
              value={editor.draft}
              aria-label="日记正文"
              placeholder="这一天还没有记录。可以从这里写一笔。"
              rows={9}
              readOnly={editor.saving}
              maxLength={DIARY_NOTE_LIMIT}
              onChange={(event) => editor.edit(event.target.value)}
            />
          )
        ) : null}
        {personal && !editor.document && noteError}
      </div>
      {personal && (
        <div className="diary-dialog-controls">
          {!moving && undoButton}
          {!moving && editor.saving && (
            <span className="diary-dialog-saving" role="status">
              保存中…
            </span>
          )}
          {moving && (
            <Button
              variant="outline"
              type="button"
              disabled={editor.saving}
              onClick={() => chooseTargetDate(null)}
            >
              取消
            </Button>
          )}
          <Button type="submit" disabled={!canConfirmMove}>
            {moving && editor.saving ? "改期中…" : "确认改日期"}
          </Button>
          {!moving && (
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label="关闭日记"
              title={editor.dirty ? "保存并关闭" : "关闭日记"}
              disabled={editor.saving}
              onClick={requestClose}
            >
              <X size={18} />
            </Button>
          )}
        </div>
      )}
      {canEdit && (!personal || overLimit || noteError) && (
        <footer className={personal ? "diary-dialog-footer" : undefined}>
          {overLimit && (
            <p className="mascot-diary-status" role="alert">
              正文最多 {DIARY_NOTE_LIMIT.toLocaleString("zh-CN")} 字，当前{" "}
              {editor.draft.length.toLocaleString("zh-CN")} 字。
            </p>
          )}
          {personal && noteError}
          {!personal && (
            <div className="mascot-diary-actions">
              {undoButton}
              <Button
                type="submit"
                disabled={!editor.dirty || editor.saving || overLimit}
              >
                {editor.saving ? "保存中…" : "保存日记"}
              </Button>
            </div>
          )}
        </footer>
      )}
      {editor.document &&
        Boolean(editor.document.note.version) &&
        activities.length > 0 && (
          <Collapsible className="mascot-diary-activities">
            <CollapsibleTrigger render={<Button variant="ghost" />}>
              当天自动记录
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul>
                {activities.map((activity, index) => (
                  <li key={index}>{activity}</li>
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        )}
      {!personal && noteError}
    </form>
  );

  return (
    <section className="mascot-diary" aria-label={title}>
      <div className={personal ? "personal-diary-inner" : "mascot-diary-inner"}>
        <header className="diary-wall-heading">
          <h1>{title}</h1>
        </header>
        {personal ? (
          <>
            <DiaryGallery
              key={galleryRevision}
              month={galleryMonth}
              today={currentDay}
              active={active}
              onMonth={setGalleryMonth}
              onOpen={changeDate}
              onUnauthorized={onUnauthorized}
            />
            <Dialog
              open={showDialog}
              onOpenChange={(open) => {
                if (!open) requestClose();
              }}
            >
              <DialogContent
                ref={dialog}
                className="diary-dialog"
                showCloseButton={false}
              >
                {noteForm}
              </DialogContent>
            </Dialog>
          </>
        ) : date ? (
          <>
            <Button
              variant="ghost"
              type="button"
              className="diary-wall-back"
              disabled={editor.saving}
              onClick={closeEditor}
            >
              <ArrowLeft size={15} />{" "}
              {editor.dirty ? "放弃修改并返回便签" : "返回便签"}
            </Button>
            {noteForm}
          </>
        ) : (
          <DiaryWall
            month={month}
            today={currentDay}
            active={active}
            onMonth={setMonth}
            onOpen={changeDate}
            onUnauthorized={onUnauthorized}
          />
        )}
      </div>
    </section>
  );
}
