import { useId } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import SavingsFlowIcon from "./SavingsFlowIcon";

function CalendarIcon() {
  const id = useId();
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.7" y2="1">
          <stop stopColor="#bfceff" />
          <stop offset="1" stopColor="#8189ea" />
        </linearGradient>
      </defs>
      <rect x="5" y="8" width="38" height="34" rx="7" fill={`url(#${id})`} />
      <path d="M5 18v-3q0-7 7-7h24q7 0 7 7v3z" fill="#6369c9" />
      <path
        d="M15 6v6M33 6v6"
        stroke="#dfe5ff"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M15 29l6 5 11-11"
        fill="none"
        stroke="white"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const labels = {
  rules: ["固定开支", "添加固定开支", "房租、通勤等定期开支，到期后确认入账。"],
  assets: ["我的存款", "添加存款", "记录固定积蓄和灵活存款，查看存款总额。"],
  loans: ["我的贷款", "添加贷款", "按平台查看月供、还款日和剩余待还金额。"],
};

export default function SavingsAccountHeader({
  kind,
  empty,
  onAdd,
}: {
  kind: keyof typeof labels;
  empty: boolean;
  onAdd: () => void;
}) {
  const [title, action, hint] = labels[kind];
  return (
    <header className="account-heading">
      {kind === "rules" ? (
        <CalendarIcon />
      ) : (
        <SavingsFlowIcon income={kind === "assets"} />
      )}
      <h2 className="savings-section-title">{title}</h2>
      <Button variant="outline" size="sm" aria-label={action} onClick={onAdd}>
        <Plus data-icon="inline-start" />
        添加
      </Button>
      {empty && <p>{hint}</p>}
    </header>
  );
}
