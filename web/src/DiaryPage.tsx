import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { DIARY_NOTE_LIMIT, type DiaryNote } from "../../shared/contracts";
import { addDays, ApiError, dateLabel, jsonBody, request, today } from "./api";
import DiaryGallery from "./DiaryGallery";
import DiaryWall from "./DiaryWall";
import "./mascot-diary.css";

const DiaryMarkdownEditor = lazy(() => import("./DiaryMarkdownEditor"));

type DiaryDay = {
  note: DiaryNote;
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
  const [error, setError] = useState("");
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
    setError("");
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
        else setError(cause.message);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, revision, onUnauthorized]);

  async function save() {
    if (
      !path ||
      !document ||
      saving ||
      draft === document.note.content ||
      draft.length > DIARY_NOTE_LIMIT
    )
      return;
    setSaving(true);
    setError("");
    try {
      await request(path, {
        method: "PUT",
        body: jsonBody({ content: draft, version: document.note.version }),
      });
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return {
    document,
    draft,
    error: current ? error : "",
    saving,
    loading: loading || !current,
    dirty: Boolean(document && draft !== document.note.content),
    edit: setDraft,
    save,
    reload: () => setRevision((value) => value + 1),
    cancel: () => {
      if (document) setDraft(document.note.content);
      setError("");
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
  const listLabel = personal ? "日记列表" : "便签";
  const currentDay = today();
  const [date, setDate] = useState<string | null>(null);
  const [month, setMonth] = useState(currentDay.slice(0, 7));
  const [galleryMonth, setGalleryMonth] = useState<string | null>(null);
  const [editorReset, setEditorReset] = useState(0);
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

  function changeDate(value: string) {
    if (!value || value > currentDay || editor.dirty || editor.saving) return;
    setDate(value);
    setMonth(value.slice(0, 7));
  }

  return (
    <section className="mascot-diary" aria-label={title}>
      <div className={personal ? "personal-diary-inner" : "mascot-diary-inner"}>
        <header className="diary-wall-heading">
          <h1>{title}</h1>
        </header>
        {!date ? (
          personal ? (
            <DiaryGallery
              key={galleryMonth ?? "all"}
              month={galleryMonth}
              today={currentDay}
              active={active}
              onMonth={setGalleryMonth}
              onOpen={changeDate}
              onUnauthorized={onUnauthorized}
            />
          ) : (
            <DiaryWall
              month={month}
              today={currentDay}
              active={active}
              onMonth={setMonth}
              onOpen={changeDate}
              onUnauthorized={onUnauthorized}
            />
          )
        ) : (
          <>
            <button
              type="button"
              className="diary-wall-back"
              disabled={editor.saving}
              onClick={() => setDate(null)}
            >
              <ArrowLeft size={15} />{" "}
              {editor.dirty ? `放弃修改并返回${listLabel}` : `返回${listLabel}`}
            </button>
            <form
              className="mascot-diary-card diary-paper-editor"
              onSubmit={async (event) => {
                event.preventDefault();
                if (await editor.save()) setDate(null);
              }}
            >
              <header className="mascot-diary-header">
                <div>
                  <h2>{dateLabel(date, true)}</h2>
                  {!personal && (
                    <p>保存后，{props.mascotName}会在聊天时参考这篇日记。</p>
                  )}
                </div>
                <div className="mascot-diary-date">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="前一天"
                    disabled={
                      editor.dirty || editor.saving || date === "0001-01-01"
                    }
                    onClick={() => changeDate(addDays(date, -1))}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <input
                    type="date"
                    aria-label="日记日期"
                    value={date}
                    max={currentDay}
                    disabled={editor.dirty || editor.saving}
                    onChange={(event) => changeDate(event.target.value)}
                  />
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="后一天"
                    disabled={
                      editor.dirty || editor.saving || date >= currentDay
                    }
                    onClick={() => changeDate(addDays(date, 1))}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </header>
              {editor.loading ? (
                <p className="mascot-diary-status" role="status">
                  正在读取日记…
                </p>
              ) : editor.document ? (
                <>
                  {personal ? (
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
                        onChange={editor.edit}
                      />
                    </Suspense>
                  ) : (
                    <textarea
                      value={editor.draft}
                      aria-label="日记正文"
                      placeholder="这一天还没有记录。可以从这里写一笔。"
                      rows={9}
                      readOnly={editor.saving}
                      maxLength={DIARY_NOTE_LIMIT}
                      onChange={(event) => editor.edit(event.target.value)}
                    />
                  )}
                  {overLimit && (
                    <p className="mascot-diary-status" role="alert">
                      正文最多 {DIARY_NOTE_LIMIT.toLocaleString("zh-CN")}{" "}
                      字，当前 {editor.draft.length.toLocaleString("zh-CN")}{" "}
                      字。
                    </p>
                  )}
                  <div className="mascot-diary-actions">
                    <button
                      type="submit"
                      className="button primary"
                      disabled={!editor.dirty || editor.saving || overLimit}
                    >
                      {editor.saving ? "保存中…" : "保存日记"}
                    </button>
                    {editor.dirty && (
                      <button
                        type="button"
                        className="button secondary"
                        disabled={editor.saving}
                        onClick={() => {
                          editor.cancel();
                          if (personal) setEditorReset((value) => value + 1);
                        }}
                      >
                        撤销修改
                      </button>
                    )}
                  </div>
                  {editor.document.note.version > 0 &&
                    activities.length > 0 && (
                      <details className="mascot-diary-activities">
                        <summary>当天自动记录</summary>
                        <ul>
                          {activities.map((activity, index) => (
                            <li key={index}>{activity}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                </>
              ) : null}
              {editor.error && (
                <p className="mascot-diary-status" role="alert">
                  {editor.error}{" "}
                  <button
                    type="button"
                    className="ai-chat-link"
                    disabled={editor.saving}
                    onClick={editor.reload}
                  >
                    {editor.dirty ? "放弃草稿并重新读取" : "重新读取"}
                  </button>
                </p>
              )}
            </form>
          </>
        )}
      </div>
    </section>
  );
}
