// OAA v0.8.0 packages/editor/src/comments/CommentsPanel.tsx uses exactly
// these five client methods. Keep its original UI, anchors and data shapes.
// In Four Plans the document's Y.Map replaces OAA's comments HTTP service.
import {
  createClient,
  type Comment,
  type OadClient,
  type Person,
  type Thread,
} from "@open-agent-artifacts/client/core";
import type * as Y from "yjs";
import { owner } from "./reviewSuggestions";

function message(thread_id: string, body: string, author: Person): Comment {
  return {
    id: crypto.randomUUID(),
    thread_id,
    author,
    body,
    created_at: Date.now(),
  };
}

export function appendReply(
  store: Y.Map<Thread>,
  id: string,
  body: string,
  author: Person,
) {
  const thread = store.get(id)!;
  const reply = message(id, body, author);
  store.set(id, { ...thread, comments: [...thread.comments, reply] });
  return reply;
}

export function commentClient(
  store: Y.Map<Thread>,
  notify: (c: Comment) => void,
) {
  function change(id: string, patch: Partial<Comment>) {
    const thread = [...store.values()].find((t) =>
      t.comments.some((c) => c.id === id),
    )!;
    const next = { ...thread.comments.find((c) => c.id === id)!, ...patch };
    const comments = thread.comments.map((c) => (c.id === id ? next : c));
    if (comments.every((c) => c.deleted_at)) store.delete(thread.id);
    else store.set(thread.id, { ...thread, comments });
    return next;
  }

  const comments: Pick<
    OadClient,
    "createThread" | "reply" | "resolveThread" | "editComment" | "deleteComment"
  > = {
    async createThread(page_id, { anchor, body }) {
      const id = crypto.randomUUID();
      const first = message(id, body, owner);
      const thread = {
        id,
        page_id,
        anchor,
        comments: [first],
        created_at: first.created_at,
        created_by: owner,
      };
      store.set(id, thread);
      notify(first);
      return thread;
    },
    async reply(id, { body }) {
      const reply = appendReply(store, id, body, owner);
      notify(reply);
      return reply;
    },
    async resolveThread(id, resolved) {
      const thread = {
        ...store.get(id)!,
        resolved_at: resolved ? Date.now() : null,
        resolved_by: resolved ? owner : null,
      };
      store.set(id, thread);
      return thread;
    },
    async editComment(id, body) {
      return change(id, { body, edited_at: Date.now() });
    },
    async deleteComment(id) {
      change(id, { body: "", deleted_at: Date.now() });
      return undefined;
    },
  };
  return Object.assign(createClient(), comments);
}
