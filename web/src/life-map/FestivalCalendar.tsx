import { useRef, useState } from "react";
import { DateTime } from "luxon";
import { Flag, MapPinned, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LifeMapFestival, LifeMapFlag } from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mts";
import { CalendarPanel, type CalendarMode } from "../DatePicker";
import { useDisabledScenery } from "./useDisabledScenery";
import { SceneryPrint, assetName } from "./SceneryPrint";
import { festivalsOn } from "./festivals";
import FestivalDialog from "./FestivalDialog";
import { dayNumber } from "./geometry";
import { season } from "./layoutScenery";
import { seasonal } from "./scenery";

type Props = {
  day: string;
  onDayChange: (date: string) => void;
  username: string;
  days: ReadonlyMap<string, LifeMapFlag[]>;
  festivals: LifeMapFestival[];
  dark: boolean;
  onShow: (day: string) => void;
  onChange: (festivals: LifeMapFestival[]) => void;
  onReload: () => void;
  onUnauthorized: () => void;
};

export default function FestivalCalendar({
  day,
  onDayChange,
  username,
  days,
  festivals,
  dark,
  onShow,
  onChange,
  onReload,
  onUnauthorized,
}: Props) {
  const [mode, setMode] = useState<CalendarMode>("date");
  const [editing, edit] = useState<LifeMapFestival | "new" | null>(null);
  const detail = useRef<HTMLElement>(null);
  const disabled = useDisabledScenery(username);
  const selected = DateTime.fromISO(day, {
    zone: "Asia/Shanghai",
    locale: "zh-CN",
  });
  const flags = days.get(day) ?? [];
  const holidays = festivalsOn(festivals, day);
  const cover =
    holidays.flatMap((item) => item.scene ?? item.effect ?? [])[0] ??
    seasonal[season(dayNumber(day))];

  function selectDate(date: string) {
    setMode("date");
    onDayChange(date);
  }

  return (
    <section aria-label="节日日历" className="scenery-album">
      <header className="map-heading">
        <h1>
          节日日历
          <span className="album-seal" aria-hidden="true">
            岁时
          </span>
        </h1>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => selectDate(beijingDate())}
          >
            今天
          </Button>
          <Button size="sm" onClick={() => edit("new")}>
            <Plus data-icon="inline-start" />
            添加节日
          </Button>
        </div>
      </header>
      <div className="festival-layout">
        <div className="festival-month">
          <CalendarPanel
            value={day}
            mode={mode}
            onModeChange={setMode}
            onChange={onDayChange}
            renderDay={(iso) => {
              const events = festivalsOn(festivals, iso);
              const count = days.get(iso)?.length ?? 0;
              const note = [
                ...events.map((f) => f.name),
                count ? count + " 面旗" : "",
              ]
                .filter(Boolean)
                .join(" · ");
              return {
                note,
                content: (
                  <>
                    {events.length > 0 && (
                      <span className="festival-name truncate">
                        {events[0].name}
                        {events.length > 1 && " +" + (events.length - 1)}
                      </span>
                    )}
                    {count > 0 && (
                      <span className="festival-count">
                        <Flag aria-hidden="true" />
                        {count}
                      </span>
                    )}
                  </>
                ),
              };
            }}
          />
        </div>
        <aside ref={detail} className="festival-detail" aria-label="当天详情">
          <div className="festival-cover">
            <SceneryPrint id={cover} dark={dark} />
            <time dateTime={day} aria-live="polite">
              <strong>{selected.toFormat("M月d日")}</strong>
              {selected.toFormat("yyyy年 · cccc")}
            </time>
          </div>
          <div>
            <h2 className="album-title">当天节日</h2>
            {holidays.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                还没有节日，可以为这一天添加纪念日和布景。
              </p>
            )}
            {holidays.map((item) => {
              const materials = [item.scene, item.effect].flatMap((id) =>
                id
                  ? [assetName(id) + (disabled.has(id) ? "（已关闭）" : "")]
                  : [],
              );
              return (
                <Button
                  key={item.id}
                  variant="ghost"
                  className="festival-entry"
                  aria-label={"编辑节日 " + item.name}
                  onClick={() => edit(item)}
                >
                  <span className="grid min-w-0 gap-1">
                    <span className="festival-name wrap-anywhere">
                      {item.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {[item.yearly ? "每年" : "仅当天", ...materials].join(
                        " · ",
                      )}
                    </span>
                  </span>
                  <Pencil data-icon="inline-end" />
                </Button>
              );
            })}
          </div>
          <div>
            <h2 className="album-title">当天小旗</h2>
            {flags.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                这一天没有小旗
              </p>
            )}
            {flags.map((f) => (
              <div key={f.id} className="mt-2 flex items-center gap-2 text-sm">
                <Flag
                  aria-hidden="true"
                  className="size-3.5 shrink-0 fill-current festival-name"
                />
                <span className="truncate">{f.title}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                  {f.completedOn ? "已达成" : "待达成"}
                </span>
              </div>
            ))}
          </div>
          <Button variant="outline" onClick={() => onShow(day)}>
            <MapPinned data-icon="inline-start" />
            在地图查看
          </Button>
        </aside>
      </div>
      {festivals.length > 0 && (
        <section className="mt-8" aria-label="全部节日">
          <h2 className="album-title">全部节日</h2>
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,232px),1fr))] gap-3">
            {festivals.map((item) => (
              <Button
                key={item.id}
                variant="ghost"
                className="festival-entry"
                onClick={() => {
                  selectDate(item.date);
                  detail.current?.scrollIntoView({ block: "nearest" });
                }}
              >
                <span className="w-20 shrink-0">
                  <SceneryPrint
                    id={
                      item.scene ??
                      item.effect ??
                      seasonal[season(dayNumber(item.date))]
                    }
                    dark={dark}
                  />
                </span>
                <span className="grid min-w-0 flex-1 gap-1">
                  <span className="truncate">{item.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {item.yearly ? "每年 " + item.date.slice(5) : item.date}
                  </span>
                </span>
              </Button>
            ))}
          </div>
        </section>
      )}
      {editing && (
        <FestivalDialog
          day={day}
          festival={editing === "new" ? undefined : editing}
          disabled={disabled}
          dark={dark}
          onClose={() => edit(null)}
          onSaved={(saved) => {
            const next = festivals.filter(
              (f) => editing === "new" || editing.id !== f.id,
            );
            if (saved) {
              next.push(saved);
              next.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
              if (!festivalsOn([saved], day).length) selectDate(saved.date);
            }
            onChange(next);
            edit(null);
          }}
          onReload={onReload}
          onUnauthorized={onUnauthorized}
        />
      )}
    </section>
  );
}
