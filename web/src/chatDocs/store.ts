import * as Y from "yjs";
import { createSnapshotStore } from "@deepseek-ai/dsh-client-store";
import type { ChatDoc } from "../../../shared/chatDocs";
import { errorFields, logger } from "../../../shared/logger.ts";
import { request, ApiError } from "../api";
import { prepareMarkdown } from "./markdown";

export class DocOpenError extends Error {
  stage: "wasm_init_failed" | "decode_failed";
  constructor(
    stage: DocOpenError["stage"],
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "DocOpenError";
    this.stage = stage;
  }
}

export function snapshot(ydoc: Y.Doc) {
  const bytes = Y.encodeStateAsUpdate(ydoc);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { title: ydoc.getText("title").toString(), data: btoa(binary) };
}

export function decodeDoc(data: string) {
  const ydoc = new Y.Doc();
  Y.applyUpdate(
    ydoc,
    Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
  );
  return ydoc;
}

export async function createDoc(url: string) {
  const ydoc = new Y.Doc();
  const body = JSON.stringify(snapshot(ydoc));
  ydoc.destroy();
  return request<ChatDoc>(url, { method: "POST", body });
}

type Status = {
  ydoc: Y.Doc;
  revision: number;
  updatedAt: string;
  id: string;
  saving: boolean;
  replacing: boolean;
  error?: string;
  conflict?: boolean;
};

// DockKit can show one document in two panes, or remount it during a save.
// Both views share one live Y.Doc, revision and outstanding write.
const opened = new Map<string, ReturnType<typeof openDoc>>();
function openDoc(url: string) {
  return Promise.all([
    request<ChatDoc>(url),
    prepareMarkdown().catch((error) => {
      throw new DocOpenError("wasm_init_failed", "文档编辑器初始化失败", {
        cause: error,
      });
    }),
  ]).then(([doc]) => {
    try {
      return documentStore(url, doc);
    } catch (error) {
      throw new DocOpenError("decode_failed", "文档数据解析失败", {
        cause: error,
      });
    }
  });
}

export function acquire(url: string) {
  const pending = opened.get(url) ?? openDoc(url);
  opened.set(url, pending);
  return pending.then(
    (store) => {
      store.retain();
      return store;
    },
    (error) => {
      if (opened.get(url) === pending) opened.delete(url);
      throw error;
    },
  );
}

export function documentStore(url: string, doc: ChatDoc) {
  let refs = 0,
    dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const { id, revision, updatedAt } = doc;
  const state = createSnapshotStore<Status>({
    id,
    revision,
    updatedAt,
    ydoc: decodeDoc(doc.data),
    saving: false,
    replacing: false,
  });
  const { getSnapshot: get, set } = state;
  let writing: Promise<void> | undefined;
  function changed() {
    dirty = true;
    clearTimeout(timer);
    if (!get().conflict) timer = setTimeout(flush, 750);
  }
  function warn(event: BeforeUnloadEvent) {
    if (!dirty && !writing && !get().replacing) return;
    event.preventDefault();
    event.returnValue = true;
  }
  function hide() {
    if (document.hidden) void flush();
  }
  get().ydoc.on("update", changed);
  window.addEventListener("beforeunload", warn);
  document.addEventListener("visibilitychange", hide);
  function dispose() {
    if (refs || writing || dirty || get().replacing) return;
    clearTimeout(timer);
    get().ydoc.off("update", changed);
    get().ydoc.destroy();
    window.removeEventListener("beforeunload", warn);
    document.removeEventListener("visibilitychange", hide);
    opened.delete(url);
  }
  async function write() {
    while (dirty) {
      dirty = false;
      const { revision, ydoc } = get();
      set({ ...get(), saving: true, error: undefined });
      try {
        const saved = await request<ChatDoc>(url, {
          method: "PUT",
          body: JSON.stringify({ ...snapshot(ydoc), revision }),
        });
        set({
          ...get(),
          revision: saved.revision,
          updatedAt: saved.updatedAt,
          saving: false,
        });
      } catch (error) {
        if (!(error instanceof ApiError))
          logger.warn({
            event: "chat.doc_save_failed",
            ...errorFields(error, [get().ydoc.getText("title").toString()]),
          });
        dirty = true;
        clearTimeout(timer);
        set({
          ...get(),
          saving: false,
          conflict: error instanceof ApiError && error.status === 409,
          error:
            error instanceof ApiError ? error.message : "无法保存文档，请重试",
        });
        break;
      }
    }
  }
  function flush() {
    clearTimeout(timer);
    if (writing) return writing;
    if (!dirty || get().conflict) return Promise.resolve();
    writing = write().finally(() => {
      writing = undefined;
      dispose();
    });
    return writing;
  }
  // Replacing the entire Y.Doc must pause editing in every pane and keep
  // the store alive if DockKit unmounts the last one during the request.
  async function replacing<T>(action: () => Promise<T>) {
    if (get().replacing) throw new Error("文档正在更新，请稍后再试");
    set({ ...get(), replacing: true });
    try {
      return await action();
    } finally {
      set({ ...get(), replacing: false });
      dispose();
    }
  }
  function replace(next: ChatDoc) {
    const ydoc = decodeDoc(next.data);
    const previous = get().ydoc;
    previous.off("update", changed);
    dirty = false;
    ydoc.on("update", changed);
    set({
      ydoc,
      id,
      revision: next.revision,
      updatedAt: next.updatedAt,
      saving: false,
      replacing: true,
    });
    previous.destroy();
  }
  return {
    ...state,
    flush,
    retain() {
      refs++;
    },
    release() {
      refs--;
      void flush();
      dispose();
    },
    restore(version: ChatDoc) {
      return replacing(async () => {
        await flush();
        if (dirty) throw new Error("请先保存当前修改");
        const { revision } = get();
        const { title, data } = version;
        const saved = await request<ChatDoc>(url, {
          method: "PUT",
          body: JSON.stringify({ title, data, revision }),
        });
        replace(saved);
      });
    },
    saveCopy() {
      return replacing(async () => {
        // A failed read must not leave behind a duplicate on retry.
        const latest = await request<ChatDoc>(url);
        const copy = await request<ChatDoc>(
          url.slice(0, url.lastIndexOf("/")),
          {
            method: "POST",
            body: JSON.stringify(snapshot(get().ydoc)),
          },
        );
        replace(latest);
        return copy;
      });
    },
  };
}
export type DocumentStore = ReturnType<typeof documentStore>;
