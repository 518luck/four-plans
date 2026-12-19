import PageLoading from "./PageLoading";
import {
  lazy,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { DeferredSection, LoadFailure } from "./LazySection";
import Modal from "./Modal";
import { preloadDatePanel } from "./datePickerPanel";
import { BookOpen, ChevronRight, Flag, Route } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  type Board,
  type LifeMap,
  type LifeMapFlag,
  type LifeMapPlace,
  type MapPoint,
  type PersonalDiaryNote,
} from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mts";
import { ApiError, request, jsonBody } from "./api";
import { byDate, flagsByDay } from "./life-map/geometry";
import { PlacesPage } from "./life-map/Places";
import { useAlmanac } from "./life-map/useAlmanac";
import type { FlagChanges } from "./life-map/FlagForm";
import "./life-map/life-map.css";

const loadCalendar = () => import("./life-map/FestivalCalendar");
const loadCanvas = () => import("./life-map/MapCanvas");
const FestivalCalendar = lazy(loadCalendar);
const MapCanvas = lazy(loadCanvas);
const PlaceDialog = lazy(() => import("./life-map/PlaceDialog"));
const FlagDialog = lazy(() => import("./life-map/FlagDialog"));

function MapDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <DeferredSection
      fallback={
        <Modal title={title} onClose={onClose}>
          <span role="status" className="p-6">
            正在加载…
          </span>
        </Modal>
      }
      failure={
        <Modal title={title} onClose={onClose}>
          <LoadFailure compact />
        </Modal>
      }
    >
      {children}
    </DeferredSection>
  );
}

type Props = {
  showingPlaces: boolean;
  showingCalendar: boolean;
  onNavigate: (
    view: "life-map" | "life-map-places" | "life-map-calendar",
  ) => void;
  username: string;
  dark: boolean;
  board: Board | null;
  onUnauthorized: () => void;
  onNotify: (text: string, error?: boolean) => void;
};

const mapPath = "/api/life-map";

