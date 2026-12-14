import { useEffect, useEffectEvent, useRef } from "react";
import { init, use, graphic, type ECharts } from "echarts/core";
import { PieChart, type PieSeriesOption } from "echarts/charts";
import { SVGRenderer } from "echarts/renderers";
import { useReducedMotion } from "motion/react";
import type { categoryRanking } from "./savings";

use([PieChart, SVGRenderer]);

export default function SavingsDonut({
  rows,
  colors,
  highlight,
  onPreview,
  onPick,
}: {
  rows: ReturnType<typeof categoryRanking>;
  colors: string[];
  highlight?: number;
  onPreview: (index?: number) => void;
  onPick: (index: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const reduce = useReducedMotion();
  const pick = useEffectEvent(onPick);
  const preview = useEffectEvent(onPreview);

  useEffect(() => {
    const node = host.current!;
    const instance = init(node, null, { renderer: "svg" });
    chart.current = instance;
    instance.on("click", ({ dataIndex }) => pick(dataIndex));
    instance.on("mouseover", ({ dataIndex }) => preview(dataIndex));
    instance.on("mouseout", () => preview());
    const observer = new ResizeObserver(() => {
      if (
        node.clientWidth &&
        (node.clientWidth !== instance.getWidth() ||
          node.clientHeight !== instance.getHeight())
      )
        instance.resize();
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const series: PieSeriesOption = {
      type: "pie",
      radius: [rows.length === 1 ? "78%" : "64%", "92%"],
      label: { show: false },
      labelLine: { show: false },
      emphasis: { scaleSize: rows.length === 1 ? 2 : 5, focus: "self" },
      blur: { itemStyle: { opacity: 0.42 } },
      itemStyle: { borderRadius: rows.length > 1 ? 5 : 0 },
      padAngle:
        rows.length > 1
          ? Math.min(1.5, rows[rows.length - 1].fraction * 120)
          : 0,
      animation: !reduce,
      animationDuration: 550,
      animationDurationUpdate: 260,
      animationEasing: "cubicOut",
      data: rows.map(({ name, value, colorIndex }) => ({
        name,
        value,
        itemStyle: {
          color:
            colorIndex === 0
              ? new graphic.LinearGradient(0, 0, 0.8, 1, [
                  { offset: 0, color: colors[0] },
                  { offset: 1, color: colors[colors.length - 1] },
                ])
              : colors[colorIndex],
        },
      })),
    };
    chart.current?.setOption({ series: [series] });
  }, [rows, colors, reduce]);

  useEffect(() => {
    if (highlight === undefined) return;
    const instance = chart.current!;
    instance.dispatchAction({
      type: "highlight",
      seriesIndex: 0,
      dataIndex: highlight,
    });
    return () => {
      if (!instance.isDisposed())
        instance.dispatchAction({
          type: "downplay",
          seriesIndex: 0,
          dataIndex: highlight,
        });
    };
  }, [highlight]);

  return <div className="ledger-plot" ref={host} aria-hidden="true" />;
}
