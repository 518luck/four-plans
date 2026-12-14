import { useEffect, useState } from "react";
import { NotebookText, Settings } from "lucide-react";
import { createPortal } from "react-dom";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { SavingsState } from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mts";
import { ApiError, request } from "./api";
import SalaryClock from "./SalaryClock";
import SavingsEditor, { type SavingsEditorTarget } from "./SavingsEditor";
import { PendingExpenses, SavingsRules } from "./SavingsRules";
import SpendingChart from "./SpendingChart";
import SavingsLedger from "./SavingsLedger";
import {
  MonthOverview,
  LedgerTotals,
  SavingsAssets,
  SavingsLoans,
  SpendingCategories,
} from "./SavingsOverview";
import { paydayDate, summarizeMonth } from "./savings";

export default function SavingsPage({
  headerContainer,
  onUnauthorized,
  onNotify,
}: {
  headerContainer: HTMLElement | null;
  onUnauthorized: () => void;
  onNotify: (message: string) => void;
}) {
  const desktop = useMediaQuery("(width > 900px)", { noSsr: true });
  const [showSettings, setShowSettings] = useState(false);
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
  const summary = state && summarizeMonth(state, today);
  const defaultDate = month === currentMonth ? today : paydayDate(month, 31);
  function refreshMonth(nextMonth?: string) {
    if (nextMonth) chooseMonth(nextMonth);
    reload();
  }
  const ViewIcon = showSettings ? NotebookText : Settings;
  const viewLabel = showSettings ? "返回记账" : "设置";
  const controls = (
    <div className="savings-heading">
      {!desktop && <h1>攒钱</h1>}
      <Button
        variant="outline"
        size="icon"
        aria-label={viewLabel}
        title={viewLabel}
        onClick={() => setShowSettings(!showSettings)}
      >
        <ViewIcon aria-hidden="true" />
      </Button>
    </div>
  );
  return (
    <section aria-label="攒钱" className="savings-page">
      {desktop && headerContainer
        ? createPortal(controls, headerContainer)
        : controls}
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
          onDelete={(item) =>
            setEditor({ type: "entries", item, remove: true })
          }
          onEdit={(item) => setEditor({ type: "entries", item })}
          showSettings={showSettings}
          onStartEntry={() => setShowSettings(false)}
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
          overview={<MonthOverview summary={summary} />}
          totals={<LedgerTotals month={month} summary={summary} />}
          settings={
            <>
              <SalaryClock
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
              <SpendingCategories summary={summary} />
            </>
          }
        />
      ) : (
        <div className="statistics-loading" role="status">
          正在读取账本…
        </div>
      )}
      {editor && (
        <SavingsEditor
          target={editor}
          today={today}
          onClose={() => setEditor(undefined)}
          onSaved={(message, nextMonth) => {
            setEditor(undefined);
            refreshMonth(nextMonth);
            onNotify(message);
          }}
          onConflict={reload}
          onUnauthorized={onUnauthorized}
        />
      )}
    </section>
  );
}
