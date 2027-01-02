import { addDays, beijingDate } from "../../shared/planDates.mts";
import { dateLabel } from "./dateLabels";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  type ComponentProps,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Clock3, X } from "lucide-react";
import {
  DIARY_NOTE_LIMIT,
  type DiaryNote,
  type MascotDiaryDay,
  type PersonalDiaryCard,
  type PersonalDiaryNote,
} from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import { errorFields, logger } from "../../shared/logger.ts";
import type { Theme } from "./useThemePreferences";
import DatePicker from "./DatePicker";
import DiaryGallery, { DiaryPreview } from "./DiaryGallery";
import DiaryWall from "./DiaryWall";
import LazyMarkdownEditor, {
  preloadMarkdownEditor,
} from "./LazyMarkdownEditor";
import "./mascot-diary.css";

type DiaryDay =
  | MascotDiaryDay
  | {
      note: PersonalDiaryNote;
      activities?: never;
      generated?: never;
    };

type DiaryDraft = { date: string; content: string };

function DiaryBody({
  markdown,
  ...props
}: ComponentProps<typeof LazyMarkdownEditor>) {
  // 弹窗重新挂载时从当前草稿开始，输入期间保持编辑器的初始值不变。
  const [initial] = useState(markdown);
  return <LazyMarkdownEditor {...props} markdown={initial} />;
}

function useDiaryNote(path: string | null, onUnauthorized: () => void) {
  const [loaded, setLoaded] = useState<{
    path: string;
    revision: number;
    value?: DiaryDay;
  }>();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<Error>();
  const [saving, setSaving] = useState(false);
  const pendingCreation = useRef<(DiaryDraft & { requestId: string }) | null>(
    null,
  );
  const [revision, setRevision] = useState(0);
  const current =
    loaded?.path === path && loaded.revision === revision ? loaded : undefined;
  const document = current?.value;

  useEffect(() => {
    if (!path) {
      setLoaded(undefined);
      setError(undefined);
      return;
    }
    if (current) return;
    const controller = new AbortController();
    const { signal } = controller;
    setError(undefined);
    void request<DiaryDay>(path, { signal })
      .then((value) => {
        if (signal.aborted) return;
        setLoaded({ path, revision, value });
        setDraft(value.note.content);
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        setLoaded({ path, revision });
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause);
      });
    return () => controller.abort();
  }, [path, revision, current, onUnauthorized]);

  async function save(
    url: string,
    date: string | undefined,
    creating: boolean,
  ) {
    if (saving || draft.length > DIARY_NOTE_LIMIT) return false;
    setSaving(true);
    setError(undefined);
    try {
      let version = document?.note.version;
      if (creating && date) {
        // Retry the original creation. Edits after a failed response use PUT.
        const submitted = (pendingCreation.current ??= {
          date,
          content: draft,
          requestId: Array.from(
            crypto.getRandomValues(new Uint8Array(16)),
            (byte) => byte.toString(16).padStart(2, "0"),
          ).join(""),
        });
        const saved = await request<PersonalDiaryNote>(url, {
          method: "POST",
          body: jsonBody(submitted),
        });
        if (saved.content === draft && saved.date === date) return saved;
        if (
          saved.content !== submitted.content ||
          saved.date !== submitted.date
        ) {
          const error = new ApiError(
            "这篇日记已在别处修改，请打开已保存的日记核对",
            409,
          );
          logger.warn({
            event: "diary.save_conflict_local",
            date,
            ...errorFields(error, [draft, submitted.content]),
          });
          throw error;
        }
        url = `/api/diary/${saved.id}`;
        version = saved.version;
      }
      return await request<DiaryNote | PersonalDiaryNote>(url, {
        method: "PUT",
        body: jsonBody({ content: draft, version, date }),
      });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError(cause as Error);
      return false;
    } finally {
      setSaving(false);
    }
  }

  return {
    document,
    draft,
    error: !path || current ? error : undefined,
    saving,
    loading: !current,
    edit: setDraft,
    startDraft: () => {
      pendingCreation.current = null;
      setDraft("");
    },
    save,
    reload: () => setRevision((value) => value + 1),
    cancel: () => {
      if (document) setDraft(document.note.content);
      setError(undefined);
    },
  };
}

export function DiaryExcerpt({
  id,
  onUnauthorized,
}: {
  id: number;
  onUnauthorized: () => void;
}) {
  const { document, loading, error } = useDiaryNote(
    `/api/diary/${id}`,
    onUnauthorized,
  );
  if (loading) return "正在读取日记…";
  if (error) return error.message;
  const content = document?.note.content.trim();
  return content ? (
    <DiaryPreview content={content.slice(0, 360)} />
  ) : (
    "日记已清空"
  );
}

