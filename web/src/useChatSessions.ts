import type { AiChatSessionDetail } from "../../shared/contracts";
import type { UploadHost } from "./chatDock/upload";
import { mergeChatSessions, useChatHistory } from "./useChatHistory";
import { useChatRuns } from "./useChatRuns";

export function useChatSessions(
  onUnauthorized: () => void,
  host: UploadHost,
  enabled: boolean,
) {
  const history = useChatHistory("chat", onUnauthorized);
  const jobs = useChatRuns(onUnauthorized, host, enabled);
  const activeJobs = new Map(jobs.runs.map((job) => [job.session.id, job]));
  const term = history.query.trim();
  const pending = history.settledTerm !== term;

  // Pinning does not advance updatedAt. A delayed run snapshot can add an
  // unread badge, but its summary only wins if it contains a newer turn.
  function session(id: string) {
    const saved = history.byId.get(id);
    const snapshot = activeJobs.get(id)?.session;
    if (!saved) return snapshot;
    return snapshot && snapshot.updatedAt > saved.updatedAt ? snapshot : saved;
  }

  const sessions = pending
    ? []
    : term
      ? history.sessions.map(({ id, match }) => ({ ...session(id)!, match }))
      : mergeChatSessions(
          jobs.runs.map((job) => session(job.session.id)!),
          history.sessions,
        ).sort(
          (a, b) =>
            Number(activeJobs.get(b.id)?.state === "running") -
            Number(activeJobs.get(a.id)?.state === "running"),
        );

  return {
    ...history,
    jobs,
    activeJobs,
    pending,
    searching: Boolean(term),
    sessions,
    session,
    load({ session, messages }: AiChatSessionDetail) {
      history.save(session);
      return { id: session.id, messages };
    },
    remove(id: string) {
      history.remove(id);
      jobs.remove(id);
    },
  };
}
