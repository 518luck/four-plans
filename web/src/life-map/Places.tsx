import { useState } from "react";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { useCascaderAreaData } from "@vant/area-data";
import {
  ArrowLeft,
  LocateFixed,
  MapPin,
  MapPinned,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
  FieldError,
} from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogHeader,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { placeKinds, type LifeMapPlace } from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mts";
import { ApiError, request, jsonBody } from "../api";
import DatePicker from "../DatePicker";
import SelectField from "../SelectField";

export function PlacesPage({
  places,
  onEdit,
  onShow,
  onBack,
}: {
  places: LifeMapPlace[];
  onEdit: (place: LifeMapPlace | "new") => void;
  onShow: (date: string) => void;
  onBack: () => void;
}) {
  const today = beijingDate();
  return (
    <>
      <header className="map-heading">
        <h1>我的地点</h1>
        <div className="map-tools">
          <Button variant="outline" size="sm" onClick={onBack}>
            <ArrowLeft data-icon="inline-start" />
            返回人生地图
          </Button>
          <Button size="sm" onClick={() => onEdit("new")}>
            <Plus data-icon="inline-start" />
            添加地点
          </Button>
        </div>
      </header>
      {!places.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MapPinned />
            </EmptyMedia>
            <EmptyTitle>从一座熟悉的城市开始</EmptyTitle>
            <EmptyDescription>
              记下曾经居住、求学、工作或旅行的地方。即使没有插旗，地点也会显示在画卷的时间轴上。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ol className="divide-y divide-border border-y border-border">
          {places.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-4">
              <MapPin
                className="size-5 text-muted-foreground"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-[1_1_14rem]">
                <h2 className="font-medium wrap-anywhere">{p.name}</h2>
                <p className="text-sm text-muted-foreground">
                  {p.kind} · {p.startOn}{" "}
                  {p.endOn === p.startOn
                    ? ""
                    : "至 " + (p.endOn ?? (p.startOn > today ? "未定" : "今"))}
                </p>
                {p.memory && (
                  <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-sm wrap-anywhere">
                    {p.memory}
                  </p>
                )}
              </div>
              <div className="ml-auto flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onShow(p.startOn)}
                >
                  在地图查看
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onEdit(p)}>
                  <Pencil data-icon="inline-start" />
                  编辑
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

const areas = new Set<string>();
for (const province of useCascaderAreaData()) {
  areas.add(province.text);
  for (const city of province.children ?? []) {
    const name =
      city.text === province.text
        ? province.text
        : province.text + " · " + city.text;
    areas.add(name);
    for (const county of city.children ?? [])
      areas.add(name + " · " + county.text);
  }
}
const names = [...areas].sort((a, b) => a.length - b.length);
class LocationError extends Error {}
function currentCoordinates() {
  if (!navigator.geolocation)
    throw new LocationError("当前浏览器无法定位，请手动填写地名。");
  return new Promise<GeolocationCoordinates>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(coords),
      ({ code }) =>
        reject(
          new LocationError(
            code === 1
              ? "未获定位权限，可在浏览器设置中允许定位，或手动填写。"
              : code === 3
                ? "定位超时，请重试或手动填写。"
                : "暂时无法获取位置，请重试或手动填写。",
          ),
        ),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  });
}

function PlaceSearch({
  name,
  onChange,
  disabled,
  locating,
  setLocating,
}: {
  locating: boolean;
  setLocating: (value: boolean) => void;
  name: string;
  onChange: (s: string) => void;
  disabled: boolean;
}) {
  const [locationMessage, setLocationMessage] = useState("");
  async function locate() {
    setLocating(true);
    setLocationMessage("");
    try {
      const coords = await currentCoordinates();
      const { locatePlace } = await import("./locateCity");
      const result = await locatePlace(coords);
      if (result) {
        onChange(result.name);
        const precision =
          coords.accuracy >= 1000
            ? (coords.accuracy / 1000).toFixed(1) + " 公里"
            : Math.ceil(coords.accuracy) + " 米";
        setLocationMessage(
          `已填入${result.level}，设备定位精度约 ${precision}，请核对后保存。`,
        );
      } else setLocationMessage("当前位置未匹配到城市，请手动填写。");
    } catch (error) {
      setLocationMessage(
        error instanceof LocationError
          ? error.message
          : "定位失败，请重试或手动填写。",
      );
    } finally {
      setLocating(false);
    }
  }
  const terms = name.trim().split(/[ ·]+/);
  const items = name.trim()
    ? names
        .filter((area) =>
          terms.every((t) => area.replaceAll(" · ", "").includes(t)),
        )
        .slice(0, 12)
    : [];
  return (
    <Field className="gap-2">
      <div className="flex items-center justify-between">
        <FieldLabel htmlFor="place-name">地点名称</FieldLabel>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || locating}
          onClick={locate}
        >
          {locating ? (
            <Spinner data-icon="inline-start" aria-label="定位中" />
          ) : (
            <LocateFixed data-icon="inline-start" />
          )}
          {locating ? "定位中…" : "一键定位"}
        </Button>
      </div>
      <Autocomplete.Root
        items={items}
        value={name}
        onValueChange={(value) => {
          setLocationMessage("");
          onChange(value);
        }}
        filter={null}
        disabled={disabled || locating}
      >
        <Autocomplete.Input
          render={<Input />}
          id="place-name"
          placeholder="搜索省、市、区县，或直接输入地名"
          maxLength={80}
          required
        />
        <Autocomplete.Portal>
          <Autocomplete.Positioner
            align="start"
            sideOffset={4}
            className="isolate z-50"
          >
            <Autocomplete.Popup className="popup-motion w-(--anchor-width) rounded-(--radius-menu) bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 data-empty:hidden">
              <Autocomplete.List className="max-h-[min(15rem,var(--available-height))] overflow-y-auto p-(--spacing-menu-inset)">
                {(area: string) => (
                  <Autocomplete.Item
                    key={area}
                    value={area}
                    className="cursor-default rounded-(--radius-menu-item) px-2 py-1.5 text-sm wrap-anywhere data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                  >
                    {area}
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
            </Autocomplete.Popup>
          </Autocomplete.Positioner>
        </Autocomplete.Portal>
      </Autocomplete.Root>
      <FieldDescription role="status">
        {locationMessage ||
          "按城市代码从阿里云加载区县边界，坐标仅在本机比对，不保存。"}
      </FieldDescription>
    </Field>
  );
}

export function PlaceDialog({
  place,
  onClose,
  onSaved,
  onUnauthorized,
  onReload,
}: {
  place: LifeMapPlace | null;
  onClose: () => void;
  onSaved: (place: LifeMapPlace | null) => void;
  onUnauthorized: () => void;
  onReload: () => void;
}) {
  const [name, setName] = useState(place?.name ?? "");
  const [kind, setKind] = useState<LifeMapPlace["kind"]>(place?.kind ?? "常住");
  const [startOn, setStart] = useState(place?.startOn ?? beijingDate());
  const [endOn, setEnd] = useState(place?.endOn ?? "");
  const [startValid, setStartValid] = useState(true);
  const [endValid, setEndValid] = useState(true);
  const [address, setAddress] = useState(place?.address ?? "");
  const [memory, setMemory] = useState(place?.memory ?? "");
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  const invalid =
    busy ||
    locating ||
    !name.trim() ||
    !startValid ||
    !endValid ||
    (!!endOn && endOn < startOn);
  async function submit(remove: boolean) {
    if (busy || (!remove && invalid)) return;
    setBusy(true);
    setError(undefined);
    try {
      const version = place?.version;
      const saved = await request<LifeMapPlace>(
        "/api/life-map/places" + (place ? "/" + place.id : ""),
        {
          method: remove ? "DELETE" : place ? "PUT" : "POST",
          body: jsonBody(
            remove
              ? { version }
              : {
                  version,
                  name,
                  kind,
                  startOn,
                  endOn: endOn || null,
                  address,
                  memory,
                },
          ),
        },
      );
      onSaved(remove ? null : saved);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError(cause as Error);
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="map-flag-dialog">
        <DialogHeader>
          <DialogTitle>{place ? "编辑地点" : "添加地点"}</DialogTitle>
        </DialogHeader>
        <form
          className="map-flag-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(false);
          }}
        >
          <FieldGroup className="gap-4">
            <PlaceSearch
              locating={locating}
              setLocating={setLocating}
              name={name}
              onChange={setName}
              disabled={busy}
            />
            <Field className="gap-2">
              <FieldLabel htmlFor="place-kind">地点类型</FieldLabel>
              <SelectField
                id="place-kind"
                items={placeKinds.map((value) => ({ value, label: value }))}
                value={kind}
                onValueChange={setKind}
                disabled={busy}
              />
            </Field>
            <DatePicker
              label="开始日期"
              value={startOn}
              onChange={setStart}
              onValidityChange={setStartValid}
              disabled={busy}
            />
            <DatePicker
              label="结束日期（选填）"
              placeholder="留空表示持续中"
              required={false}
              value={endOn}
              min={startOn}
              onChange={setEnd}
              onValidityChange={setEndValid}
              disabled={busy}
            />
            <Field className="gap-2">
              <FieldLabel htmlFor="place-address">详细地址（选填）</FieldLabel>
              <Input
                id="place-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                maxLength={200}
                disabled={busy}
                placeholder="街道、楼栋或门牌号"
              />
            </Field>
            <Field className="gap-2">
              <FieldLabel htmlFor="place-memory">回忆（选填）</FieldLabel>
              <Textarea
                id="place-memory"
                value={memory}
                onChange={(e) => setMemory(e.target.value)}
                maxLength={2000}
                disabled={busy}
                placeholder="在这里，有什么值得记住的事？"
              />
            </Field>
            {error && (
              <FieldError>
                {error.message}
                {error instanceof ApiError && error.status === 409 && (
                  <Button type="button" variant="link" onClick={onReload}>
                    重新读取
                  </Button>
                )}
              </FieldError>
            )}
          </FieldGroup>
          <DialogFooter>
            {place && (
              <AlertDialog>
                <AlertDialogTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      className="sm:mr-auto"
                    />
                  }
                >
                  <Trash2 data-icon="inline-start" />
                  删除
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>删除地点？</AlertDialogTitle>
                    <AlertDialogDescription className="wrap-anywhere">
                      将删除「{place.name}
                      」这段时间的地址和回忆，地图上的小旗会保留。
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>取消</AlertDialogCancel>
                    <AlertDialogAction onClick={() => void submit(true)}>
                      确认删除
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={busy}
            >
              取消
            </Button>
            <Button type="submit" disabled={invalid}>
              {busy ? "处理中…" : "保存地点"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
