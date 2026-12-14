import { Pencil, Plus } from "lucide-react";
import type { HealthRecord } from "../../shared/health";
import { healthSections } from "./SidebarQuickRail";
import bodyImage from "./assets/health-body.webp";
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
      <img className="health-figure" src={bodyImage} alt="" />
      {healthSections.map(([, name, Icon], groupIndex) => {
        const kinds = healthGroups[name];
        return (
          <section key={name} data-group={name} aria-label={name}>
            <h2>
              <Icon size={19} aria-hidden="true" />
              {name}
            </h2>
            {kinds.map((kind, index) => {
              const summary = dailySummary(items, kind);
              const edit = kind === "sleep" && summary !== undefined;
              const Action = edit ? Pencil : Plus;
              const label = healthLabels[kind];
              return (
                <button
                  type="button"
                  className="health-dimension"
                  key={kind}
                  aria-label={(edit ? "编辑" : "记录") + label}
                  aria-description={summary ?? "未记录"}
                  onClick={() => onRecord(kind)}
                >
                  <strong>{label}</strong>
                  <span className="health-indicator">
                    <span
                      className="health-energy"
                      aria-hidden="true"
                      data-recorded={summary !== undefined}
                      style={{
                        animationDelay: `-${groupIndex + index * 1.5}s`,
                      }}
                    />
                    {summary && <span className="health-value">{summary}</span>}
                  </span>
                  <Action size={15} aria-hidden="true" />
                </button>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
