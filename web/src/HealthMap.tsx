import { Check, Plus } from "lucide-react";
import type { HealthRecord } from "../../shared/health";
import { healthSections } from "./SidebarQuickRail";
import {
  dailySummary,
  healthGroups,
  healthLabels,
  type HealthKind,
} from "./health";

export default function HealthMap({
  items,
  onRecord,
}: {
  items: HealthRecord[];
  onRecord: (kind: HealthKind) => void;
}) {
  return (
    <div className="health-map">
      {healthSections.map(([, name]) => {
        const rows = healthGroups[name].map((kind) => ({
          kind,
          summary: dailySummary(items, kind),
        }));
        const count = rows.filter((row) => row.summary !== undefined).length;
        return (
          <section key={name} data-group={name} aria-label={name}>
            <div className="health-sketch">
              <h2>{name}</h2>
              <span>已记录 {count} 项</span>
            </div>
            {rows.map(({ kind, summary }) => {
              const recorded = summary !== undefined;
              const Action = recorded ? Check : Plus;
              const label = healthLabels[kind];
              return (
                <button
                  type="button"
                  className="health-dimension"
                  key={kind}
                  aria-label={
                    (kind === "sleep" && recorded ? "编辑" : "记录") + label
                  }
                  aria-description={summary ?? "未记录"}
                  onClick={() => onRecord(kind)}
                >
                  {label}
                  <span>{summary}</span>
                  <Action size={16} aria-hidden="true" />
                </button>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
