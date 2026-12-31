import { readPreference, savePreference } from "./localPreferences";
import PageLoading from "./PageLoading";
import { lazy, useState, useEffect } from "react";
import {
  HeartPulse,
  ChevronRight,
  MoonStar,
  Pencil,
  Plus,
  Smile,
  Utensils,
  Footprints,
  Droplets,
  Activity,
  Wind,
  Sprout,
  HeartHandshake,
  Users,
  Sun,
  House,
  ClipboardPlus,
  ChartNoAxesCombined,
  Settings2,
  type LucideIcon,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { HealthRecord, HealthWeek } from "../../shared/health";
import { addDays, beijingDate } from "../../shared/planDates.mts";
import { ApiError, request } from "./api";
import DatePicker from "./DatePicker";
import HealthEditor, { type HealthEditorTarget } from "./HealthEditor";
import {
  healthNavigation,
  healthSections,
  type HealthView,
} from "./SidebarQuickRail";
import HealthMap from "./HealthMap";
import { DeferredSection } from "./LazySection";
import HealthReport from "./HealthReport";
import Modal from "./Modal";
import {
  healthLabels,
  healthGroups,
  defaultDaily,
  recordsFor,
  cardSummary,
  dailySummary,
  dailyValue,
  waterAmount,
  weekOverview,
  type HealthKind,
} from "./health";

const loadReading = () => import("./HealthReading");
const HealthReading = lazy(loadReading);

const cards: Record<HealthKind, [LucideIcon, string, string]> = {
  sleep: [MoonStar, "睡眠", "记下入睡和醒来时间，看看睡了多久。"],
  mood: [Smile, "心情", "此刻心情怎么样？记下影响你的事。"],
  meal: [Utensils, "饮食", "记录餐次、食物和随餐饮水。"],
  exercise: [Footprints, "运动", "记下运动类型、时长和强度。"],
  body: [Activity, "身体", "记录精力、感受、身高、体重、血压等。"],
  water: [Droplets, "饮水", "随时记一杯水，自动合计随餐饮水。"],
  stress: [Wind, "压力", "记录压力来源和帮助你放松的方式。"],
  growth: [Sprout, "成长", "回顾目标、学习收获和生活满意度。"],
  relationship: [HeartHandshake, "相处", "记下与家人、朋友或同事的互动。"],
  connection: [Users, "连接", "此刻是否有归属感？有没有人可以倾诉？"],
  habit: [Sun, "习惯", "记录饮酒、久坐、用眼、户外活动和个人卫生。"],
  environment: [House, "环境", "空气、噪声和居住环境对你有什么影响？"],
  prevention: [
    ClipboardPlus,
    "预防",
    "记录疾病、就诊、用药、体检报告摘要和疫苗。",
  ],
};
const dailyKey = "health.daily";
const allKinds = Object.keys(healthLabels) as HealthKind[];
function readDaily(): HealthKind[] {
  const keys = readPreference(dailyKey)?.split(",") ?? [];
  const daily = keys.filter((key): key is HealthKind =>
    allKinds.some((k) => k === key),
  );
  if (daily.length && daily.length <= 6) return daily;
  return defaultDaily;
}

function HealthSettings({
  initial,
  onSave,
  onClose,
}: {
  initial: HealthKind[];
  onSave: (next: HealthKind[]) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(initial);
  return (
    <Modal title="健康设置" onClose={onClose}>
      <div className="editor-form health-editor">
        <p>每日健康 · 快捷记录（{selected.length}/6）</p>
        <p className="mt-1 mb-4 text-sm text-muted-foreground">
          选择 1～6 项显示在本机的每日健康清单下方。
        </p>
        <ToggleGroup
          multiple
          variant="outline"
          value={selected}
          onValueChange={(next) => setSelected(next as HealthKind[])}
          aria-label="快捷记录"
          className="flex-wrap"
        >
          {allKinds.map((k) => (
            <ToggleGroupItem
              key={k}
              value={k}
              disabled={selected.length >= 6 && !selected.includes(k)}
            >
              {healthLabels[k]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <footer className="modal-footer">
          <Button
            className="mr-auto"
            variant="ghost"
            onClick={() => setSelected(defaultDaily)}
          >
            恢复默认
          </Button>
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button disabled={!selected.length} onClick={() => onSave(selected)}>
            保存
          </Button>
        </footer>
      </div>
    </Modal>
  );
}
function weekday(date: string) {
  return "周" + "日一二三四五六"[new Date(date).getUTCDay()];
}

function HealthEntry({
  item,
  card,
  onOpen,
}: {
  item: HealthRecord;
  card?: HealthKind;
  onOpen: (target: HealthEditorTarget) => void;
}) {
  const kind = card ?? item.kind;
  const { title, detail, notes } = cardSummary(kind, item);
  const extra = notes.filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      className="health-entry"
      onClick={() => onOpen({ kind: item.kind, date: item.date, item })}
    >
      <strong>
        {!card && healthLabels[kind] + " · "}
        {title}
      </strong>
      <span>{detail}</span>
      {extra && <span>{extra}</span>}
    </button>
  );
}

function HealthCards({
  date,
  kinds,
  items,
  onOpen,
}: {
  date: string;
  kinds: HealthKind[];
  items: HealthRecord[];
  onOpen: (target: HealthEditorTarget) => void;
}) {
  return (
    <div className="health-cards" data-count={kinds.length}>
      {kinds.map((kind) => {
        const [Icon, , prompt] = cards[kind];
        const combineWater = kind === "meal";
        const records = combineWater
          ? items.filter(
              (item) => item.kind === "meal" || item.kind === "water",
            )
          : recordsFor(items, kind);
        const sleep = kind === "sleep" ? records[0] : undefined;
        const label = healthLabels[kind];
        const ActionIcon = sleep ? Pencil : Plus;
        return (
          <section key={kind} aria-label={label}>
            <header>
              <span className="health-icon" data-kind={kind}>
                <Icon aria-hidden="true" />
              </span>
              <h2>{label}</h2>
              {combineWater && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpen({ kind: "water", date })}
                >
                  <Droplets data-icon="inline-start" />
                  记饮水
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                aria-label={(sleep ? "编辑" : "记录") + label}
                onClick={() => onOpen({ kind, date, item: sleep })}
              >
                <ActionIcon data-icon="inline-start" />
                {sleep ? "编辑" : "记录"}
              </Button>
            </header>
            {combineWater && records.length > 0 && (
              <div className="health-water-line">
                饮水 ·{" "}
                {recordsFor(items, "water").length
                  ? waterAmount(items) + " ml"
                  : "未记录"}
              </div>
            )}
            {records.length === 0 && (
              <Empty className="items-start p-0 text-left">
                <EmptyDescription>{prompt}</EmptyDescription>
              </Empty>
            )}
            {records.map((item) => (
              <HealthEntry
                key={item.id}
                item={item}
                card={kind}
                onOpen={onOpen}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

export default function HealthPage({
  view,
  onNavigate,
  onUnauthorized,
  onNotify,
}: {
  view: HealthView;
  onNavigate: (view: HealthView) => void;
  onUnauthorized: () => void;
  onNotify: (message: string, error?: boolean) => void;
}) {
  useEffect(() => {
    if (view === "health") void loadReading().catch(() => {});
  }, [view]);
  const [daily, setDaily] = useState(readDaily);
  const group = healthNavigation.find(([key]) => key === view)![1];
  const [settings, setSettings] = useState(false);
  const [report, setReport] = useState(false);
  const kinds = healthGroups[group];
  const [today, setToday] = useState(() => beijingDate());
  const [selection, setSelection] = useState<{ date: string; end: string }>();
  const [week, setWeek] = useState<HealthWeek>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [target, setTarget] = useState<HealthEditorTarget>();
  const end = selection?.end ?? today;
  const selected = selection?.date ?? today;

  useEffect(() => {
    const refresh = () => setToday(beijingDate());
    const timer = window.setTimeout(
      refresh,
      Date.parse(today + "T00:00:00+08:00") + 86400000 - Date.now(),
    );
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [today]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    void request<HealthWeek>("/api/health-records?end=" + end, { signal })
      .then((data) => {
        if (!signal.aborted) setWeek(data);
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      });
    return () => controller.abort();
  }, [end, revision, onUnauthorized]);

  function choose(date: string) {
    if (date === today) return setSelection(undefined);
    const within = (last: string) => date <= last && date >= addDays(last, -6);
    setSelection({
      date,
      end: within(end) ? end : within(today) ? today : date,
    });
  }
  function reload() {
    setRevision((n) => n + 1);
  }
  const days = week?.end === end ? weekOverview(week) : [];
  const current = days.find((day) => day.date === selected);
  const latest =
    target?.item && week?.records.find((r) => r.id === target.item?.id);
  const datePicker = (
    <div className="health-date">
      {selected === today && <strong>今天</strong>}
      <DatePicker
        button
        label="记录日期"
        value={selected}
        max={today}
        onChange={choose}
      />
      {selected !== today && (
        <Button variant="outline" size="sm" onClick={() => choose(today)}>
          回到今天
        </Button>
      )}
    </div>
  );
  const sleep = current?.items.find((item) => item.kind === "sleep");
  function record(kind: HealthKind) {
    setTarget({
      kind,
      date: selected,
      item: kind === "sleep" ? sleep : undefined,
    });
  }
  return (
    <section className="health-page" aria-label="健康">
      <div className="health-toolbar">
        <h1>{group}</h1>
        {view === "health" && datePicker}
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setReport(true)}>
            <ChartNoAxesCombined data-icon="inline-start" />
            健康趋势
          </Button>
          <Button size="sm" variant="outline" onClick={() => setSettings(true)}>
            <Settings2 data-icon="inline-start" />
            健康设置
          </Button>
        </div>
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            <Button variant="ghost" size="sm" onClick={reload}>
              重新读取
            </Button>
          </AlertDescription>
        </Alert>
      ) : current && view === "health" ? (
        <>
          <HealthMap items={current.items} onRecord={record} />
          <Collapsible key={selected}>
            <div
              className="health-shortcuts"
              role="group"
              aria-label="快捷记录"
            >
              {daily.map((kind) => {
                const [Icon, label] = cards[kind];
                const summary = dailySummary(current.items, kind);
                return (
                  <Button
                    key={kind}
                    size="sm"
                    variant="outline"
                    onClick={() => record(kind)}
                    aria-description={summary}
                  >
                    <Icon data-icon="inline-start" />
                    {label}
                    {kind === "water" && summary && <span>{summary}</span>}
                  </Button>
                );
              })}
              <CollapsibleTrigger className="health-disclosure">
                {selected === today ? "今日记录" : "当日记录"}
                <ChevronRight size={16} aria-hidden="true" />
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <div className="health-day">
                {current.items.length === 0 && (
                  <Empty className="p-4">
                    <EmptyDescription>这一天还没有健康记录</EmptyDescription>
                  </Empty>
                )}
                {current.items.map((item) => (
                  <HealthEntry key={item.id} item={item} onOpen={setTarget} />
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
          <DeferredSection
            fallback={<PageLoading>正在打开健康知识库…</PageLoading>}
          >
            <HealthReading today={today} onUnauthorized={onUnauthorized} />
          </DeferredSection>
        </>
      ) : current ? (
        <>
          <section className="health-overview">
            <header>
              <HeartPulse aria-hidden="true" />
              <h2>{end === today ? "近 7 天" : "七天概览"}</h2>
              <span>
                {days[0].date.replaceAll("-", "/")} – {end.replaceAll("-", "/")}
              </span>
            </header>
            <div className="health-week">
              <div>
                <span>日期</span>
                {kinds.map((k) => (
                  <span key={k}>
                    {cards[k][1]}
                    {k === "exercise" ? "(分)" : ""}
                  </span>
                ))}
              </div>
              {days.map(({ date, items }) => {
                const values = kinds.map((k) => dailyValue(items, k));
                return (
                  <button
                    key={date}
                    type="button"
                    aria-pressed={date === selected}
                    onClick={() => choose(date)}
                    aria-label={[
                      date + " " + weekday(date),
                      ...kinds.map(
                        (k, i) =>
                          cards[k][1] +
                          (values[i] === "—"
                            ? "未记录"
                            : values[i] + (k === "exercise" ? "分钟" : "")),
                      ),
                    ].join("，")}
                  >
                    <strong>
                      {date === today ? (
                        "今天"
                      ) : (
                        <>
                          {Number(date.slice(-2))}
                          <span> {weekday(date)}</span>
                        </>
                      )}
                    </strong>
                    {values.map((v, i) => (
                      <span key={kinds[i]}>{v}</span>
                    ))}
                  </button>
                );
              })}
            </div>
          </section>
          {datePicker}
          <HealthCards
            kinds={kinds}
            date={selected}
            items={current.items}
            onOpen={setTarget}
          />
        </>
      ) : (
        <PageLoading>正在读取健康记录…</PageLoading>
      )}
      {settings && (
        <HealthSettings
          initial={daily}
          onClose={() => setSettings(false)}
          onSave={(next) => {
            if (!savePreference(dailyKey, next.join(","))) {
              onNotify("无法保存本机偏好，请检查浏览器设置", true);
              return;
            }
            setDaily(next);
            setSettings(false);
            onNavigate("health");
            onNotify("已更新每日健康");
          }}
        />
      )}
      {report && (
        <HealthReport
          date={selected}
          today={today}
          onClose={() => setReport(false)}
          onUnauthorized={onUnauthorized}
          onVisit={(date, kind) => {
            setReport(false);
            choose(date);
            const match = healthSections.find(([, name]) =>
              healthGroups[name].some((k) => k === kind),
            );
            onNavigate(match?.[0] ?? "health-physical");
          }}
        />
      )}
      {target && (
        <HealthEditor
          key={target.item?.version}
          target={target}
          today={today}
          onClose={() => setTarget(undefined)}
          onSaved={(date, message) => {
            setTarget(undefined);
            choose(date);
            reload();
            onNotify(message);
          }}
          onUnauthorized={onUnauthorized}
          onConflict={reload}
          onReload={
            latest && latest.version !== target.item?.version
              ? () =>
                  setTarget({
                    kind: latest.kind,
                    date: latest.date,
                    item: latest,
                  })
              : undefined
          }
        />
      )}
    </section>
  );
}
