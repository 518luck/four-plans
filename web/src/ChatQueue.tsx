import { useEffect, useState } from "react";
import { Check, ListOrdered, Paperclip, Pencil, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ChatRun, QueuedChatMessage } from "../../shared/chatRuns";
import type { UploadHost } from "./chatDock/upload";
import { chatQueue, type QueueInput } from "./chatRuns";
import { watchClient, watchSession } from "./chatPlugins/observe";
import { queueItems } from "../../shared/chatRuns";

export function useChatQueue(
  sessionId: string | undefined,
  host: UploadHost,
  runId: string | undefined,
  onResume: (run: ChatRun) => void,
  onError: (cause: unknown) => void,
) {
  const [queue, setQueue] = useState<{
    session: string;
    items: QueuedChatMessage[];
  }>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!sessionId) return;
    const id = sessionId;
    return watchClient(host, (ctx) =>
      watchSession(ctx, sessionId, ({ session }) => {
        const inbox = session.projections.faceOf("inbox");
        function sync() {
          const value = inbox.getSnapshot() as
            { "next-turn"?: Parameters<typeof queueItems>[0] } | undefined;
          setQueue({
            session: id,
            items: queueItems(value?.["next-turn"] ?? [], id),
          });
        }
        const off = inbox.subscribe(sync);
        sync();
        return off;
      }),
    );
  }, [host, sessionId]);

  async function save(
    action: (
      api: ReturnType<typeof chatQueue>,
    ) => Promise<QueuedChatMessage[] | ChatRun>,
  ) {
    if (!sessionId || saving) return false;
    setSaving(true);
    try {
      const result = await action(chatQueue(sessionId));
      if (!Array.isArray(result)) onResume(result);
      return true;
    } catch (cause) {
      onError(cause);
      return false;
    } finally {
      setSaving(false);
    }
  }
  return {
    items:
      queue && queue.session === sessionId
        ? queue.items.filter((item) => item.id !== runId)
        : [],
    saving,
    add: (input: QueueInput) => save((api) => api.add(input, host)),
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
