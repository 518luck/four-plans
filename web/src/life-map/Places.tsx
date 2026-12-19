import { ArrowLeft, MapPin, MapPinned, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import type { LifeMapPlace } from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mts";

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
