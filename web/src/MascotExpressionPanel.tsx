import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "motion/react";
import { type BoopFace, type BoopFaceSkin } from "boopface";
import {
  ChevronDown,
  ChevronRight,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldTitle } from "@/components/ui/field";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  defaultRule,
  expressionGroups,
  expressions,
  expressionRange,
  sceneLabels,
  sceneOptions,
  startActivity,
  type Expression,
  type ExpressionRule,
} from "./mascotExpressions";
import type { MascotAppearance, MascotTheme } from "./useMascotAppearance";

type Props = { appearance: MascotAppearance; theme: MascotTheme };

function ScenePicker({
  item,
  rule,
  onChange,
  onOpen,
}: {
  item: Expression;
  rule: ExpressionRule;
  onChange: (rule: ExpressionRule) => void;
  onOpen?: () => void;
}) {
  const options = sceneOptions(item);
  if (!options.length)
    return (
      <span className="text-xs text-muted-foreground">
        {item.kind === "idle"
          ? "空闲时环顾"
          : item.kind === "sleep"
            ? "无操作后入睡"
            : "点击或按键唤醒"}
      </span>
    );
  const selected = rule.scenes.map((scene) => sceneLabels[scene]);
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) onOpen?.();
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-w-0 px-0"
            aria-label={item.label + "触发场景"}
            title={selected.join("、")}
          />
        }
      >
        <span className="truncate">
          {selected[0]}
          {selected.length > 1 ? " +" + (selected.length - 1) : ""}
        </span>
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>触发场景 · 至少选一项</DropdownMenuLabel>
          {options.map((scene) => {
            const checked = rule.scenes.includes(scene);
            return (
              <DropdownMenuCheckboxItem
                key={scene}
                checked={checked}
                disabled={checked && selected.length === 1}
                closeOnClick={false}
                onCheckedChange={(next) =>
                  onChange({
                    ...rule,
                    scenes: next
                      ? [...rule.scenes, scene]
                      : rule.scenes.filter((value) => value !== scene),
                  })
                }
              >
                {sceneLabels[scene]}
              </DropdownMenuCheckboxItem>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function timing(item: Expression, value: number, reduced: boolean) {
  switch (item.kind) {
    case "hold":
      return {
        label: item.detail + "停留时间",
        text: value + " 秒",
        hint: "全程约 " + (value + item.baseMs / 1000).toFixed(1) + " 秒",
      };
    case "repeat":
      return {
        label: "播放次数",
        text: value + " 次",
        hint:
          "全程约 " +
          (((reduced ? 1 : value) * item.baseMs) / 1000).toFixed(1) +
          " 秒",
      };
    case "activity":
      return {
        label: "播放上限",
        text: value ? value + " 秒" : "自动",
        hint: value ? "播放上限" : "跟随实际状态",
      };
    case "sleep":
      return { label: "入睡前等待", text: value + " 秒", hint: "空闲时长" };
    case "idle":
      return { label: "", text: "", hint: "自然眨眼，左右看" };
    case "wake":
      return { label: "", text: "", hint: "预览会先入睡" };
  }
}

type Preview = {
  item: Expression;
  group?: Expression[];
};

function PreviewFace({
  skin,
  preview,
  value,
  onFinish,
}: {
  skin: BoopFaceSkin | null;
  preview: Preview | null;
  value: number;
  onFinish: () => void;
}) {
  const face = useRef<BoopFace>(null);

  useLayoutEffect(() => {
    const avatar = face.current!;
    avatar.setView("3d");
    avatar.setPointerFollow(false);
    avatar.setIdleGaze(false);
  }, []);

  useEffect(() => {
    if (!preview) return;
    const action = preview.item.value;
    const avatar = face.current!;
    let frame: number;
    let stop: (() => void) | undefined;
    function play() {
      // The skin is invisible during its first paint. Offscreen faces pause rendering.
      if (avatar.hasAttribute("data-preparing")) {
        const { top, bottom } = avatar.getBoundingClientRect();
        if (top < window.innerHeight && bottom > 0) {
          frame = requestAnimationFrame(play);
          return;
        }
      }
      stop = startActivity(avatar, action, { [action]: value }, onFinish);
    }
    frame = requestAnimationFrame(play);
    return () => {
      cancelAnimationFrame(frame);
      stop?.();
    };
  }, [preview, value, onFinish]);

  return (
    <boop-face
      ref={face}
      size="96"
      skin={skin ?? undefined}
      motion="auto"
      wake-on="manual"
      color="#08090b"
      className="pointer-events-none"
      aria-hidden="true"
    />
  );
}

function ExpressionEditor({
  appearance,
  theme,
  reduced,
  item,
  preview,
  onPlay,
  onStop,
  onFinish,
}: Props & {
  reduced: boolean;
  item: Expression;
  preview: Preview | null;
  onPlay: () => void;
  onStop: () => void;
  onFinish: () => void;
}) {
  const skin = appearance.skins[theme];
  const action = item.value;
  const value = appearance.expressions[action] ?? item.initial;
  const rule = appearance.rules[action] ?? defaultRule(action);
  const range = expressionRange(item);
  const { label, text, hint } = timing(item, value, reduced);
  const playing = !!preview;
  const previewLabel = (playing ? "停止" : "预览") + item.label;

  function reset() {
    if (playing) onStop();
    const settings = { ...appearance.expressions };
    const rules = { ...appearance.rules };
    delete settings[action];
    delete rules[action];
    appearance.setExpressions(settings, rules);
  }

  function configure(next: ExpressionRule) {
    appearance.setExpressions(appearance.expressions, {
      ...appearance.rules,
      [action]: next,
    });
  }

  return (
    <FieldGroup className="min-w-0 self-start rounded-xl border border-border bg-card p-3">
      <Field
        orientation="horizontal"
        className="flex-row @min-[640px]/panel:flex-col"
      >
        <Button
          type="button"
          variant="ghost"
          className="relative size-24 p-0"
          aria-label={previewLabel}
          onClick={playing ? onStop : onPlay}
        >
          <PreviewFace
            skin={skin}
            preview={preview}
            value={value}
            onFinish={onFinish}
          />
          <span className="absolute right-0 bottom-0 grid size-6 place-items-center rounded-full border border-border bg-background shadow-xs">
            {playing ? <Square /> : <Play />}
          </span>
        </Button>
        <div className="flex w-full min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <FieldTitle>{item.label}</FieldTitle>
            <Switch
              size="sm"
              aria-label={"启用" + item.label}
              checked={rule.enabled}
              onCheckedChange={(enabled) => configure({ ...rule, enabled })}
            />
          </div>
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs text-muted-foreground tabular-nums">
              {hint}
            </span>
            {text && (
              <span
                className="shrink-0 text-xs font-medium tabular-nums"
                title={label}
              >
                {item.kind === "hold" && (
                  <span className="hidden @min-[240px]/field-group:inline">
                    停留{" "}
                  </span>
                )}
                {text}
              </span>
            )}
          </div>
          {range && (
            <Slider
              className="flex h-5 items-center [&_[data-slot=slider-thumb]]:size-3.5"
              aria-label={item.label + label}
              aria-valuetext={text}
              {...range}
              value={value}
              onValueChange={(next) => {
                if (playing) onStop();
                appearance.setExpressions({
                  ...appearance.expressions,
                  [action]: Number(next),
                });
              }}
            />
          )}
          <div className="flex h-6 items-center justify-between gap-1">
            <ScenePicker
              onOpen={preview?.group ? onStop : undefined}
              item={item}
              rule={rule}
              onChange={configure}
            />
            {(value !== item.initial || appearance.rules[action]) && (
              <Button
                variant="ghost"
                size="icon-xs"
                type="button"
                aria-label={item.label + "恢复默认"}
                title="恢复此表情的默认设置"
                onClick={reset}
              >
                <RotateCcw />
              </Button>
            )}
          </div>
        </div>
      </Field>
    </FieldGroup>
  );
}

export default function MascotExpressionPanel(props: Props) {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const [selected, setSelected] = useState(expressions[0]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const item = preview?.item ?? selected;
  const stop = useCallback(() => {
    setSelected(item);
    setPreview(null);
  }, [item]);
  const finish = useCallback(() => {
    const group = preview?.group;
    const next = group?.[group.indexOf(item) + 1];
    if (next) setPreview({ item: next, group });
    else stop();
  }, [preview, item, stop]);

  return (
    <Collapsible
      className="mascot-expression-section @container/panel"
      onOpenChange={(open) => {
        if (open) setMounted(true);
        else stop();
      }}
    >
      <div className="flex items-center gap-2">
        <FieldTitle>表情</FieldTitle>
        <span className="text-xs text-muted-foreground">
          {expressions.length} 种
          <span className="hidden @min-[440px]:inline"> · 自动保存到本机</span>
        </span>
        <div className="ms-auto flex items-center gap-1">
          <CollapsibleTrigger
            render={<Button type="button" variant="ghost" size="sm" />}
          >
            配置表情
            <ChevronRight
              data-icon="inline-end"
              className="transition-transform group-aria-expanded/button:rotate-90 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
        </div>
      </div>
      <CollapsibleContent keepMounted={mounted} style={{ transition: "none" }}>
        <p className="pt-2 text-xs leading-relaxed text-muted-foreground">
          点击表情名称预览并调整设置。停用的表情仍可预览，同一场景随机播放一种已启用的表情。
          {reduced && "已开启减少动态效果，每个动作只播放一次。"}
        </p>
        <div className="grid gap-4 pt-3 @min-[640px]:grid-cols-[15rem_minmax(0,1fr)] @min-[900px]:grid-cols-[18rem_minmax(0,1fr)]">
          <ExpressionEditor
            {...props}
            reduced={!!reduced}
            item={item}
            preview={preview}
            onPlay={() => setPreview({ item })}
            onStop={stop}
            onFinish={finish}
          />
          <div className="flex max-h-[42dvh] min-w-0 flex-col gap-3 overflow-y-auto px-1 pb-1 @min-[640px]:max-h-[29rem]">
            {expressionGroups.map(({ label, items }) => {
              const active = preview?.group === items;
              return (
                <section key={label} aria-label={label}>
                  <div className="flex items-center justify-between pb-1.5">
                    <h3 className="text-sm font-medium">{label}</h3>
                    <Button
                      variant="ghost"
                      size="xs"
                      type="button"
                      aria-label={(active ? "停止" : "预览") + label + "组"}
                      onClick={
                        active
                          ? stop
                          : () => setPreview({ item: items[0], group: items })
                      }
                    >
                      {active ? (
                        <Square data-icon="inline-start" />
                      ) : (
                        <Play data-icon="inline-start" />
                      )}
                      {active ? "停止本组" : "预览本组"}
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {items.map((option) => {
                      const disabled =
                        props.appearance.rules[option.value]?.enabled === false;
                      return (
                        <Button
                          key={option.value}
                          type="button"
                          size="sm"
                          variant={item === option ? "default" : "outline"}
                          aria-pressed={item === option}
                          aria-description={
                            disabled ? "已停用，仍可预览" : undefined
                          }
                          className={disabled ? "opacity-50" : undefined}
                          onClick={() => setPreview({ item: option })}
                        >
                          {option.label}
                        </Button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
