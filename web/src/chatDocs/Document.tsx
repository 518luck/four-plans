import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  OadEditor,
  OadTitle,
  applyTitle,
  focusStart,
  setLocale,
  setEditorStrings,
  type CommentAnchor,
  type Editor,
  type OadTitleHandle,
  type Uploaded,
} from "@open-agent-artifacts/editor";
import "@open-agent-artifacts/editor/style.css";
import { Check, ChevronDown, Files, History, Plus, X } from "lucide-react";
import type * as Y from "yjs";
import {
  CHAT_DOC_MAX_TITLE,
  type ChatDoc,
  type ChatDocVersion,
} from "../../../shared/chatDocs";
import { fileKind } from "../../../shared/chatAttachments.mts";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverTitle,
} from "@/components/ui/popover";
import { ApiError, request } from "../api";
import { errorFields, logger } from "../../../shared/logger.ts";
import { importChatFile } from "../chatFileImport";
import type { ChatDock } from "../chatDock/dock";
import { markdownContent } from "./markdown";
import { acquire, decodeDoc, DocOpenError, type DocumentStore } from "./store";
import ModeSwitcher, { type Mode } from "./ModeSwitcher";
import Share, { documentSecrets, pages } from "./Share";
import BottomBar from "./BottomBar";
import Review from "./Review";
import { owner } from "./reviewSuggestions";
import "./document.css";

setLocale("zh", { persist: false });
setEditorStrings({ emptyPlaceholder: "开始输入" });
const user = { ...owner, color: "#4094ed" };

type Props = { url: string; dock: ChatDock; assistant: string };

export default function Document(props: Props) {
  const [store, setStore] = useState<DocumentStore>();
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    let current: DocumentStore | undefined;
    acquire(props.url).then(
      (s) => {
        if (!active) return s.release();
        current = s;
        setStore(s);
      },
      (e) => {
        if (!active) return;
        if (!(e instanceof ApiError)) {
          const stage = e instanceof DocOpenError ? e.stage : undefined;
          logger.warn({
            event: "chat.doc_open_failed",
            ...(stage && { reason: stage, stage }),
            ...errorFields(e),
          });
        }
        fail(e instanceof ApiError ? e.message : "无法打开文档");
      },
    );
    return () => {
      active = false;
      current?.release();
    };
  }, [props.url, attempt]);
  if (!store)
    return (
      <div className="p-4 text-sm" role="status">
        {error ? (
          <>
            {error}{" "}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                fail("");
                retry((n) => n + 1);
              }}
            >
              重试
            </Button>
          </>
        ) : (
          "正在打开文档…"
        )}
      </div>
    );
  return <Workspace {...props} store={store} />;
}

function Workspace({
  url,
  dock,
  assistant,
  store,
}: Props & { store: DocumentStore }) {
  const live = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [preview, show] = useState<{ version: ChatDoc; ydoc: Y.Doc }>();
  const [message, notify] = useState("");
  const [pending, lock] = useState(false);
  const busy = pending || live.replacing;
  const { rememberDoc } = dock;
  useEffect(() => {
    const { ydoc, revision, id, updatedAt } = live;
    const title = ydoc.getText("title");
    const update = () =>
      rememberDoc({ id, title: title.toString(), revision, updatedAt });
    update();
    title.observe(update);
    return () => title.unobserve(update);
  }, [live, rememberDoc]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => notify(""), 4500);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => () => preview?.ydoc.destroy(), [preview]);
  async function run(
    action: () => Promise<void>,
    event:
      | "chat.doc_edit_failed"
      | "chat.doc_version_failed" = "chat.doc_edit_failed",
  ) {
    lock(true);
    try {
      await action();
    } catch (e) {
      if (!(e instanceof ApiError))
        logger.warn({
          event,
          ...errorFields(e, documentSecrets(live.ydoc)),
        });
      toast.add({
        type: "error",
        title: e instanceof Error ? e.message : "操作失败，请重试",
        timeout: 6500,
      });
    } finally {
      lock(false);
    }
  }
  const ydoc = preview?.ydoc ?? live.ydoc;
  return (
    <div
      className="doc-workspace"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          void store.flush();
        }
      }}
    >
      {preview && (
        <div className="doc-notice">
          <span>
            正在查看版本 {preview.version.revision} ·{" "}
            {new Date(preview.version.updatedAt).toLocaleString()}
          </span>
          <Button
            disabled={busy}
            size="sm"
            variant="outline"
            onClick={() => show(undefined)}
          >
            返回当前版本
          </Button>
          <Button
            disabled={busy}
            size="sm"
            onClick={() =>
              run(async () => {
                await store.restore(preview.version);
                show(undefined);
                notify("版本已恢复");
              })
            }
          >
            恢复此版本
          </Button>
        </div>
      )}
      {live.error && (
        <div role="alert" className="doc-notice">
          <span>{live.error}</span>
          {live.conflict ? (
            <Button
              disabled={busy}
              size="sm"
              onClick={() =>
                run(async () => {
                  const copy = await store.saveCopy();
                  dock.openDoc(copy);
                })
              }
            >
              另存为副本并加载新版
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => store.flush()}>
              重试保存
            </Button>
          )}
        </div>
      )}
      {message && (
        <div role="status" className="doc-notice">
          {message}
          <button aria-label="关闭提示" onClick={() => notify("")}>
            <X size={14} />
          </button>
        </div>
      )}
      <Pages
        key={ydoc.guid}
        ydoc={ydoc}
        url={url}
        assistant={assistant}
        notify={notify}
        preview={!!preview || busy}
        saving={live.saving}
        versions={async () => {
          await store.flush();
          return request<ChatDocVersion[]>(url + "/versions");
        }}
        onPreview={(revision) =>
          run(async () => {
            const version = await request<ChatDoc>(
              url + "/versions/" + revision,
            );
            show({ version, ydoc: decodeDoc(version.data) });
          }, "chat.doc_version_failed")
        }
      />
    </div>
  );
}

