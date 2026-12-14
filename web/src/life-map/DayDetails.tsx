import { useEffect, useState, type ReactNode } from "react";
import {
  BookOpen,
  ChevronRight,
  Flag,
  MapPinned,
  Pencil,
  Plus,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import type {
  LifeMapFestival,
  LifeMapFlag,
  PersonalDiaryNote,
} from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mts";
import SelectField from "../SelectField";
import DiaryPage from "../DiaryPage";
import { DiaryPaging, DiaryPreview, useDiaryCards } from "../DiaryGallery";
import { assetName } from "./SceneryPrint";
import type { Asset } from "./sky";

const categories = [
  { value: "all", label: "全部" },
  { value: "diary", label: "日记管理" },
  { value: "festival", label: "节日" },
  { value: "flag", label: "小旗" },
] as const;
type Category = (typeof categories)[number]["value"];

type Events = {
  names: string[];
  holidays: LifeMapFestival[];
  flags: LifeMapFlag[];
  disabled: ReadonlySet<Asset>;
  onEdit: (item: LifeMapFestival | "new") => void;
};

export function DayEvents({
  events,
  category = "all",
  keyword = "",
  detail = false,
}: {
  events: Events;
  category?: Category;
  keyword?: string;
  detail?: boolean;
}) {
  const { disabled, onEdit } = events;
  const query = keyword.toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(query);
  const names = events.names.filter(matches);
  const holidays = events.holidays.filter((item) => matches(item.name));
  const flags = events.flags.filter((item) => matches(item.title));
  return (
    <>
      {(category === "all" || category === "festival") && (
        <section>
          <div className="flex items-center justify-between">
            <h2 className="album-title">当天节日</h2>
            {detail && (
              <Button variant="ghost" size="sm" onClick={() => onEdit("new")}>
                <Plus data-icon="inline-start" />
                添加节日
              </Button>
            )}
          </div>
          {names.map((name) => (
            <p key={name} className="festival-name mt-2 text-sm">
              {name}
            </p>
          ))}
          {!holidays.length && !names.length && (
            <p className="mt-2 text-sm text-muted-foreground">
              {keyword ? "没有匹配的节日" : "可为这一天添加纪念日和布景。"}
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
                onClick={() => onEdit(item)}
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
        </section>
      )}
      {(category === "all" || category === "flag") && (
        <section>
          <h2 className="album-title">当天小旗</h2>
          {!flags.length && (
            <p className="mt-2 text-sm text-muted-foreground">
              {keyword ? "没有匹配的小旗" : "这一天没有小旗"}
            </p>
          )}
          {flags.map((f) => (
            <div key={f.id} className="mt-2 flex items-center gap-2 text-sm">
              <Flag
                aria-hidden="true"
                className="size-3.5 shrink-0 fill-current festival-name"
              />
              <span className="wrap-anywhere">{f.title}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                {f.completedOn ? "已达成" : "待达成"}
              </span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function DayEntries({
  day,
  keyword,
  onOpen,
  onUnauthorized,
}: {
  day: string;
  keyword: string;
  onOpen: (id: number) => void;
  onUnauthorized: () => void;
}) {
  const results = useDiaryCards({
    active: true,
    date: day,
    keyword,
    onUnauthorized,
  });
  const { page, loading } = results;
  return (
    <>
      {loading && !page && (
        <p className="mascot-diary-status" role="status">
          正在读取日记…
        </p>
      )}
      {page?.cards.length === 0 && (
        <p className="mascot-diary-status">
          {keyword ? "没有匹配的日记" : "这一天还没有日记"}
        </p>
      )}
      {page?.cards.map(({ id, preview }) => (
        <div key={id} className="map-excerpt day-entry mt-2">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpen(id)}
            aria-label={"查看日记 " + preview.slice(0, 32)}
          >
            <BookOpen />
          </Button>
          <div className="diary-markdown" inert>
            <DiaryPreview content={preview} />
          </div>
          <ChevronRight
            aria-hidden="true"
            className="size-4 text-muted-foreground"
          />
        </div>
      ))}
      <DiaryPaging results={results} />
    </>
  );
}

type Props = {
  day: string;
  cover: ReactNode;
  events: Events;
  children: ReactNode;
  onClose: () => void;
  onShow: (day: string) => void;
  onDiarySaved: (saved: PersonalDiaryNote) => void;
  onUnauthorized: () => void;
};

export default function DayDetails({
  day,
  cover,
  events,
  children,
  onClose,
  onShow,
  onDiarySaved,
  onUnauthorized,
}: Props) {
  const [category, setCategory] = useState<Category>("all");
  const [search, setSearch] = useState("");
  const [keyword, setKeyword] = useState("");
  const [entry, setEntry] = useState<number | "new" | null>(null);
  const [revision, refresh] = useState(0);
  const future = day > beijingDate();
  useEffect(() => {
    const timeout = setTimeout(() => setKeyword(search.trim()), 200);
    return () => clearTimeout(timeout);
  }, [search]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="scenery-album day-details"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">{day} 当天详情</DialogTitle>
        <div className="relative">
          {cover}
          <DialogClose
            aria-label="关闭当天详情"
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute top-1 right-1"
              />
            }
          >
            <X />
          </DialogClose>
        </div>
        <div className="flex gap-2">
          <InputGroup>
            <InputGroupInput
              type="search"
              aria-label="搜索当天记录"
              placeholder="搜索记录"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
          </InputGroup>
          <SelectField
            aria-label="记录类型"
            className="w-28 shrink-0"
            items={categories}
            value={category}
            onValueChange={setCategory}
          />
        </div>
        <div
          className="festival-detail overflow-y-auto"
          key={category + ":" + keyword}
        >
          {(category === "all" || category === "diary") && (
            <section>
              <div className="flex items-center justify-between">
                <h2 className="album-title">日记管理</h2>
                {!future && (
                  <Button size="sm" onClick={() => setEntry("new")}>
                    <Plus data-icon="inline-start" />
                    写日记
                  </Button>
                )}
              </div>
              {future ? (
                <p className="mascot-diary-status">
                  这一天还没到，届时可以写日记。
                </p>
              ) : (
                <DayEntries
                  key={revision}
                  day={day}
                  keyword={keyword}
                  onOpen={setEntry}
                  onUnauthorized={onUnauthorized}
                />
              )}
            </section>
          )}
          <DayEvents
            events={events}
            category={category}
            keyword={keyword}
            detail
          />
        </div>
        <Button variant="outline" onClick={() => onShow(day)}>
          <MapPinned data-icon="inline-start" />
          在地图查看
        </Button>
        {entry !== null && (
          <DiaryPage
            active
            kind="entry"
            date={day}
            id={entry === "new" ? undefined : entry}
            onUnauthorized={onUnauthorized}
            onClose={(saved) => {
              setEntry(null);
              if (!saved) return;
              setSearch("");
              setKeyword("");
              refresh((value) => value + 1);
              onDiarySaved(saved);
            }}
          />
        )}
        {children}
      </DialogContent>
    </Dialog>
  );
}
