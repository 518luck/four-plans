import {
  Brain,
  ChevronRight,
  HeartPulse,
  Pencil,
  Plus,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import bodyImage from "./assets/health-body.webp";
import { healthGroups, healthLabels, type HealthKind } from "./health";

const icons: Record<string, LucideIcon> = {
  身体健康: HeartPulse,
  心理健康: Brain,
  社会健康: Users,
  生活保障: ShieldCheck,
};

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
  hasSleep,
  onGroup,
  onRecord,
}: {
  hasSleep: boolean;
  onGroup: (name: string) => void;
  onRecord: (kind: HealthKind) => void;
}) {
  return (
    <div className="health-map">
      <div className="health-figure" aria-hidden="true">
        <svg viewBox="0 0 400 460" preserveAspectRatio="none" fill="none">
          <g stroke="currentColor">
            <circle
              cx="200"
              cy="220"
              r="185"
              opacity=".2"
              strokeDasharray="2 6"
            />
            <circle cx="200" cy="220" r="165" opacity=".22" />
            <circle cx="200" cy="220" r="128" opacity=".13" />
            <ellipse cx="200" cy="438" rx="94" ry="12" opacity=".24" />
            <ellipse cx="200" cy="438" rx="69" ry="8" opacity=".36" />
          </g>
        </svg>
        <img src={bodyImage} alt="" />
      </div>
      {Object.entries(healthGroups).map(([name, kinds]) => {
        const Icon = icons[name];
        return (
          <section key={name} data-group={name} aria-label={name}>
            <h3>
              <button
                type="button"
                aria-label={"查看" + name + "记录"}
                onClick={() => onGroup(name)}
              >
                <Icon size={22} aria-hidden="true" />
                {name}
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </h3>
            {kinds.map((kind) => {
              const edit = kind === "sleep" && hasSleep;
              const Action = edit ? Pencil : Plus;
              const label = healthLabels[kind];
              return (
                <button
                  type="button"
                  className="health-dimension"
                  key={kind}
                  aria-label={(edit ? "编辑" : "记录") + label}
                  aria-description={prompts[kind]}
                  onClick={() => onRecord(kind)}
                >
                  <strong>{label}</strong>
                  <span>{prompts[kind]}</span>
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
