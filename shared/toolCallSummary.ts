// One-line, argument-derived summary shown after a tool call's display name in
// chat summaries. Raw arguments are allowed here; they are user-facing chat
// chrome, not model input or application logs.

const SUMMARY_LIMIT = 200;

// Preferred argument field per tool; the first non-empty string wins.
const SUMMARY_KEYS: Record<string, readonly string[]> = {
  create_plan: ["title"],
  update_plan: ["title"],
  set_plan_completion: ["id"],
  set_plan_state: ["id"],
  create_plan_tag: ["name"],
  set_recurring_cutoff: ["cutoffTime"],
  read_plan_board: ["keyword", "id"],
  read_history: ["keyword"],
  grep: ["pattern", "query"],
  read: ["path", "name"],
  ls: [],
  read_plans: [],
  read_quit_summary: [],
};

function firstLine(text: string) {
  const line = text.split(/\r?\n/, 1)[0]?.trim();
  if (!line) return undefined;
  return line.length > SUMMARY_LIMIT
    ? line.slice(0, SUMMARY_LIMIT - 1) + "…"
    : line;
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function runSkillSummary(args: Record<string, unknown>) {
  if (Array.isArray(args.commands)) {
    for (const command of args.commands) {
      if (!Array.isArray(command)) continue;
      const parts = command.filter(
        (part): part is string => typeof part === "string" && part !== "",
      );
      if (parts.length) return firstLine(parts.join(" "));
    }
  }
  const url = stringValue(args.webUrl);
  if (url) return firstLine(url);
  for (const key of ["outputs", "inputs", "files"] as const) {
    const list = args[key];
    if (!Array.isArray(list)) continue;
    const names = list.flatMap((item) => {
      if (typeof item === "string") return [item];
      if (item && typeof item === "object" && "name" in item) {
        const name = stringValue((item as { name?: unknown }).name);
        return name ? [name] : [];
      }
      return [];
    });
    if (names.length) return firstLine(names.join("、"));
  }
  return undefined;
}

function rescheduleSummary(args: Record<string, unknown>) {
  if (!Array.isArray(args.moves)) return undefined;
  const dates = [
    ...new Set(
      args.moves.flatMap((move) =>
        move && typeof move === "object"
          ? [stringValue((move as { date?: unknown }).date)].filter(Boolean)
          : [],
      ),
    ),
  ];
  return dates.length ? firstLine(dates.join("、")) : undefined;
}

export function toolCallSummary(
  toolName: string,
  argsRaw: string | undefined,
): string | undefined {
  if (!argsRaw) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(argsRaw);
  } catch {
    return firstLine(argsRaw);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return undefined;
  const args = parsed as Record<string, unknown>;
  if (toolName === "run_skill") return runSkillSummary(args);
  if (toolName === "propose_reschedule") return rescheduleSummary(args);
  if (toolName === "skill" || toolName === "load_skill") {
    const path = stringValue(args.path);
    return path && path !== "SKILL.md" ? firstLine(path) : undefined;
  }
  for (const key of SUMMARY_KEYS[toolName] ?? []) {
    const value = stringValue(args[key]);
    if (value) return firstLine(value);
  }
  for (const value of Object.values(args)) {
    const text = stringValue(value);
    if (text) return firstLine(text);
  }
  return undefined;
}
