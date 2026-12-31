import PageLoading from "./PageLoading";
import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { SavingsEntry, SavingsState } from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mts";
import { ApiError, jsonBody, request } from "./api";
import type { SavingsView } from "./SidebarQuickRail";
import DatePicker from "./DatePicker";
import SalaryClock from "./SalaryClock";
import SavingsEditor, { type SavingsEditorTarget } from "./SavingsEditor";
import { PendingExpenses, SavingsRules } from "./SavingsRules";
import SpendingChart from "./SpendingChart";
import SavingsLedger from "./SavingsLedger";
import { SavingsAssets, SavingsLoans } from "./SavingsOverview";
import { paydayDate, summarizeMonth } from "./savings";

function latestTarget(
  state: SavingsState | undefined,
  target: SavingsEditorTarget | undefined,
): SavingsEditorTarget | undefined {
  if (!state || !target?.item) return;
  const { type, item } = target;
  if (type === "salary") return { type, item: state.salary ?? undefined };
  const same = (row: { id: number }) => row.id === item.id;
  if (type === "entries") {
    const entry = state.entries.find(same);
    if (entry && !target.remove) return { type, item: entry };
    return;
  }
  if (type === "rules") return { type, item: state.rules.find(same) };
  if (type === "loans") return { type, item: state.loans.find(same) };
  return { type, item: state.assets.find(same) };
}

export default function SavingsPage({
  view,
  onNavigate,
  onUnauthorized,
  onNotify,
}: {
  view: SavingsView;
  onNavigate: (view: SavingsView) => void;
  onUnauthorized: () => void;
  onNotify: (message: string, error?: boolean) => void;
}) {
  const [today, setToday] = useState(() => beijingDate());
  const [selected, setSelected] = useState("");
  const [data, setData] = useState<SavingsState>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<SavingsEditorTarget>();
  const currentMonth = today.slice(0, 7);
  const month = selected || currentMonth;

  useEffect(() => {
    const update = () => setToday(beijingDate());
    const midnight = Date.parse(today + "T00:00:00+08:00") + 86400000;
    const timer = window.setTimeout(update, midnight - Date.now());
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [today]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    void request<SavingsState>("/api/savings?month=" + month, { signal })
      .then((result) => {
        if (!signal.aborted) setData(result);
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      });
    return () => controller.abort();
  }, [month, today, revision, onUnauthorized]);

  function chooseMonth(next: string) {
    setSelected(next === currentMonth ? "" : next);
  }
  function reload() {
    setRevision((value) => value + 1);
  }
  const state = data?.month === month ? data : undefined;
  const latest = latestTarget(state, editor);
  const summary = state && summarizeMonth(state, today);
  const defaultDate = month === currentMonth ? today : paydayDate(month, 31);
  function refreshMonth(nextMonth?: string) {
    if (nextMonth) chooseMonth(nextMonth);
    reload();
  }
  async function deleteMany(items: SavingsEntry[]) {
    try {
      await request<void>("/api/savings/entries", {
        method: "DELETE",
        body: jsonBody({
          month,
          items: items.map(({ id, version }) => ({ id, version })),
        }),
      });
      reload();
      onNotify(`已删除 ${items.length} 笔收支`);
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else {
        if (cause instanceof ApiError && cause.status === 409) reload();
        onNotify((cause as Error).message, true);
      }
      return false;
    }
  }
  const monthPicker = (
    <DatePicker
      type="month"
      label="账本月份"
      hideLabel
      value={month}
      max={currentMonth}
      onChange={chooseMonth}
    />
  );

  const title = {
    savings: "攒钱",
    "savings-settings": "攒钱设置",
    "savings-ledger": "收支明细",
  }[view];
  return (
    <section aria-label={title} className="savings-page">
      <h1 className={view === "savings-ledger" ? "sr-only" : "savings-heading"}>
        {title}
      </h1>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            <Button size="sm" variant="ghost" onClick={reload}>
              重新读取
            </Button>
          </AlertDescription>
        </Alert>
      ) : state && summary ? (
        <SavingsLedger
          key={month}
          entries={state.entries}
          today={today}
          defaultDate={defaultDate}
          onSaved={refreshMonth}
          onUnauthorized={onUnauthorized}
          onDeleteMany={deleteMany}
          onDelete={(item) =>
            setEditor({ type: "entries", item, remove: true })
          }
          onEdit={(item) => setEditor({ type: "entries", item })}
          view={view}
          onNavigate={onNavigate}
          pending={
            <PendingExpenses
              state={state}
              onAdd={() => setEditor({ type: "rules" })}
              onUnauthorized={onUnauthorized}
              onConflict={reload}
              onSaved={() => {
                reload();
                onNotify("已确认入账");
              }}
            />
          }
          chart={
            <SpendingChart
              month={month}
              today={today}
              expenses={state.monthlyExpenses}
              onMonthChange={chooseMonth}
            />
          }
          summary={summary}
          monthPicker={monthPicker}
          settings={
            <>
              <SalaryClock
                monthPicker={monthPicker}
                summary={summary}
                salary={state.salary}
                today={today}
                onSetup={() =>
                  setEditor({
                    type: "salary",
                    item: state.salary ?? undefined,
                  })
                }
                onRecord={(date) =>
                  setEditor({
                    type: "entries",
                    date: date || defaultDate,
                    salaryCents: summary.salaryCents,
                  })
                }
              />
              <div className="savings-accounts">
                <SavingsRules
                  rules={state.rules}
                  onOpen={(item) => setEditor({ type: "rules", item })}
                />
                <SavingsAssets
                  assets={state.assets}
                  onOpen={(item) => setEditor({ type: "assets", item })}
                />
                <SavingsLoans
                  loans={state.loans}
                  currentMonth={currentMonth}
                  onOpen={(item) => setEditor({ type: "loans", item })}
                />
              </div>
            </>
          }
        />
      ) : (
        <PageLoading>正在读取账本…</PageLoading>
      )}
      {editor && (
        <SavingsEditor
          key={editor.item?.version}
          target={editor}
          today={today}
          onClose={() => setEditor(undefined)}
          onSaved={(message, nextMonth) => {
            setEditor(undefined);
            refreshMonth(nextMonth);
            onNotify(message);
          }}
          onConflict={reload}
          onReload={
            latest?.item && latest.item.version !== editor.item?.version
              ? () => setEditor(latest)
              : undefined
          }
          onUnauthorized={onUnauthorized}
        />
      )}
    </section>
  );
}
