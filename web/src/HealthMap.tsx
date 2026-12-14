import { ChevronRight, Pencil, Plus } from "lucide-react";
import type { HealthRecord } from "../../shared/health";
import { healthSections, type HealthView } from "./SidebarQuickRail";
import bodyImage from "./assets/health-body.webp";
import {
  dailySummary,
  healthGroups,
  healthLabels,
  type HealthKind,
} from "./health";

const prompts = {
  sleep: "定时起床，睡足觉",
  meal: "食物多样，主动补水",
  exercise: "散步、骑车或游泳",
  body: "留意精力和体重变化",
  mood: "觉察并表达当下感受",
  stress: "忙碌时也留时间放松",
  growth: "设小目标，回顾进步",
  relationship: "常和亲友聊聊近况",
  connection: "参加社群，彼此支持",
  habit: "久坐后起身，望远处",
  environment: "开窗通风，减少噪声",
  prevention: "按需体检，及时复查",
} satisfies Record<Exclude<HealthKind, "water">, string>;

export default function HealthMap({
  items,
  onGroup,
  onRecord,
}: {
  items: HealthRecord[];
  onGroup: (view: HealthView) => void;
  onRecord: (kind: HealthKind) => void;
}) {
  return (
    <div className="health-map">
      <img className="health-figure" src={bodyImage} alt="" />
      {healthSections.map(([view, name, Icon]) => {
        const kinds = healthGroups[name];
        return (
          <section key={name} data-group={name} aria-label={name}>
            <h2>
              <button
                type="button"
                aria-label={"查看" + name + "记录"}
                onClick={() => onGroup(view)}
              >
                <Icon size={19} aria-hidden="true" />
                {name}
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </h2>
            {kinds.map((kind) => {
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
                  aria-description={summary ?? prompts[kind]}
                  onClick={() => onRecord(kind)}
                >
                  <strong>{label}</strong>
                  <span className={summary ? "health-value" : undefined}>
                    {summary ?? prompts[kind]}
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
