/*! Adapted from DeepSeek Harness ui-trajectory 0.3.0-rc.1, MIT. See /deepseek-trajectory-LICENSE.txt */
const labels = {
  "kind.system": "系统",
  "kind.user": "用户",
  "kind.context": "上下文",
  "kind.generate_title": "自动生成标题",
  "kind.compacted": "上下文压缩",
  "kind.assistant": "助手",
  "kind.tool": "工具",
  "kind.subtool": "子工具",
  "column.input": "输入",
  "column.model": "模型",
  "column.tools": "工具",
  "column.extensions": "扩展",
  "unit.milliseconds": "{value} 毫秒",
  "history.loadingEarlier": "正在加载更早的历史…",
  "history.loadingEarlierAria": "正在加载更早的历史…",
  "history.loadEarlier": "加载更早的历史",
  "history.clickToLoadEarlier": "点击加载更早的历史",
  "timeline.aria": "轨迹时间线",
  "timeline.overviewAria": "时间线概览；水平拖动可聚焦事件",
  "timeline.noTimingData": "无计时数据",
  "timeline.total": "总计 {duration}",
  "timeline.started": "开始于 {time}",
  "timeline.ttftDecoding": "首 token {ttft} · 解码 {decoding}",
};
export type TrajectoryTranslate = (
  key: keyof typeof labels,
  vars?: Record<string, string>,
) => string;
export const t: TrajectoryTranslate = (key, vars) =>
  labels[key].replace(/\{(\w+)\}/g, (_, name) => vars?.[name] ?? "");
