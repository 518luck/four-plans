import { useRef, useState } from "react";
import {
  ArrowRight,
  Bell,
  CigaretteOff,
  MessageCircleHeart,
  Route,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Step } from "./ChatPrinciple";
import { LoopControls, useLoopPlayback } from "./LoopPlayback";
import { diaryExtensions, mascotExtensions } from "./MascotExtensions";
import { reminderExtension } from "./FeishuReminderExtension";
import { adviceExtension } from "./QuitAdviceExtension";
import { outsideRoutes, type RouteId } from "./outsideRoutes";
import "./outside-extensions.css";

type ExtensionGroup = { name: string; icon: typeof Bell; paths: RouteId[] };
const groups: ExtensionGroup[] = [
  {
    name: mascotExtensions.care.title,
    icon: MessageCircleHeart,
    paths: ["outsideCare"],
  },
  ...diaryExtensions.map<ExtensionGroup>(({ label, Icon, field }) => ({
    name: label,
    icon: Icon,
    paths:
      field === "careDiary"
        ? ["outsideDiary", "outsideWrite"]
        : ["outsidePersonal"],
  })),
  {
    name: reminderExtension.title,
    icon: Bell,
    paths: ["outsidePlan", "outsideFollowup"],
  },
  {
    name: adviceExtension.title,
    icon: CigaretteOff,
    paths: ["outsideAdvice", "outsideRescue"],
  },
];

export default function OutsideExtensions({
  description,
}: {
  description: string;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [route, select] = useState<RouteId>("outsideCare");
  const group = groups.find((g) => g.paths.includes(route))!;
  const { name, summary } = outsideRoutes[route];
  return (
    <div className="outside-extensions">
      <div
        ref={menu}
        role="group"
        aria-label="选择循环外扩展"
        className="outside-menu"
      >
        {groups.map(({ name, icon: Icon, paths }) => (
          <button
            type="button"
            key={name}
            aria-pressed={paths.includes(route)}
            onClick={() => select(paths[0])}
          >
            <Icon aria-hidden="true" className="size-4" />
            {name}
          </button>
        ))}
      </div>
      <div className="my-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        {group.paths.length > 1 && (
          <div role="group" aria-label="选择线路" className="flex gap-1.5">
            {group.paths.map((id) => (
              <Button
                key={id}
                size="sm"
                variant={id === route ? "default" : "outline"}
                aria-pressed={id === route}
                onClick={() => select(id)}
              >
                {outsideRoutes[id].name}
              </Button>
            ))}
          </div>
        )}
        <p className="min-w-48 flex-1 text-[13px] text-secondary-foreground">
          {summary}
        </p>
      </div>
      <RoutePlayer
        key={route}
        route={route}
        select={(id) => {
          select(id);
          menu.current?.scrollIntoView({ block: "nearest" });
        }}
      />
      <div className="mt-3">
        <Step
          key={route}
          step={route}
          title="线路依据"
          guide={name + "的关键源码片段，行号对应当前构建版本。"}
        >
          <p className="text-xs text-muted-foreground">{description}</p>
        </Step>
      </div>
    </div>
  );
}

function RoutePlayer({
  route,
  select,
}: {
  route: RouteId;
  select: (route: RouteId) => void;
}) {
  const { name, steps } = outsideRoutes[route];
  const player = useRef<HTMLDivElement>(null);
  const playback = useLoopPlayback(steps.length);
  const { index, seek } = playback;
  const step = steps[index];
  const link = step.link;
  return (
    <section className="outside-route" aria-label={name + "线路"}>
      <ol className="outside-map" aria-label="执行顺序与分支">
        {steps.map(({ title, branch }, i) => (
          <li key={title} data-progress={i <= index}>
            <button
              type="button"
              aria-current={i === index ? "step" : undefined}
              onClick={() => {
                seek(i);
                requestAnimationFrame(() =>
                  player.current?.scrollIntoView({ block: "nearest" }),
                );
              }}
            >
              <span className="outside-node">
                <b>{i + 1}</b>
                {title}
              </span>
              {branch && (
                <span className="outside-branch">
                  <span>{branch[0]}</span>
                  <strong>{branch[1]}</strong>
                </span>
              )}
            </button>
          </li>
        ))}
      </ol>
      <div ref={player} className="outside-player">
        <div className="flex items-center gap-2 text-xs font-medium text-primary">
          <Route className="size-4" aria-hidden="true" />
          线路示意
          <span className="ml-auto tabular-nums">
            第 {index + 1} / {steps.length} 步
          </span>
        </div>
        <div aria-live="polite" aria-atomic="true" className="flex-1">
          <h3 className="mb-2 text-lg font-semibold">{step.title}</h3>
          <p className="text-sm leading-6 text-secondary-foreground">
            {step.detail}
          </p>
          {link && (
            <Button
              size="sm"
              variant="outline"
              className="mt-4"
              onClick={() => select(link)}
            >
              查看{outsideRoutes[link].name}线路 <ArrowRight />
            </Button>
          )}
        </div>
        <LoopControls {...playback} />
      </div>
    </section>
  );
}
