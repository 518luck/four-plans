import { useEffect, useEffectEvent, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FlagTriangleRight,
  Route,
  X,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  LIFE_MAP_SCENES,
  type Board,
  type LifeMap,
  type LifeMapFlag,
  type LifeMapScene,
  type MapPoint,
} from "../../shared/contracts";
import { ApiError, request, jsonBody } from "./api";
import { paintings, Pennant } from "./life-map/MapArt";
import MapCanvas, { type Placement } from "./life-map/MapCanvas";
import FlagDialog from "./life-map/FlagDialog";
import type { FlagChanges } from "./life-map/FlagForm";
import "./life-map/life-map.css";

type Props = {
  board: Board | null;
  onUnauthorized: () => void;
  onNotify: (text: string, error?: boolean) => void;
};

const mapPath = "/api/life-map";

export default function LifeMapPage({
  board,
  onUnauthorized,
  onNotify,
}: Props) {
  const [map, setMap] = useState<LifeMap>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [placing, setPlacing] = useState<Placement>(null);
  const [selection, select] = useState<number | MapPoint | null>(null);

  // Reuse the board's focus and periodic refreshes, leaving open drafts alone.
  const refreshLinkedFlags = useEffectEvent(() => {
    if (!board || !map) return;
    const tasks = Object.values(board.buckets).flat();
    const changed = map.flags.some((flag) => {
      if (!flag.taskId) return false;
      const task = tasks.find((item) => item.id === flag.taskId);
      return (
        task &&
        (task.done !== !!flag.completedOn || task.title !== flag.taskTitle)
      );
    });
    if (changed) setRevision((n) => n + 1);
  });
  useEffect(() => {
    if (!busy && !placing && !selection) refreshLinkedFlags();
  }, [board, busy, placing, selection]);

  useEffect(() => {
    const controller = new AbortController();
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
    select(null);
    setPlacing(null);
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
  if (!map)
    return (
      readError || (
        <div className="statistics-loading" role="status">
          正在展开人生地图…
        </div>
      )
    );

  const { scene, flags } = map;
  const target =
    typeof selection === "number"
      ? flags.find((item) => item.id === selection)
      : selection;

  async function changeScene(value: LifeMapScene) {
    if (busy || value === scene) return;
    setBusy(true);
    try {
      await request(mapPath + "/scene", {
        method: "PUT",
        body: jsonBody({ scene: value }),
      });
      setMap({ scene: value, flags });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else onNotify((cause as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function saveFlag(flag: LifeMapFlag | null, changes: FlagChanges) {
    const url = mapPath + "/flags" + (flag ? "/" + flag.id : "");
    const saved = await request<LifeMapFlag>(url, {
      method: flag ? "PATCH" : "POST",
      body: jsonBody({ ...changes, version: flag?.version }),
    });
    const next = flag
      ? flags.map((item) => (item.id === flag.id ? saved : item))
      : [...flags, saved];
    setMap({ scene, flags: next });
    if (!flag) select(saved.id);
    return saved;
  }

  async function removeFlag(flag: LifeMapFlag) {
    await request(mapPath + "/flags/" + flag.id, {
      method: "DELETE",
      body: jsonBody({ version: flag.version }),
    });
    setMap({ scene, flags: flags.filter((item) => item.id !== flag.id) });
    select(null);
  }

  async function place(point: MapPoint) {
    if (busy) return;
    if (placing && placing !== "new") {
      setBusy(true);
      try {
        await saveFlag(placing, { x: point.x, y: point.y });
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

  return (
    <section className="life-map" aria-label="人生地图">
      <header className="map-heading">
        <h1>人生地图</h1>
        <div className="map-tools">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  disabled={busy}
                  aria-label={`切换背景，当前为${paintings[scene].name}`}
                />
              }
            >
              <img src={paintings[scene].image} alt="" />
              {paintings[scene].name}
              <ChevronDown data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="min-w-52"
              aria-label="选择地图背景"
            >
              <DropdownMenuRadioGroup value={scene} onValueChange={changeScene}>
                {LIFE_MAP_SCENES.map((value) => (
                  <DropdownMenuRadioItem key={value} value={value} closeOnClick>
                    <img
                      className="aspect-video w-20 rounded-sm"
                      src={paintings[value].image}
                      alt=""
                    />
                    {paintings[value].name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            disabled={busy}
            variant={placing ? "outline" : "default"}
            onClick={() => setPlacing(placing ? null : "new")}
          >
            {placing ? (
              <>
                <X data-icon="inline-start" />
                取消
              </>
            ) : (
              <>
                <FlagTriangleRight data-icon="inline-start" />
                插旗
              </>
            )}
          </Button>
        </div>
      </header>
      {readError}
      <MapCanvas
        map={map}
        busy={busy}
        placing={placing}
        onSelect={select}
        onCancel={() => setPlacing(null)}
        onPlace={place}
      />
      {flags.length > 0 && (
        <section className="map-stops" aria-label="我的足迹">
          <h2>
            <Route aria-hidden="true" />
            我的足迹
          </h2>
          <ol>
            {flags.map((flag, index) => (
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
                  <Pennant reached={!!flag.completedOn} />
                  <span className="map-stop-content">
                    <span>{flag.title}</span>
                    <small>
                      第 {index + 1} 站 ·{" "}
                      {flag.completedOn ? flag.completedOn + " 达成" : "待达成"}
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
        <FlagDialog
          target={target}
          board={board}
          image={paintings[scene].image}
          onUnauthorized={onUnauthorized}
          onSave={saveFlag}
          onRemove={removeFlag}
          onReload={reload}
          onDiarySaved={(note) => {
            const link = note.content.trim()
              ? { diaryId: note.id, diaryDate: note.date }
              : { diaryId: null, diaryDate: null };
            setMap({
              scene,
              flags: flags.map((item) =>
                item.diaryId === note.id ? { ...item, ...link } : item,
              ),
            });
          }}
          onMove={(flag) => {
            select(null);
            setPlacing(flag);
          }}
          onClose={() => select(null)}
          onNotify={onNotify}
        />
      )}
    </section>
  );
}
