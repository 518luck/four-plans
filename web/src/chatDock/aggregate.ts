import type { AiChatMessage } from "../../../shared/contracts";
import type { OverviewPage } from "../../../shared/chatOverview";
import { replyFiles } from "../chatFiles/artifacts.ts";

const readTools: Record<string, string> = {
  read_history: "历史检索",
  read_plans: "近期计划",
  read_plan_board: "计划总览",
  read_quit_summary: "戒烟记录",
};
export function summarize(
  messages: readonly AiChatMessage[],
  runs: OverviewPage["runs"],
  deliveries: OverviewPage["outputs"],
) {
  const outputs = new Map<
    string,
    { url: string; preview?: ReturnType<typeof replyFiles>[number] }[]
  >();
  const attachments = new Map<
    string,
    {
      message: string;
      file: NonNullable<AiChatMessage["attachments"]>[number];
      read?: string;
    }
  >();
  const changes: { message: string; label: string }[] = [];
  const sources = new Map<
    string,
    { run: string; label: string; url?: string; message?: string }
  >();
  const previews = new Map(
    messages.flatMap(replyFiles).map((file) => [file.url, file]),
  );
  for (const { name, messageId } of deliveries) {
    const url =
      "/api/chat/artifacts/" + messageId + "/" + encodeURIComponent(name);
    const versions = outputs.get(name) ?? [];
    if (!versions.some((v) => v.url === url))
      versions.unshift({ url, preview: previews.get(url) });
    outputs.set(name, versions);
  }
  for (const message of messages) {
    if (message.role === "user") {
      for (const file of message.attachments ?? [])
        attachments.set(file.path, { message: message.id, file });
      continue;
    }
    const proposal = message.proposal;
    if (proposal?.state === "applied") {
      if (proposal.kind === "board") {
        for (const change of proposal.changes)
          changes.push({
            message: message.id,
            label:
              { edit: "修改", trash: "移入回收站", shelve: "搁置" }[
                change.action
              ] +
              " · " +
              change.title,
          });
        if (proposal.cutoff)
          changes.push({
            message: message.id,
            label: "更新打卡截止时间 · " + proposal.cutoff.to,
          });
      } else
        for (const move of proposal.moves)
          changes.push({ message: message.id, label: "改期 · " + move.title });
    }
  }
  for (const run of runs) {
    if (run.created?.plan)
      changes.push({
        message: run.id,
        label: "新建计划 · " + run.created.plan,
      });
    if (run.created?.tag)
      changes.push({ message: run.id, label: "新建标签 · " + run.created.tag });
    for (const item of run.inputs) {
      sources.set(item.messageId + "/" + item.name, {
        run: run.id,
        label: item.name,
        message: item.messageId,
      });
    }
    for (const key of run.reads) {
      const item = attachments.get(key);
      if (item) item.read = run.id;
      if (Object.hasOwn(readTools, key))
        sources.set(key, { run: run.id, label: readTools[key] });
    }
    for (const { url, title } of run.links) {
      const saved = sources.get(url);
      if (!saved) sources.set(url, { run: run.id, label: title || url, url });
      else if (title && saved.label === new URL(url).hostname)
        saved.label = title;
    }
  }
  return { outputs, attachments, changes, sources };
}
