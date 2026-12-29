import { input, cookieToken } from "../auth";
import type { ChatHost } from "../chatHost";
import { queueItems } from "../../../shared/chatRuns";
import { admit } from "./reply";
import { findSession } from "../aiChat";
import { HttpError, text } from "../domain";
import { requireLlmProvider } from "../llm";
import { chatUpload } from "./originals";
import type { Agent } from "@deepseek-ai/dsh-agent";
import { SessionId } from "@deepseek-ai/dsh-session";
import { appendQueue, editQueue, readQueue, queuedInput } from "./queue";

export async function changeQueue(
  account: ChatHost,
  request: Request,
  session: string,
  item?: string,
) {
  const missing = () => new HttpError(404, "待发消息不存在", "not_found");
  const { method } = request;
  if (account.branches.child(session)) throw missing();
  const resume = method === "POST" && item === "resume";
  if (method !== "POST" && !(method === "DELETE" && item)) throw missing();
  const latest = account.receipts.latest(session);
  if (!latest) throw missing();
  const host = await account.sessions();
  if (resume) {
    // Admission precedes the first step, when DSH claims the selected input.
    const messages = (await readQueue(host.ctx, session)).filter(
      (m) => m.id !== latest.id,
    );
    const next = messages[0] && queuedInput(messages[0], session);
    if (!next) throw missing();
    return admit(account, next, cookieToken(request));
  }
  if (item === latest.id)
    throw new HttpError(409, "消息已不在队列中", "queue_changed");
  const update = async (agent: Agent) => {
    if (item) {
      const body = method === "POST" ? await input(request, ["content"]) : null;
      await editQueue(host.ctx, agent, item, body);
    } else {
      const upload = await chatUpload(request, ["providerId", "model"]);
      const { requestId: id, providerId, model } = upload.body;
      if (typeof id === "string" && (await account.receipts.accepted(id)))
        throw new HttpError(409, "此请求已受理", "run_active");
      const db = account.db;
      const selection =
        providerId === undefined && model === undefined
          ? await findSession(db, session)
          : { providerId: text(providerId).trim(), model: text(model).trim() };
      if (!selection) throw missing();
      const provider = await requireLlmProvider(db, selection);
      await appendQueue(host, agent, upload, provider, selection.model);
    }
    await host.ctx.sessions.flush(agent.session);
    if (item && method === "DELETE") {
      host.uploads.io.removeQueue(session, item);
    }
    return queueItems(agent.inbox.nextTurn, session).filter(
      (m) => m.id !== latest.id,
    );
  };
  const agent = host.ctx.agents.get(SessionId(session));
  const live = account.writers.get(session);
  if (live && latest.state === "running" && agent) {
    const write = update(agent);
    live.queueWrites.add(write);
    try {
      return await write;
    } finally {
      live.queueWrites.delete(write);
    }
  }
  // An idle queue is parked after a stop or error. Only "resume" can wake it.
  account.reserve(session);
  try {
    const summary = await findSession(account.env.DB, session);
    if (!summary) throw missing();
    const open = await host.openSession(summary);
    try {
      if (!open.agent.inbox.nextTurn.length)
        throw new HttpError(409, "当前回复已结束，请直接发送", "queue_changed");
      return await update(open.agent);
    } finally {
      await open.close();
    }
  } finally {
    account.writers.delete(session);
  }
}
