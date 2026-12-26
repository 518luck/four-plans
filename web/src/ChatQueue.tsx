import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Check, ListOrdered, Paperclip, Pencil, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ChatRun, QueuedChatMessage } from "../../shared/chatRuns";
import type { UploadHost } from "./chatDock/upload";
import { chatQueue, type QueueInput } from "./chatRuns";
import { ApiError } from "./api";

export function useChatQueue(
  sessionId: string | undefined,
  runId: string | undefined,
  onResume: (run: ChatRun) => void,
  onError: (cause: unknown) => void,
) {
  const [queue, setQueue] = useState<{
    session: string;
    items: QueuedChatMessage[];
  }>();
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const revision = useRef(0);
  const report = useEffectEvent(onError);
  useEffect(() => {
    if (!sessionId) return;
    const api = chatQueue(sessionId);
    const refresh = () => {
      if (document.hidden) return;
      const request = ++revision.current;
      void api.list().then(
        (messages) => {
          if (request === revision.current)
            setQueue({ session: sessionId, items: messages });
        },
        (cause) => {
          if (request === revision.current) report(cause);
        },
      );
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      revision.current++;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [sessionId, runId, reload]);

  async function save(
    action: (
      api: ReturnType<typeof chatQueue>,
    ) => Promise<QueuedChatMessage[] | ChatRun>,
  ) {
    if (!sessionId || saving) return false;
    setSaving(true);
    try {
      const result = await action(chatQueue(sessionId));
      revision.current++;
      if (Array.isArray(result))
        setQueue({ session: sessionId, items: result });
      else onResume(result);
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && [404, 409].includes(cause.status))
        setReload((n) => n + 1);
      onError(cause);
      return false;
    } finally {
      setSaving(false);
    }
  }
  return {
    items: queue && queue.session === sessionId ? queue.items : [],
    saving,
    add: (input: QueueInput, host: UploadHost) =>
      save((api) => api.add(input, host)),
    edit: (message: QueuedChatMessage) => save((api) => api.edit(message)),
    remove: (id: string) => save((api) => api.remove(id)),
    resume: () => save((api) => api.resume()),
  };
}

export function ChatQueue({
  queue,
  running,
  disabled,
}: {
  queue: ReturnType<typeof useChatQueue>;
  running: boolean;
  disabled: boolean;
}) {
  const [edit, setEdit] = useState<QueuedChatMessage>();
  if (!queue.items.length) return null;
  return (
    <section
      aria-label="消息队列"
      className="mb-2 rounded-2xl bg-muted px-3 py-1.5"
    >
      <div className="flex min-h-6 items-center gap-1.5 text-xs text-muted-foreground">
        <ListOrdered className="size-4" />
        <span role="status">
          {queue.items.length} 条待发送 ·{" "}
          {running ? "回复后依次发送" : "已暂停"}
        </span>
        {!running && (
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto text-foreground"
            disabled={disabled}
            onClick={() => void queue.resume()}
          >
            <Play />
            继续发送
          </Button>
        )}
      </div>
      <ol className="max-h-[min(24dvh,10rem)] overflow-y-auto overscroll-contain">
        {queue.items.map((item, index) => {
          const editing = edit && edit.id === item.id;
          const names = item.fileNames?.join("、");
          const empty = !names && !edit?.content.trim();
          const saveLabel = editing ? "保存修改" : "编辑待发消息";
          const removeLabel = editing ? "取消编辑" : "移除待发消息";
          async function saveEdit() {
            if (!edit || disabled || empty) return;
            if (await queue.edit({ ...edit, content: edit.content.trim() }))
              setEdit(undefined);
          }
          return (
            <li key={item.id} className="flex items-center gap-1 text-sm">
              <span className="w-5 shrink-0 text-center text-xs tabular-nums text-muted-foreground">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                {editing ? (
                  <Textarea
                    autoFocus
                    aria-label="待发消息"
                    className="my-1 max-h-24 min-h-8 bg-card py-1"
                    rows={1}
                    value={edit.content}
                    readOnly={disabled}
                    onChange={(event) =>
                      setEdit({ ...item, content: event.target.value })
                    }
                    onKeyDown={(event) => {
                      if (
                        event.nativeEvent.isComposing ||
                        event.keyCode === 229
                      )
                        return;
                      if (event.key === "Escape") setEdit(undefined);
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void saveEdit();
                      }
                    }}
                  />
                ) : (
                  <span className="block truncate" title={item.content}>
                    {item.content}
                  </span>
                )}
                {names && (
                  <span
                    className="flex items-center gap-1 text-xs text-muted-foreground"
                    title={names}
                  >
                    <Paperclip className="size-3 shrink-0" />
                    <span className="truncate">{names}</span>
                  </span>
                )}
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={saveLabel}
                title={saveLabel}
                disabled={disabled || (editing && empty)}
                onClick={() => (editing ? void saveEdit() : setEdit(item))}
              >
                {editing ? <Check /> : <Pencil />}
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={removeLabel}
                title={removeLabel}
                disabled={disabled}
                onClick={() =>
                  editing ? setEdit(undefined) : void queue.remove(item.id)
                }
              >
                <X />
              </Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