type PageProps = Omit<Props, "dock"> & {
  ydoc: Y.Doc;
  preview: boolean;
  saving: boolean;
  notify: (message: string) => void;
  versions: () => Promise<ChatDocVersion[]>;
  onPreview: (revision: number) => void;
};

function Pages(props: PageProps) {
  const { ydoc, preview } = props;
  const [mode, setMode] = useState<Mode>("editing");
  const [field, select] = useState("default");
  const [tabs, setTabs] = useState(() => pages(ydoc));
  const list = ydoc.getMap<string>("pages");
  useEffect(() => {
    const refresh = () => setTabs(pages(ydoc));
    list.observe(refresh);
    return () => list.unobserve(refresh);
  }, [list, ydoc]);
  const [open, toggle] = useState(false);
  const [history, versions] = useState<ChatDocVersion[]>();
  const page = tabs.find(([id]) => id === field)![1];
  function switchPage(id: string) {
    toggle(false);
    select(id);
  }
  const active = preview ? "viewing" : mode;
  const picker = (
    <Popover
      open={open}
      onOpenChange={(next) => {
        toggle(next);
        versions(undefined);
      }}
    >
      <PopoverTrigger
        className="doc-action"
        aria-label="文档分页与历史版本"
        title={page}
      >
        <Files />
        {tabs.length > 1 && <span className="truncate">{page}</span>}
        <ChevronDown className="doc-chevron" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-1 p-2">
        <PopoverTitle className="px-2 py-1 text-xs text-muted-foreground">
          {history ? "历史版本" : "文档分页"}
        </PopoverTitle>
        <div className="max-h-72 overflow-auto">
          {history ? (
            history.length ? (
              history.map((v) => (
                <Button
                  key={v.revision}
                  variant="ghost"
                  className="w-full justify-start"
                  onClick={() => {
                    toggle(false);
                    props.onPreview(v.revision);
                  }}
                >
                  {new Date(v.updatedAt).toLocaleString()} · v{v.revision}
                </Button>
              ))
            ) : (
              <p className="px-2 py-3 text-muted-foreground">暂无历史版本</p>
            )
          ) : (
            tabs.map(([id, name]) => (
              <Button
                variant="ghost"
                className="w-full justify-start"
                key={id}
                onClick={() => switchPage(id)}
              >
                <span className="truncate">{name}</span>
                {id === field && <Check className="ml-auto" />}
              </Button>
            ))
          )}
        </div>
        {!history && active === "editing" && (
          <>
            <form
              className="flex gap-1 border-t px-2 pt-2"
              onSubmit={(event) => {
                event.preventDefault();
                const value = new FormData(event.currentTarget)
                  .get("name")
                  ?.toString()
                  .trim();
                if (value) {
                  list.set(field, value);
                  toggle(false);
                }
              }}
            >
              <input
                key={field}
                aria-label="分页名称"
                name="name"
                className="min-w-0 flex-1"
                maxLength={80}
                defaultValue={page}
              />
              <Button size="sm" variant="secondary" type="submit">
                重命名
              </Button>
            </form>
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => {
                const id = crypto.randomUUID();
                list.set(id, "Tab " + (tabs.length + 1));
                switchPage(id);
              }}
            >
              <Plus />
              新建分页
            </Button>
          </>
        )}
        {!preview && !history && (
          <Button
            variant="ghost"
            className="justify-start"
            onClick={async () => {
              try {
                versions(await props.versions());
              } catch {
                toast.add({
                  type: "error",
                  title: "无法打开历史版本",
                  timeout: 6500,
                });
              }
            }}
          >
            <History />
            历史版本
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
  return (
    <Page
      key={field}
      {...props}
      field={field}
      picker={picker}
      mode={active}
      onMode={setMode}
    />
  );
}

function Page({
  ydoc,
  url,
  assistant,
  field,
  mode,
  onMode,
  picker,
  notify,
  saving,
  preview,
}: PageProps & {
  field: string;
  mode: Mode;
  onMode: (mode: Mode) => void;
  picker: React.ReactNode;
}) {
  const [editor, ready] = useState<Editor | null>(null);
  const title = useRef<OadTitleHandle>(null);
  const style = ydoc.getMap<string>("style");
  const font = useSyncExternalStore(
    (listener) => {
      style.observe(listener);
      return () => style.unobserve(listener);
    },
    () => style.get("font") ?? "sans",
  );
  const [anchor, comment] = useState<CommentAnchor | null>(null);
  const [threads, openThreads] = useState<string[]>([]);
  useEffect(() => {
    if (mode !== "editing" || !editor || !editor.isEmpty) return;
    if (!ydoc.getText("title").length && field === "default")
      title.current?.focus();
    else focusStart(editor);
  }, [editor]);
  async function upload(file: File) {
    if (fileKind(file.name) !== "image") throw new Error("仅支持上传图片");
    try {
      return await request<Uploaded>(url + "/images", {
        method: "POST",
        body: JSON.stringify(await importChatFile(file)),
      });
    } catch (e) {
      toast.add({
        type: "error",
        title: e instanceof Error ? e.message : "图片上传失败",
        timeout: 6500,
      });
      throw e;
    }
  }
  return (
    <div className="chat-doc" data-mode={mode}>
      <header className="chat-doc-header">
        {picker}
        <span className="doc-save" role="status">
          {saving ? "正在保存…" : ""}
        </span>
        {!preview && <ModeSwitcher mode={mode} onChange={onMode} />}
        <span className="doc-divider" />
        {!preview && (
          <Review
            editor={editor}
            ydoc={ydoc}
            field={field}
            mode={mode}
            url={url}
            assistant={assistant}
            anchor={anchor}
            onClearAnchor={() => comment(null)}
            openThreads={threads}
          />
        )}
        <Share ydoc={ydoc} notify={notify} />
      </header>
      <div className="chat-doc-body">
        <div className="doc-paper" data-font={font}>
          <OadTitle
            ref={title}
            ydoc={ydoc}
            readOnly={mode !== "editing"}
            placeholder="标题"
            onChange={(text) => {
              if (text.length <= CHAT_DOC_MAX_TITLE) return;
              const clipped = text
                .slice(0, CHAT_DOC_MAX_TITLE)
                .replace(/[\uD800-\uDBFF]$/, "");
              applyTitle(ydoc.getText("title"), clipped);
              notify(`标题最多 ${CHAT_DOC_MAX_TITLE} 字，超出部分已截去`);
            }}
            onEnter={() => {
              if (editor) focusStart(editor);
            }}
          />
          <OadEditor
            ydoc={ydoc}
            user={user}
            field={field}
            editable={mode !== "viewing"}
            onReady={ready}
            onComment={mode !== "viewing" ? comment : undefined}
            onOpenThreads={openThreads}
            onOpenSuggestion={({ id }) => openThreads([id])}
            media={{
              parseMarkdown: async (text) => markdownContent(text),
              upload: mode === "editing" ? upload : null,
            }}
          />
        </div>
      </div>
      {editor && (
        <BottomBar
          editor={editor}
          url={url}
          assistant={assistant}
          mode={mode}
          font={font}
          onFont={(value) => style.set("font", value)}
          onError={notify}
        />
      )}
    </div>
  );
}
