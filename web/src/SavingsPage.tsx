import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { SavingsState } from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mts";
import { ApiError, request } from "./api";
import DatePicker from "./DatePicker";
import SalaryClock from "./SalaryClock";
import SavingsEditor, { type SavingsEditorTarget } from "./SavingsEditor";
import { PendingExpenses, SavingsRules } from "./SavingsRules";
import SpendingChart from "./SpendingChart";
import SavingsLedger from "./SavingsLedger";
import {
  MonthOverview,
  SavingsAssets,
  SpendingCategories,
} from "./SavingsOverview";
import { paydayDate, shiftMonth, summarizeMonth } from "./savings";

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
  const [tab, setTab] = useState("entry");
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
  const controls = (
    <div className="savings-heading">
      {!desktop && <h1>攒钱</h1>}
      <div className="savings-month">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="上个月"
          disabled={month === "0001-01"}
          onClick={() => chooseMonth(shiftMonth(month, -1))}
        >
          <ChevronLeft />
        </Button>
        <DatePicker
          label="账本月份"
          type="month"
          hideLabel
          value={month}
          onChange={chooseMonth}
          max={currentMonth}
        />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="下个月"
          disabled={month >= currentMonth}
          onClick={() => chooseMonth(shiftMonth(month, 1))}
        >
          <ChevronRight />
        </Button>
        {month !== currentMonth && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => chooseMonth(currentMonth)}
          >
            本月
          </Button>
        )}
      </div>
      <TabsList aria-label="攒钱视图" className="h-9">
        <TabsTrigger value="entry">记账</TabsTrigger>
        <TabsTrigger value="settings">设置</TabsTrigger>
      </TabsList>
    </div>
  );
  return (
    <section aria-label="攒钱" className="savings-page">
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(String(value))}
        className="gap-0"
      >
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
            onStartEntry={() => setTab("entry")}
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
              />
            }
            overview={<MonthOverview summary={summary} />}
            settings={
              <>
                <SavingsRules
                  rules={state.rules}
                  onOpen={(item) => setEditor({ type: "rules", item })}
                />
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
                <SavingsAssets
                  assets={state.assets}
                  onOpen={(item) => setEditor({ type: "assets", item })}
                />
                <SpendingCategories summary={summary} />
              </>
            }
          />
        ) : (
          <div className="statistics-loading" role="status">
            正在读取账本…
          </div>
        )}
      </Tabs>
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
