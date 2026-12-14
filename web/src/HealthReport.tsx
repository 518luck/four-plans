import { useState, useEffect } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { HealthWeek } from "../../shared/health";
import { ApiError, request } from "./api";
import Modal from "./Modal";
import DatePicker from "./DatePicker";
import SelectField from "./SelectField";
import { cardSummary, healthLabels, type HealthKind } from "./health";
import {
  metrics,
  metricLabel,
  metricRecords,
  metricKind,
  type Metric,
  periods,
  reportMetric,
  reportRange,
  reportRows,
  type Period,
} from "./healthMetrics";

export default function HealthReport({
  date,
  today,
  onClose,
  onUnauthorized,
  onVisit,
}: {
  date: string;
  today: string;
  onClose: () => void;
  onUnauthorized: () => void;
  onVisit: (date: string, kind: HealthKind) => void;
}) {
  const [anchor, setAnchor] = useState(date);
  const [period, setPeriod] = useState<Period>("week");
  const [left, setLeft] = useState<Metric>("sleep");
  const [right, setRight] = useState<Metric>("exercise");
  const [data, setData] = useState<HealthWeek>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const { start, end } = reportRange(anchor, today, period);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setData(undefined);
    setError("");
    void request<HealthWeek>(
      "/api/health-records?period=" + period + "&end=" + end,
      { signal },
    )
      .then((response) => {
        if (!signal.aborted) setData(response);
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      });
    return () => controller.abort();
  }, [period, end, attempt, onUnauthorized]);
  const [limit, setLimit] = useState(10);
  const history = data ? metricRecords(data.records, left).reverse() : [];
  return (
    <Modal title="健康趋势" wide onClose={onClose}>
      <div className="health-report health-editor">
        <header>
          <ToggleGroup
            variant="outline"
            value={[period]}
            onValueChange={([key]) => {
              if (key) setPeriod(key as Period);
            }}
            aria-label="报告周期"
          >
            {Object.entries(periods).map(([value, label]) => (
              <ToggleGroupItem key={value} value={value}>
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <DatePicker
            button
            value={anchor}
            label="报告日期"
            max={today}
            onChange={setAnchor}
          />
        </header>
        <p>
          {start} 至 {end} · 仅统计已记录数据，感受类显示最常见选项
        </p>
        <div className="health-compare">
          <SelectField
            aria-label="对照项目一"
            value={left}
            items={metrics}
            onValueChange={(next) => {
              if (next === right) setRight(left);
              setLeft(next);
              setLimit(10);
            }}
          />
          <SelectField
            aria-label="对照项目二"
            value={right}
            items={metrics}
            onValueChange={(next) => {
              if (next === left) setLeft(right);
              setRight(next);
            }}
          />
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {error}
              <Button variant="ghost" onClick={() => setAttempt((x) => x + 1)}>
                重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : !data ? (
          <p role="status">正在读取…</p>
        ) : (
          <>
            <div className="health-compare">
              {[left, right].map((kind) => (
                <strong key={kind}>{reportMetric(data.records, kind)}</strong>
              ))}
            </div>
            <div className="health-table">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{period === "year" ? "月份" : "日期"}</TableHead>
                    {[left, right].map((k) => (
                      <TableHead key={k}>{metricLabel(k)}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reportRows(data.records, start, end, period).map(
                    ({ label, items }) => (
                      <TableRow key={label}>
                        <TableCell>{label}</TableCell>
                        {[left, right].map((k) => (
                          <TableCell key={k}>
                            {reportMetric(items, k)}
                          </TableCell>
                        ))}
                      </TableRow>
                    ),
                  )}
                </TableBody>
              </Table>
            </div>
            <h3>
              {metricKind(left) === left
                ? healthLabels[metricKind(left)]
                : metricLabel(left).replace(/^平均/, "")}
              记录 · {history.length} 条
            </h3>
            {history.slice(0, limit).map((item) => (
              <button
                key={item.id}
                type="button"
                className="health-history"
                onClick={() => onVisit(item.date, metricKind(left))}
              >
                <span>
                  {item.date}　{item.time}
                </span>
                <strong>
                  {metricKind(left) === left
                    ? cardSummary(metricKind(left), item).title
                    : reportMetric([item], left)}
                </strong>
              </button>
            ))}
            {history.length > limit && (
              <Button variant="outline" onClick={() => setLimit(limit + 10)}>
                查看更多
              </Button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
