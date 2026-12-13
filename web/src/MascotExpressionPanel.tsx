import { useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import type { BoopFace } from "boopface";
import { ChevronRight, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Slider } from "@/components/ui/slider";
import SelectField from "./SelectField";
import {
  expressions,
  expressionRange,
  playExpression,
  type Expression,
} from "./mascotExpressions";
import type { MascotAppearance, MascotTheme } from "./useMascotAppearance";

type Props = { appearance: MascotAppearance; theme: MascotTheme };

function ExpressionEditor({ appearance, theme }: Props) {
  const [action, setAction] = useState<Expression["value"]>("success");
  const [playing, setPlaying] = useState(false);
  const face = useRef<BoopFace>(null);
  const item = expressions.find((entry) => entry.value === action)!;
  const value = appearance.expressions[action] ?? item.initial;
  const hold = item.unit === "秒";
  const label = hold ? item.detail + "停留时间" : item.detail + "播放次数";
  const reduced = useReducedMotion();
  const seconds = hold
    ? value + item.baseMs / 1000
    : ((reduced ? 1 : value) * item.baseMs) / 1000;

  useLayoutEffect(() => {
    const avatar = face.current!;
    avatar.setView("3d");
    avatar.setPointerFollow(false);
    avatar.setIdleGaze(false);
    return () => {
      avatar.reset();
    };
  }, []);

  function stop() {
    face.current?.reset();
    setPlaying(false);
  }

  function update(next: number) {
    stop();
    appearance.setExpressions({ ...appearance.expressions, [action]: next });
  }

  return (
    <div className="flex flex-col gap-4 pb-2 pt-4 sm:flex-row sm:items-center sm:gap-6">
      <div className="flex shrink-0 items-center justify-center gap-3 sm:flex-col sm:gap-1">
        <boop-face
          ref={face}
          size="84"
          skin={appearance.skins[theme] ?? undefined}
          motion="auto"
          color="#08090b"
          className="pointer-events-none"
          aria-hidden="true"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (playing) return stop();
            setPlaying(true);
            void playExpression(
              face.current!,
              action,
              appearance.expressions,
            ).then(() => setPlaying(false));
          }}
        >
          {playing ? (
            <Square data-icon="inline-start" />
          ) : (
            <Play data-icon="inline-start" />
          )}
          {playing ? "停止" : "预览"}
        </Button>
      </div>
      <FieldGroup className="min-w-0 gap-3">
        <div className="grid items-start gap-4 sm:grid-cols-[minmax(8rem,1fr)_2fr] sm:gap-6">
          <Field className="min-w-0 gap-2">
            <FieldLabel htmlFor="mascot-expression">选择表情</FieldLabel>
            <SelectField
              id="mascot-expression"
              items={expressions}
              value={action}
              onValueChange={(next) => {
                stop();
                setAction(next);
              }}
            />
          </Field>
          <Field className="min-w-0 gap-2">
            <div className="flex items-center justify-between gap-2">
              <FieldTitle>{label}</FieldTitle>
              <span className="text-sm font-medium tabular-nums">
                {value} {item.unit}
              </span>
            </div>
            <Slider
              className="flex h-9 items-center"
              aria-label={label}
              aria-valuetext={value + " " + item.unit}
              {...expressionRange(item)}
              value={value}
              onValueChange={(next) => update(Number(next))}
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-xs text-muted-foreground">
            完整动画约 {seconds.toFixed(1)} 秒（含过渡）
          </span>
          <Button
            variant="link"
            size="xs"
            type="button"
            disabled={value === item.initial}
            onClick={() => update(item.initial)}
          >
            恢复默认
          </Button>
        </div>
        {!hold && reduced && (
          <span className="text-xs text-muted-foreground">
            已开启减少动态效果，只播放一次。
          </span>
        )}
      </FieldGroup>
    </div>
  );
}

export default function MascotExpressionPanel(props: Props) {
  return (
    <Collapsible className="mascot-expression-section">
      <div className="flex items-center gap-3">
        <FieldTitle>表情</FieldTitle>
        <span className="text-xs text-muted-foreground">
          {expressions.length} 种 · 自动保存到本机
        </span>
        <CollapsibleTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ms-auto"
            />
          }
        >
          配置表情
          <ChevronRight
            data-icon="inline-end"
            className="transition-transform group-aria-expanded/button:rotate-90 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <ExpressionEditor {...props} />
      </CollapsibleContent>
    </Collapsible>
  );
}