type Props = {
  active: boolean;
  onUnauthorized: () => void;
} & (
  | {
      kind: "personal";
      theme: Theme;
      actionsContainer: HTMLElement | null;
      monthContainer: HTMLElement | null;
    }
  | {
      kind: "entry";
      id?: number;
      date: string;
      onClose: (saved?: PersonalDiaryNote) => void;
    }
  | { kind: "mascot"; mascotName: string; onSchedule: () => void }
);

export default function DiaryPage(props: Props) {
  const { active, onUnauthorized } = props;
  const personal = props.kind !== "mascot";
  const title = personal ? "我的日记" : `${props.mascotName}日记`;
  const currentDay = beijingDate();
  const [selectedDate, setDate] = useState<string | null>(
    props.kind === "entry" && !props.id ? props.date : null,
  );
  const [entry, setEntry] = useState<
    Pick<PersonalDiaryCard, "id" | "date"> | "new" | null
  >(
    props.kind === "entry"
      ? props.id
        ? { id: props.id, date: props.date }
        : "new"
      : null,
  );
  const [month, setMonth] = useState(currentDay.slice(0, 7));
  const [galleryFilter, setGalleryFilter] = useState<string | null>(null);
  const [galleryRevision, setGalleryRevision] = useState(0);
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  const creating = entry === "new";
  const savedEntry = creating ? null : entry;
  const path = personal
    ? savedEntry && `/api/diary/${savedEntry.id}`
    : selectedDate && `/api/assistant/diary?date=${selectedDate}`;
  const editor = useDiaryNote(path, onUnauthorized);
  const note = editor.document?.note;
  const savedDate = note && "date" in note ? note.date : undefined;
  const date = selectedDate ?? savedDate ?? savedEntry?.date ?? null;
  const dirty = creating
    ? Boolean(editor.draft.trim())
    : Boolean(
        note &&
        (editor.draft !== note.content || (savedDate && date !== savedDate)),
      );
  const loading = !creating && editor.loading;
  const canEdit = !loading && (creating || Boolean(note));
  const canSave = dirty || editor.document?.generated;
  const overLimit = editor.draft.length > DIARY_NOTE_LIMIT;
  const activities = editor.document?.activities ?? [];
  const wasActive = useRef(active);
  const refreshDiary = useEffectEvent(() => {
    if (path && !dirty && !editor.saving) editor.reload();
  });
  useEffect(() => {
    if (active && !wasActive.current) refreshDiary();
    wasActive.current = active;
  }, [active]);
  const showDialog = personal && active && entry !== null;
  useEffect(() => {
    if (showDialog && loading) preloadMarkdownEditor();
  }, [showDialog, loading]);

  function changeMascotDate(value: string) {
    if (!value || value > currentDay || dirty || editor.saving) return;
    setDate(value);
    setMonth(value.slice(0, 7));
  }

  function openDiary(nextEntry: PersonalDiaryCard | "new") {
    setEntry(nextEntry);
    setDate(nextEntry === "new" ? beijingDate() : null);
    editor.startDraft();
  }

  function closeEditor(saved?: PersonalDiaryNote) {
    if (props.kind === "entry") {
      props.onClose(saved);
      return;
    }
    setEntry(null);
    setDate(null);
  }

  async function saveAndClose() {
    const url = creating ? "/api/diary" : path;
    if (!url || !date || !canEdit || !canSave) return;
    const saved = await editor.save(url, personal ? date : undefined, creating);
    if (!saved) return;
    if (personal) {
      setGalleryRevision((value) => value + 1);
      setGalleryFilter((value) => value && date.slice(0, value.length));
    }
    closeEditor("id" in saved ? saved : undefined);
  }

  function requestClose() {
    if (editor.saving) return;
    if (dirty) void saveAndClose();
    else closeEditor();
  }

  const noteError = editor.error && (
    <p className="mascot-diary-status" role="alert">
      {editor.error.message}{" "}
      {!creating && (
        <Button
          variant="ghost"
          type="button"
          className="ai-chat-link"
          disabled={editor.saving}
          onClick={() => {
            if (personal) setDate(null);
            editor.reload();
          }}
        >
          {dirty ? "放弃草稿并重新读取" : "重新读取"}
        </Button>
      )}
    </p>
  );

  const noteForm = date && (
    <form
      className={
        personal ? "diary-dialog-form" : "mascot-diary-card diary-paper-editor"
      }
      onSubmit={(event) => {
        event.preventDefault();
        void saveAndClose();
      }}
    >
      <header
        className={personal ? "diary-dialog-header" : "mascot-diary-header"}
      >
        {personal ? (
          <>
            <DialogTitle className="sr-only">日记编辑</DialogTitle>
            <DatePicker
              button
              label="日记日期"
              value={date}
              max={currentDay}
              disabled={!canEdit || editor.saving}
              onChange={setDate}
            />
          </>
        ) : (
          <>
            <div>
              <h2>{dateLabel(date, true)}</h2>
              <p>
                {editor.document?.generated && "这是自动生成的便签。"}
                保存后，{props.mascotName}会在聊天时参考这篇日记。
              </p>
            </div>
            <div className="mascot-diary-date">
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label="前一天"
                disabled={dirty || editor.saving || date === "0001-01-01"}
                onClick={() => changeMascotDate(addDays(date, -1))}
              >
                <ChevronLeft size={16} />
              </Button>
              <DatePicker
                label="日记日期"
                hideLabel
                value={date}
                max={currentDay}
                disabled={dirty || editor.saving}
                onChange={changeMascotDate}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label="后一天"
                disabled={dirty || editor.saving || date >= currentDay}
                onClick={() => changeMascotDate(addDays(date, 1))}
              >
                <ChevronRight size={16} />
              </Button>
            </div>
          </>
        )}
      </header>
      <div className={personal ? "diary-dialog-body" : undefined}>
        {loading ? (
          <p className="mascot-diary-status" role="status">
            正在读取日记…
          </p>
        ) : canEdit ? (
          personal ? (
            <DiaryBody
              key={savedEntry?.id ?? "new"}
              markdown={editor.draft}
              readOnly={editor.saving}
              dialog={dialog}
              onChange={editor.edit}
            />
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
        {personal && !canEdit && noteError}
      </div>
      {personal && (
        <div className="diary-dialog-controls">
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label="关闭日记"
            title={dirty ? "保存并关闭" : "关闭日记"}
            disabled={editor.saving}
            onClick={requestClose}
          >
            <X />
          </Button>
        </div>
      )}
      {canEdit && (!personal || overLimit || noteError || editor.saving) && (
        <footer className={personal ? "diary-dialog-footer" : undefined}>
          {overLimit && (
            <p className="mascot-diary-status" role="alert">
              正文最多 {DIARY_NOTE_LIMIT.toLocaleString("zh-CN")} 字，当前{" "}
              {editor.draft.length.toLocaleString("zh-CN")} 字。
            </p>
          )}
          {personal && noteError}
          {personal && editor.saving && (
            <span className="diary-dialog-saving" role="status">
              保存中…
            </span>
          )}
          {!personal && (
            <div className="mascot-diary-actions">
              {dirty && (
                <Button
                  variant="outline"
                  type="button"
                  disabled={editor.saving}
                  onClick={editor.cancel}
                >
                  撤销修改
                </Button>
              )}
              <Button
                type="submit"
                disabled={!canSave || editor.saving || overLimit}
              >
                {editor.saving ? "保存中…" : "保存日记"}
              </Button>
            </div>
          )}
        </footer>
      )}
      {editor.document &&
        (Boolean(editor.document.note.version) || editor.document.generated) &&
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

  const personalDialog = (
    <Dialog
      open={showDialog}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent
        ref={setDialog}
        initialFocus={() => dialog}
        size="lg"
        className="diary-dialog"
        showCloseButton={false}
      >
        {noteForm}
      </DialogContent>
    </Dialog>
  );
  if (props.kind === "entry") return personalDialog;

  return (
    <section className="mascot-diary" aria-label={title}>
      {!personal && (
        <header className="diary-wall-heading">
          <h1>{title}</h1>
          {!date && (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={props.onSchedule}
            >
              <Clock3 data-icon="inline-start" /> 定时任务
            </Button>
          )}
        </header>
      )}
      {personal ? (
        <>
          <DiaryGallery
            key={galleryRevision}
            theme={props.theme}
            actionsContainer={props.actionsContainer}
            monthContainer={props.monthContainer}
            filter={galleryFilter}
            today={currentDay}
            active={active}
            onFilter={setGalleryFilter}
            onOpen={openDiary}
            onWrite={() => openDiary("new")}
            onUnauthorized={onUnauthorized}
          />
          {personalDialog}
        </>
      ) : date ? (
        <>
          <Button
            variant="ghost"
            type="button"
            className="diary-wall-back"
            disabled={editor.saving}
            onClick={() => closeEditor()}
          >
            <ArrowLeft size={15} /> {dirty ? "放弃修改并返回便签" : "返回便签"}
          </Button>
          {noteForm}
        </>
      ) : (
        <DiaryWall
          month={month}
          today={currentDay}
          active={active}
          onMonth={setMonth}
          onOpen={changeMascotDate}
          onUnauthorized={onUnauthorized}
        />
      )}
    </section>
  );
}
