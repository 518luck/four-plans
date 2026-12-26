import { errorFields, logger } from "../../shared/logger.ts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "motion/react";
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  Lightbulb,
  Pause,
  Play,
  Wind,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible";
import { Slider } from "@/components/ui/slider";
import {
  advanceLungProgress,
  LUNG_CYCLE_MS,
  lungFrame,
  lungStages,
} from "./quitLungTimeline";
import type { createLungScene } from "./quitLungScene";
import lungPoster from "./assets/quit-lung.avif";

export default function QuitLungDemo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const inView = useInView(canvas, { amount: 0.4 });
  const reduced = useReducedMotion();
  const [scene, setScene] = useState<ReturnType<typeof createLungScene>>();
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(!reduced);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState(0);
  const { stage, exposure } = lungFrame(progress);
  const current = lungStages[stage];

  useEffect(() => {
    let active = true;
    let model: ReturnType<typeof createLungScene> | undefined;
    void import("./quitLungScene")
      .then(({ createLungScene }) => {
        if (!active || !canvas.current) return;
        model = createLungScene(canvas.current);
        setScene(model);
      })
      .catch((error) => {
        if (!active) return;
        logger.warn({ event: "quit.lung_scene_failed", ...errorFields(error) });
        setFailed(true);
      });
    return () => {
      active = false;
      model?.dispose();
    };
  }, []);

  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);

  useEffect(() => {
    if (!scene || !playing || !inView) return;
    let last = performance.now();
    let frame: number;
    function resetClock() {
      last = performance.now();
    }
    function update(now: number) {
      const delta = now - last;
      if (!document.hidden && delta >= 1000 / 30 - 1) {
        last = now;
        setProgress((value) => advanceLungProgress(value, delta));
      }
      frame = requestAnimationFrame(update);
    }
    document.addEventListener("visibilitychange", resetClock);
    frame = requestAnimationFrame(update);
    return () => {
      document.removeEventListener("visibilitychange", resetClock);
      cancelAnimationFrame(frame);
    };
  }, [scene, playing, inView]);

  useLayoutEffect(() => {
    scene?.draw(
      reduced ? 0 : ((progress / 100) * LUNG_CYCLE_MS) / 1000,
      exposure,
    );
  }, [scene, reduced, progress, exposure]);

  function seek(value: number) {
    setPlaying(false);
    setReading(false);
    setProgress(value);
  }

  const Icon = playing ? Pause : Play;
  const action = playing ? "暂停" : "播放";
  return (
    <section className="quit-lungs" aria-label="肺部变化演示">
      {failed ? (
        <div className="quit-section-count">
          3D 肺部演示暂不可用，仍可切换阶段阅读下方内容。
        </div>
      ) : (
        <div className="quit-lungs-view" aria-hidden="true">
          {!scene && <img src={lungPoster} alt="" fetchPriority="high" />}
          <canvas ref={canvas} />
        </div>
      )}
      <div className="quit-lungs-content">
        <div className="flex items-center justify-between gap-2">
          <h2>
            <Wind size={16} aria-hidden="true" />
            肺部变化
          </h2>
          {!failed && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!scene}
              onClick={() => {
                setReading(false);
                if (progress === 100) setProgress(0);
                setPlaying(!playing);
              }}
            >
              <Icon data-icon="inline-start" />
              {action}
            </Button>
          )}
        </div>
        <div className="quit-lungs-caption">
          <h3>{current.title}</h3>
          <p>{current.description}</p>
          <p className="quit-lungs-tip">
            <Lightbulb size={16} aria-hidden="true" />
            <span>{current.tip}</span>
          </p>
        </div>
        {!failed && (
          <Slider
            aria-label="肺部演示进度"
            aria-valuetext={
              current.label + "，演示进度 " + Math.round(progress) + "%"
            }
            value={Math.round(progress)}
            onPointerDownCapture={() => setPlaying(false)}
            onValueChange={(value) => {
              if (typeof value === "number") seek(value);
            }}
          />
        )}
        <div className="quit-lungs-marks">
          {lungStages.map(({ label }, index) => (
            <Button
              key={label}
              type="button"
              variant="ghost"
              size="sm"
              aria-current={index === stage ? "step" : undefined}
              onClick={() => seek(index * 50)}
            >
              {label}
            </Button>
          ))}
        </div>
        <Collapsible
          className="quit-lungs-reading"
          open={reading}
          onOpenChange={(open) => {
            if (open) setPlaying(false);
            setReading(open);
          }}
        >
          <CollapsibleTrigger type="button">
            <BookOpen size={16} aria-hidden="true" />
            <span>{current.article.title}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <article aria-label={current.article.title}>
              {current.article.paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              <a href={current.article.url} target="_blank" rel="noreferrer">
                {current.article.source}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </article>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </section>
  );
}
