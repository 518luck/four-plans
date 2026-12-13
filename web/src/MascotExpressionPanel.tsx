import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "motion/react";
import type { BoopFace } from "boopface";
import { ChevronRight, Play, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Field, FieldGroup, FieldTitle } from "@/components/ui/field";
import { Slider } from "@/components/ui/slider";
import {
  expressions,
  expressionRange,
  playExpression,
  type Expression,
} from "./mascotExpressions";
import type { MascotAppearance, MascotTheme } from "./useMascotAppearance";

type Props = { appearance: MascotAppearance; theme: MascotTheme };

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
  const hold = item.unit === "秒";
  const reduced = useReducedMotion();
  const seconds = hold
    ? value + item.baseMs / 1000
    : ((reduced ? 1 : value) * item.baseMs) / 1000;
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
    let active = true;
    void playExpression(avatar, action, { [action]: value }).then(() => {
      if (active) onStop(item);
    });
    return () => {
      active = false;
      avatar.reset();
    };
  }, [playing, item, action, value, onStop]);

  function update(next: number) {
    if (playing) onStop(item);
    appearance.setExpressions({ ...appearance.expressions, [action]: next });
  }

  return (
    <Field
      orientation="horizontal"
      aria-label={item.label}
      className="min-w-0 flex-col gap-1 rounded-xl border border-border bg-card p-2 @min-[520px]/field-group:flex-row @min-[520px]/field-group:gap-3 @min-[520px]/field-group:px-3"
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
          <span
            className="text-sm tabular-nums"
            title={hold ? item.detail + "停留时间" : "播放次数"}
          >
            {hold && (
              <span className="hidden text-xs text-muted-foreground @min-[520px]/field-group:inline">
                停留{" "}
              </span>
            )}
            {value} {item.unit}
          </span>
        </div>
        <Slider
          className="flex h-7 items-center"
          aria-label={
            hold
              ? item.label + "的" + item.detail + "停留时间"
              : item.detail + "播放次数"
          }
          aria-valuetext={value + " " + item.unit}
          {...expressionRange(item)}
          value={value}
          onValueChange={(next) => update(Number(next))}
        />
        <div className="flex h-5 items-center justify-between gap-1">
          <span className="text-xs text-muted-foreground tabular-nums">
            全程约 {seconds.toFixed(1)} 秒
          </span>
          {value !== item.initial && (
            <Button
              variant="ghost"
              size="icon-xs"
              type="button"
              aria-label={item.label + "恢复默认"}
              title="恢复默认"
              onClick={() => update(item.initial)}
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
  const stop = useCallback((item: Expression) => {
    setPlaying((current) => current.filter((entry) => entry !== item));
  }, []);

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
        <span className="hidden text-xs text-muted-foreground @min-[420px]:inline">
          {expressions.length} 种 · 自动保存到本机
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
        <FieldGroup className="grid grid-cols-2 gap-2 pt-2 @min-[780px]:grid-cols-3">
          {expressions.map((item) => (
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
        {reduced && (
          <p className="text-xs text-muted-foreground">
            已开启减少动态效果，手动预览时每个动作只播放一次。
          </p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
