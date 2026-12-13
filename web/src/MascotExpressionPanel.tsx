import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "motion/react";
import type { BoopFace } from "boopface";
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
}: {
  item: Expression;
  rule: ExpressionRule;
  onChange: (rule: ExpressionRule) => void;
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
    <DropdownMenu>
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

function ExpressionEditor({
  appearance,
  theme,
  item,
  playing,
  onPlay,
  onStop,
}: Props & {
  item: Expression;
  playing: boolean;
  onPlay: () => void;
  onStop: (item: Expression) => void;
}) {
  const face = useRef<BoopFace>(null);
  const action = item.value;
  const value = appearance.expressions[action] ?? item.initial;
  const rule = appearance.rules[action] ?? defaultRule(action);
  const range = expressionRange(item);
  const { label, text, hint } = timing(item, value, !!useReducedMotion());
  const previewLabel = (playing ? "停止" : "预览") + item.label;

  useLayoutEffect(() => {
    const avatar = face.current!;
    avatar.setView("3d");
    avatar.setPointerFollow(false);
    avatar.setIdleGaze(false);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const avatar = face.current!;
    let frame: number;
    let stop: (() => void) | undefined;
    function preview() {
      // The skin is invisible during its first paint. Offscreen faces pause rendering.
      if (avatar.hasAttribute("data-preparing")) {
        const { top, bottom } = avatar.getBoundingClientRect();
        if (top < window.innerHeight && bottom > 0) {
          frame = requestAnimationFrame(preview);
          return;
        }
      }
      stop = startActivity(avatar, action, { [action]: value }, () =>
        onStop(item),
      );
    }
    frame = requestAnimationFrame(preview);
    return () => {
      cancelAnimationFrame(frame);
      stop?.();
    };
  }, [playing, item, action, value, onStop]);

  function reset() {
    if (playing) onStop(item);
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
    <Field
      orientation="horizontal"
      aria-label={item.label}
      className="min-w-0 flex-col gap-1 rounded-xl border border-border bg-card px-3 py-2 @min-[540px]/field-group:flex-row @min-[540px]/field-group:gap-3"
    >
      <Button
        type="button"
        variant="ghost"
        className="relative size-16 p-0"
        aria-label={previewLabel}
        title={previewLabel}
        onClick={() => (playing ? onStop(item) : onPlay())}
      >
        <boop-face
          ref={face}
          size="64"
          skin={appearance.skins[theme] ?? undefined}
          motion="auto"
          wake-on="manual"
          color="#08090b"
          className="pointer-events-none"
          aria-hidden="true"
        />
        <span className="absolute -right-0.5 bottom-0 grid size-5 place-items-center rounded-full border border-border bg-background shadow-xs">
          {playing ? (
            <Square className="size-2.5" fill="currentColor" />
          ) : (
            <Play className="size-2.5" fill="currentColor" />
          )}
        </span>
      </Button>
      <div className="w-full min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <FieldTitle>{item.label}</FieldTitle>
          <Switch
            size="sm"
            aria-label={"启用" + item.label}
            checked={rule.enabled}
            onCheckedChange={(enabled) => configure({ ...rule, enabled })}
          />
        </div>
        <div className="mt-1 flex items-center justify-between gap-1">
          <span className="text-xs text-muted-foreground tabular-nums">
            {hint}
          </span>
          {text && (
            <span
              className="shrink-0 text-xs font-medium tabular-nums"
              title={label}
            >
              {item.kind === "hold" && (
                <span className="hidden @min-[540px]/field-group:inline">
                  停留{" "}
                </span>
              )}
              {text}
            </span>
          )}
        </div>
        {range && (
          <Slider
            className="flex h-7 items-center"
            aria-label={item.label + label}
            aria-valuetext={text}
            {...range}
            value={value}
            onValueChange={(next) => {
              if (playing) onStop(item);
              appearance.setExpressions({
                ...appearance.expressions,
                [action]: Number(next),
              });
            }}
          />
        )}
        <div className="flex h-6 items-center justify-between gap-1">
          <ScenePicker item={item} rule={rule} onChange={configure} />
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
  );
}

export default function MascotExpressionPanel(props: Props) {
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState<readonly Expression[]>([]);
  const stop = useCallback(
    (item: Expression) =>
      setPlaying((current) => current.filter((entry) => entry !== item)),
    [],
  );

  return (
    <Collapsible
      className="mascot-expression-section @container"
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setPlaying(next && !reduced ? expressions : []);
      }}
    >
      <div className="flex items-center gap-2">
        <FieldTitle>表情</FieldTitle>
        <span className="text-xs text-muted-foreground">
          {expressions.length} 种
          <span className="hidden @min-[440px]:inline"> · 自动保存到本机</span>
        </span>
        <div className="ms-auto flex items-center gap-1">
          {open && (
            <Button
              variant="link"
              type="button"
              size="sm"
              onClick={() => setPlaying(playing.length ? [] : expressions)}
            >
              {playing.length ? (
                <Square data-icon="inline-start" />
              ) : (
                <Play data-icon="inline-start" />
              )}
              {playing.length ? "停止全部" : "全部预览"}
            </Button>
          )}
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
      <CollapsibleContent>
        <p className="pt-2 text-xs leading-relaxed text-muted-foreground">
          开关控制实际触发，关闭后仍可预览。同一场景有多种表情时随机播放一种。
          {reduced && "已开启减少动态效果，需手动预览，每个动作只播放一次。"}
        </p>
        {expressionGroups.map(({ label, items }) => {
          const active = items.some((item) => playing.includes(item));
          return (
            <section key={label} aria-label={label} className="pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium">{label}</h3>
                <Button
                  variant="ghost"
                  size="xs"
                  type="button"
                  aria-label={(active ? "停止" : "预览") + label + "组"}
                  onClick={() =>
                    setPlaying((current) =>
                      active
                        ? current.filter((item) => !items.includes(item))
                        : [...current, ...items],
                    )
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
              <FieldGroup className="grid grid-cols-2 gap-2 pt-2 @min-[810px]:grid-cols-3">
                {items.map((item) => (
                  <ExpressionEditor
                    key={item.value}
                    {...props}
                    item={item}
                    playing={playing.includes(item)}
                    onPlay={() => setPlaying((current) => [...current, item])}
                    onStop={stop}
                  />
                ))}
              </FieldGroup>
            </section>
          );
        })}
      </CollapsibleContent>
    </Collapsible>
  );
}
