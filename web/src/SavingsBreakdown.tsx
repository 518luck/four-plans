import { AnimatedShare } from "./SavingsNumbers";
import { lazy, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SavingsEntry } from "../../shared/contracts";
import SavingsFlowIcon from "./SavingsFlowIcon";
import { CategoryIcon } from "./SavingsQuickEntry";
import { DeferredSection } from "./LazySection";
import {
  categoryRanking,
  money,
  type CategoryMetric,
  type MonthSummary,
} from "./savings";

const SavingsDonut = lazy(() => import("./SavingsDonut"));
const palettes = {
  expense: [
    "#ff986d",
    "#8f9fff",
    "#f3c361",
    "#59c4bb",
    "#d88ede",
    "#69b7eb",
    "#a9c777",
    "#ea809c",
    "#9f88d1",
    "#c7a280",
    "#8296a6",
    "#ff736b",
  ],
  income: [
    "#73dfbd",
    "#66aafa",
    "#b193fc",
    "#efc16e",
    "#f58f9e",
    "#79989d",
    "#20b5ac",
  ],
};
type Props = {
  summary: MonthSummary;
  metric: CategoryMetric;
  onPick: (category: SavingsEntry["category"]) => void;
};

function CategoryChart({
  kind,
  metric,
  summary,
  onPick,
}: Props & { kind: "expense" | "income" }) {
  const [expanded, setExpanded] = useState(false);
  const [hover, setHover] = useState<number>();
  const [highlight, setHighlight] = useState<number>();
  const income = kind === "income";
  const label = income ? "收入来源" : "支出构成";
  const categories = income
    ? summary.incomeCategories
    : summary.expenseCategories;
  const rows = useMemo(
    () => categoryRanking(categories, metric),
    [categories, metric],
  );
  const countMode = metric === "count";
  const total = countMode
    ? rows.reduce((sum, row) => sum + row.count, 0) + " 笔"
    : money(summary[kind]);
  const colors = palettes[kind];
  const active = hover ?? highlight;
  const current = rows[active ?? 0] ?? rows[0];
  const single = rows.length === 1;
  const compact =
    summary.expenseCategories.length <= 1 &&
    summary.incomeCategories.length <= 1;
  const limit = 4;

  return (
    <section
      data-kind={kind}
      data-compact={compact}
      className="ledger-chart"
      aria-label={label}
    >
      <header>
        <SavingsFlowIcon income={income} />
        <h3>{label}</h3>
        <strong>{total}</strong>
        {rows.length > limit && (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "收起" : `全部 ${rows.length} 类`}
            <ChevronDown data-icon="inline-end" />
          </Button>
        )}
      </header>
      {current ? (
        <div className="ledger-chart-body">
          <div className="ledger-donut">
            <DeferredSection
              fallback={<div className="ledger-ring-placeholder" />}
              failure={<div className="ledger-ring-placeholder" />}
            >
              <SavingsDonut
                rows={rows}
                colors={colors}
                highlight={highlight}
                onPreview={setHover}
                onPick={(index) => onPick(rows[index].name)}
              />
            </DeferredSection>
            <div className="ledger-ring-label" aria-hidden="true">
              {single ? (
                <CategoryIcon category={current.name} />
              ) : (
                <span>{current.name}</span>
              )}
              <strong>
                <AnimatedShare share={current.share} />
              </strong>
            </div>
          </div>
          {single ? (
            <button
              className="ledger-single"
              title={`查看${current.name}明细`}
              type="button"
              onClick={() => onPick(current.name)}
            >
              <span>{current.name}</span>
              <span>
                {countMode ? money(current.amount) : current.count + " 笔"}
              </span>
              {current.count > 1 && (
                <span>
                  平均每笔 {money(Math.round(current.amount / current.count))}
                </span>
              )}
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          ) : (
            <div className="ledger-chart-key">
              {rows.map(
                (
                  { name, amount, count, colorIndex, share, fraction },
                  index,
                ) => {
                  // 悬停未列出的扇区时，在最后一行显示它的明细。
                  const last =
                    hover !== undefined && hover >= limit ? hover : limit - 1;
                  if (!expanded && index >= limit - 1 && index !== last)
                    return null;
                  return (
                    <button
                      key={name}
                      type="button"
                      title={"查看" + name + "明细"}
                      data-active={index === active}
                      onPointerEnter={(e) => {
                        if (e.pointerType === "mouse") setHighlight(index);
                      }}
                      onPointerLeave={() => setHighlight(undefined)}
                      onFocus={() => setHighlight(index)}
                      onBlur={() => setHighlight(undefined)}
                      onClick={() => onPick(name)}
                    >
                      <span className="ledger-key-name">{name}</span>
                      <span className="ledger-key-secondary">
                        {countMode ? money(amount) : count + " 笔"}
                      </span>
                      <span className="ledger-key-value">
                        {countMode ? count + " 笔" : money(amount)}
                      </span>
                      <strong>
                        <AnimatedShare share={share} />
                      </strong>
                      <span className="ledger-key-bar" aria-hidden="true">
                        <span
                          style={{
                            width: fraction * 100 + "%",
                            backgroundColor: colors[colorIndex],
                          }}
                        />
                      </span>
                    </button>
                  );
                },
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="ledger-chart-empty">
          所选月份暂无{income ? "收入" : "支出"}
        </p>
      )}
    </section>
  );
}

export default function SavingsBreakdown(props: Props) {
  return (
    <div className="ledger-breakdown">
      <CategoryChart kind="expense" {...props} />
      <CategoryChart kind="income" {...props} />
    </div>
  );
}
