import type { QuitState, QuitTriggerStat } from "../../shared/contracts";
import { quitProfileFromRow, type Row } from "./domain";

export type QuitSummary = Pick<
  QuitState,
  "profile" | "cravingCount" | "relapseCount" | "triggerStats"
>;

export async function loadQuitSummary(
  db: Pick<D1Database, "prepare">,
): Promise<QuitSummary> {
  const [profileRow, { results: statRows }] = await Promise.all([
    db.prepare("SELECT * FROM quit_profiles WHERE user_id=1").first<Row>(),
    db
      .prepare(
        "SELECT kind, trigger_tag, COUNT(*) AS count FROM quit_events WHERE user_id=1 GROUP BY kind, trigger_tag",
      )
      .all<Row>(),
  ]);

  let cravingCount = 0;
  let relapseEventsCount = 0;
  const triggerMap = new Map<string, QuitTriggerStat>();

  for (const row of statRows) {
    const count = Number(row.count || 0);
    const tag = String(row.trigger_tag || "").trim() || "未标注场景";
    const entry = triggerMap.get(tag) || {
      tag,
      cravingCount: 0,
      relapseCount: 0,
      totalCount: 0,
    };
    if (row.kind === "craving") {
      entry.cravingCount += count;
      cravingCount += count;
    } else if (row.kind === "relapse") {
      entry.relapseCount += count;
      relapseEventsCount += count;
    }
    entry.totalCount += count;
    triggerMap.set(tag, entry);
  }

  const profile = profileRow ? quitProfileFromRow(profileRow) : null;
  const triggerStats = [...triggerMap.values()].sort(
    (a, b) =>
      b.totalCount - a.totalCount || a.tag.localeCompare(b.tag, "zh-CN"),
  );
  return {
    profile,
    cravingCount,
    relapseCount: profile ? profile.relapseCount : relapseEventsCount,
    triggerStats,
  };
}
