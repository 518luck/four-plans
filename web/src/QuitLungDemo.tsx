import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "motion/react";
import { Pause, Play, RotateCcw, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { lungFrame, lungStages } from "./quitLungTimeline";
import type { createLungScene } from "./quitLungScene";

const DURATION_MS = 16_000;

export default function QuitLungDemo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const inView = useInView(canvas, { amount: 0.4 });
  const reduced = useReducedMotion();
  const [scene, setScene] = useState<ReturnType<typeof createLungScene>>();
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(!reduced);
  const [progress, setProgress] = useState(0);
  const { stage, exposure } = lungFrame(progress);
  const current = lungStages[stage];
  const ended = progress >= 100;

  useEffect(() => {
    let active = true;
    let model: ReturnType<typeof createLungScene> | undefined;
    void import("./quitLungScene")
      .then(({ createLungScene }) => {
        if (!active || !canvas.current) return;
        model = createLungScene(canvas.current);
        setScene(model);
      })
      .catch(() => {
        if (active) setFailed(true);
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
    if (!scene || !playing || !inView || ended) return;
    let last = performance.now();
    let frame: number;
    function update(now: number) {
      const delta = now - last;
      if (delta >= 1000 / 30 - 1) {
        last = now;
        setProgress((value) =>
          Math.min(100, value + (100 * Math.min(delta, 100)) / DURATION_MS),
        );
      }
      frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [scene, playing, inView, ended]);

  useEffect(() => {
    scene?.draw(
      reduced ? 0 : ((progress / 100) * DURATION_MS) / 1000,
      exposure,
    );
  }, [scene, reduced, progress, exposure]);

  function seek(value: number) {
    setPlaying(false);
    setProgress(value);
  }

  if (failed)
    return (
      <p className="quit-section-count">
        3D 肺部演示暂不可用，可在下方图集中对比肺部变化。
      </p>
    );

  const Icon = ended ? RotateCcw : playing ? Pause : Play;
  const action = ended ? "重播" : playing ? "暂停" : "播放";
  return (
    <section
      className="quit-lungs"
      aria-label="肺部变化演示"
      data-stage={stage}
    >
      <div className="quit-lungs-view" aria-hidden="true">
        <canvas ref={canvas} />
      </div>
      <div className="quit-lungs-content">
        <div className="flex items-center justify-between gap-2">
          <h2>
            <ScanLine size={16} aria-hidden="true" />
            肺部变化 · 3D 示意
          </h2>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!scene}
            onClick={() => {
              if (ended) setProgress(0);
              setPlaying(ended || !playing);
            }}
          >
            <Icon data-icon="inline-start" />
            {action}
          </Button>
        </div>
        <div className="quit-lungs-caption">
          <h3>{current.title}</h3>
          <p>{current.description}</p>
        </div>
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
        <small>仅作科普演示，不代表你的肺部状况。</small>
      </div>
    </section>
  );
}