export default function LifeMapPage({
  showingPlaces,
  showingCalendar,
  onNavigate,
  username,
  dark,
  board,
  onUnauthorized,
  onNotify,
}: Props) {
  const showingMap = !showingCalendar && !showingPlaces;
  const [openedMap, setOpenedMap] = useState(showingMap);
  // 首次直接进地点和日历时不挂载画卷。看过画卷后保留位置和缩放。
  useEffect(() => {
    if (showingMap) {
      setOpenedMap(true);
      void loadCanvas().catch(() => {});
    } else if (showingCalendar) {
      preloadDatePanel();
      void loadCalendar().catch(() => {});
    }
  }, [showingMap, showingCalendar]);
  const [editingPlace, editPlace] = useState<LifeMapPlace | "new" | null>(null);
  const calendar = useAlmanac(onUnauthorized);
  const [calendarDay, setCalendarDay] = useState<string>();
  const [jump, setJump] = useState<{ date: string }>();
  const [map, setMap] = useState<LifeMap>();
  const [filterDay, setFilterDay] = useState<string | null>(null);
  const days = useMemo(() => flagsByDay(map?.flags ?? []), [map?.flags]);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [placing, setPlacing] = useState<LifeMapFlag | null>(null);
  const [selection, select] = useState<number | MapPoint | null>(null);

  // Reuse the board's focus and periodic refreshes, leaving open drafts alone.
  const refreshLinkedFlags = useEffectEvent(() => {
    if (!board || !map) return;
    const tasks = new Map(
      Object.values(board.buckets)
        .flat()
        .map((task) => [task.id, task]),
    );
    const changed = map.flags.some((flag) => {
      if (!flag.taskId) return false;
      const task = tasks.get(flag.taskId);
      return (
        !task ||
        task.done !== !!flag.completedOn ||
        task.title !== flag.taskTitle
      );
    });
    if (changed) setRevision((n) => n + 1);
  });
  useEffect(() => {
    if (busy || placing || selection || editingPlace) reading.current?.abort();
    else refreshLinkedFlags();
  }, [board, busy, placing, selection, editingPlace]);

  const reading = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    reading.current = controller;
    const { signal } = controller;
    setError("");
    void request<LifeMap>(mapPath, { signal })
      .then((value) => {
        if (!signal.aborted) setMap(value);
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      });
    return () => controller.abort();
  }, [onUnauthorized, revision]);

  function reload() {
    editPlace(null);
    select(null);
    setPlacing(null);
    setFilterDay(null);
    setMap(undefined);
    setRevision((n) => n + 1);
  }

  const readError = error && (
    <Alert variant="destructive" className="mt-5">
      <AlertDescription>{error}</AlertDescription>
      <Button variant="outline" onClick={reload}>
        重新读取
      </Button>
    </Alert>
  );
  if (!map) return readError || <PageLoading>正在展开人生地图…</PageLoading>;

  const { flags, places, festivals } = map;
  const stops = filterDay ? (days.get(filterDay) ?? []) : flags;
  const target =
    typeof selection === "number"
      ? flags.find((item) => item.id === selection)
      : selection;

  async function saveFlag(flag: LifeMapFlag | null, changes: FlagChanges) {
    const url = mapPath + "/flags" + (flag ? "/" + flag.id : "");
    const saved = await request<LifeMapFlag>(url, {
      method: flag ? "PATCH" : "POST",
      body: jsonBody({ ...changes, version: flag?.version }),
    });
    const next = flag
      ? flags.map((item) => (item.id === flag.id ? saved : item))
      : [...flags, saved];
    setMap({ places, festivals, flags: next.sort(byDate) });
    if (!flag) select(saved.id);
    return saved;
  }

  async function removeFlag(flag: LifeMapFlag) {
    await request(mapPath + "/flags/" + flag.id, {
      method: "DELETE",
      body: jsonBody({ version: flag.version }),
    });
    setMap({
      places,
      festivals,
      flags: flags.filter((item) => item.id !== flag.id),
    });
    select(null);
  }

  async function place(point: MapPoint) {
    if (busy) return;
    if (placing) {
      setBusy(true);
      try {
        await saveFlag(placing, point);
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else if (
          cause instanceof ApiError &&
          [404, 409].includes(cause.status)
        ) {
          onNotify("小旗已变更，已重新读取地图", true);
          reload();
        } else onNotify((cause as Error).message, true);
        return;
      } finally {
        setBusy(false);
      }
    } else select(point);
    setPlacing(null);
  }

  function updateDiaryLinks(note: PersonalDiaryNote) {
    const link = note.content.trim()
      ? { diaryId: note.id, diaryDate: note.date }
      : { diaryId: null, diaryDate: null };
    setMap({
      places,
      festivals,
      flags: flags.map((item) =>
        item.diaryId === note.id ? { ...item, ...link } : item,
      ),
    });
  }

  function showDay(date: string, filter: boolean) {
    setFilterDay(filter ? date : null);
    setCalendarDay(date);
    setJump({ date });
    setPlacing(null);
    onNavigate("life-map");
  }

  return (
    <section className="life-map" aria-label="人生地图">
      {readError}
      {showingCalendar && (
        <DeferredSection
          fallback={<PageLoading>正在打开节日日历…</PageLoading>}
        >
          <FestivalCalendar
            calendar={calendar}
            day={calendarDay ?? beijingDate()}
            onDayChange={setCalendarDay}
            onDiarySaved={updateDiaryLinks}
            days={days}
            festivals={festivals}
            dark={dark}
            username={username}
            onUnauthorized={onUnauthorized}
            onReload={reload}
            onChange={(next) => setMap({ ...map, festivals: next })}
            onShow={(date) => showDay(date, true)}
          />
        </DeferredSection>
      )}
      {showingPlaces && (
        <PlacesPage
          places={places}
          onEdit={editPlace}
          onBack={() => onNavigate("life-map")}
          onShow={(date) => showDay(date, false)}
        />
      )}
      {editingPlace && (
        <MapDialog
          title={editingPlace === "new" ? "添加地点" : "编辑地点"}
          onClose={() => editPlace(null)}
        >
          <PlaceDialog
            place={editingPlace === "new" ? null : editingPlace}
            onClose={() => editPlace(null)}
            onReload={reload}
            onUnauthorized={onUnauthorized}
            onSaved={(saved) => {
              const next = places.filter((p) => p !== editingPlace);
              if (saved) next.push(saved);
              next.sort(
                (a, b) => b.startOn.localeCompare(a.startOn) || b.id - a.id,
              );
              setMap({ ...map, places: next });
              editPlace(null);
              onNotify(saved ? "地点已保存" : "地点已删除");
            }}
          />
        </MapDialog>
      )}
      <div hidden={!showingMap}>
        {(showingMap || openedMap) && (
          <DeferredSection
            fallback={<PageLoading>正在展开人生地图…</PageLoading>}
          >
            <MapCanvas
              almanac={calendar.table}
              jump={jump}
              days={days}
              onDateChange={(date, filter) => {
                setFilterDay(filter ? date : null);
                setCalendarDay(date ?? undefined);
              }}
              onCalendar={(day) => {
                setCalendarDay(day);
                setPlacing(null);
                onNavigate("life-map-calendar");
              }}
              onPlaces={() => {
                setPlacing(null);
                onNavigate("life-map-places");
              }}
              onEditPlace={editPlace}
              username={username}
              key={username}
              dark={dark}
              map={map}
              busy={busy}
              placing={placing}
              onSelect={select}
              onNotify={onNotify}
              onCancel={() => setPlacing(null)}
              onPlace={place}
            />
          </DeferredSection>
        )}
        {(flags.length > 0 || filterDay) && (
          <section className="map-stops" aria-label="我的足迹">
            <div className="flex flex-wrap items-center gap-2">
              <h2>
                <Route aria-hidden="true" />
                我的足迹
              </h2>
              {filterDay && (
                <>
                  <time
                    className="text-sm text-muted-foreground"
                    dateTime={filterDay}
                  >
                    {filterDay}
                  </time>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto"
                    onClick={() => setFilterDay(null)}
                  >
                    全部足迹
                  </Button>
                </>
              )}
            </div>
            {!stops.length && (
              <p className="pt-3 text-sm text-muted-foreground">
                这一天没有小旗
              </p>
            )}
            <ol>
              {stops.map((flag) => (
                <li key={flag.id}>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    className="map-stop"
                    onClick={() => {
                      setPlacing(null);
                      select(flag.id);
                    }}
                  >
                    <Flag
                      className="map-stop-icon"
                      data-reached={!!flag.completedOn}
                      aria-hidden="true"
                    />
                    <span className="map-stop-content">
                      <span>{flag.title}</span>
                      <small>
                        {flag.targetOn} ·{" "}
                        {flag.completedOn
                          ? flag.completedOn + " 达成"
                          : "待达成"}
                      </small>
                    </span>
                    {flag.diaryId && <BookOpen aria-label="已引用日记" />}
                    <ChevronRight data-icon="inline-end" />
                  </Button>
                </li>
              ))}
            </ol>
          </section>
        )}
        {target && (
          <MapDialog
            title={"id" in target ? "小旗详情" : "插一面小旗"}
            onClose={() => select(null)}
          >
            <FlagDialog
              target={target}
              board={board}
              onUnauthorized={onUnauthorized}
              onSave={saveFlag}
              onRemove={removeFlag}
              onReload={reload}
              onDiarySaved={updateDiaryLinks}
              onMove={(flag) => {
                select(null);
                setPlacing(flag);
              }}
              onClose={() => select(null)}
              onNotify={onNotify}
            />
          </MapDialog>
        )}
      </div>
    </section>
  );
}
