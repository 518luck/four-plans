import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function useLoopPlayback(length: number) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = index === length - 1;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      setIndex(index + 1);
      if (index + 2 === length) setPlaying(false);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [playing, index, length]);

  function seek(next: number) {
    setPlaying(false);
    setIndex(next);
  }

  function toggle() {
    if (last) setIndex(0);
    setPlaying(!playing);
  }

  return { index, playing, last, seek, toggle, pause: () => setPlaying(false) };
}

export function LoopControls({
  index,
  playing,
  last,
  seek,
  toggle,
}: ReturnType<typeof useLoopPlayback>) {
  return (
    <div className="loop-controls flex items-center gap-2">
      <Button className="mr-auto" variant="ghost" size="sm" onClick={toggle}>
        {last ? <RotateCcw /> : playing ? <Pause /> : <Play />}
        {last ? "重播" : playing ? "暂停" : "播放"}
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={!index}
        onClick={() => seek(index - 1)}
      >
        <ArrowLeft /> 上一步
      </Button>
      <Button size="sm" disabled={last} onClick={() => seek(index + 1)}>
        下一步 <ArrowRight />
      </Button>
    </div>
  );
}
