import type { TraceRun } from "./trajectory";

export type OverviewPage = {
  turnIds: string[];
  runs: ReturnType<typeof overviewRun>[];
  outputs: { messageId: string; name: string }[];
  nextCursor: string | null;
};

// Both live frames and stored traces use this projection. Never ship prompts,
// thoughts, tool schemas or complete file bodies just to render the sidebar.
export function overviewRun(run: TraceRun) {
  const reads: string[] = [];
  let count = 0,
    settled = 0;
  const inputs: { messageId: string; name: string }[] = [];
  const { links, link, collect } = webReferences();
  for (const entry of run.records) {
    if (entry.kind !== "tool" && entry.kind !== "subtool") continue;
    if (entry.kind === "tool") {
      count++;
      if (entry.state !== "running") settled++;
    }
    if (entry.state !== "complete" || !entry.toolName) continue;
    const tool = entry.toolName;
    if (
      [
        "read_history",
        "read_plans",
        "read_plan_board",
        "read_quit_summary",
      ].includes(tool)
    )
      reads.push(tool);
    let args;
    try {
      args = JSON.parse(entry.args || "{}");
    } catch {
      /* keep processing tool results */
    }
    if ((tool === "read" || tool === "grep") && typeof args?.path === "string")
      reads.push(args.path);
    for (const source of entry.links ?? []) link(source.url, source.title);
    if (tool === "run_skill") {
      if (!entry.links) link(args?.webUrl);
      inputs.push(...(entry.inputs ?? []));
    }
    if (!isWebTool(tool)) continue;
    link(args?.url);
    if (Array.isArray(args?.urls)) for (const url of args.urls) link(url);
    try {
      collect(JSON.parse(entry.text));
    } catch {
      for (const hit of entry.text.matchAll(
        /(?:^|\n)(?:URL|链接|来源)[:：]\s*(https?:\/\/[^\s<>]+)/gi,
      ))
        link(hit[1]);
    }
  }
  const user = run.records.find((r) => r.kind === "user");
  const label = user?.text.split("\n", 1)[0].slice(0, 100) || "生成回复";
  return {
    id: run.id,
    state: run.state,
    links,
    inputs,
    reads,
    count,
    settled,
    label,
    created: run.state === "complete" ? user?.created : undefined,
  };
}

export const isWebTool = (name: string) =>
  /(search|browse|fetch|web|crawl|url|extract)/i.test(name);
export function webReferences() {
  const links: { url: string; title?: string }[] = [];
  function link(raw: unknown, title?: unknown) {
    if (typeof raw !== "string") return;
    try {
      const url = new URL(raw);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        return;
      url.hash = "";
      const label = (typeof title === "string" && title.trim()) || url.hostname;
      const existing = links.find((item) => item.url === url.href);
      if (!existing) links.push({ url: url.href, title: label });
      else if (existing.title === url.hostname) existing.title = label;
    } catch {
      /* tool output may be free text */
    }
  }

  function collect(data: unknown) {
    if (!data || typeof data !== "object") return;
    const groups = [
      Array.isArray(data) ? data : [data],
      "results" in data && data.results,
      "data" in data && data.data,
    ];
    for (const hits of groups) {
      if (!Array.isArray(hits)) continue;
      for (const hit of hits) link(hit?.url ?? hit?.link, hit?.title);
    }
  }
  return { links, link, collect };
}
