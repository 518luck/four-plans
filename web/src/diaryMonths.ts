// 两圈都用连续编号计算转角，跨月、跨年时仍然只走一格。
export const diaryMonths = {
  index(month: string) {
    return (
      (Number(month.slice(0, 4)) - 1970) * 12 + Number(month.slice(5, 7)) - 1
    );
  },
  valueAt(position: number) {
    return new Date(Date.UTC(1970, position, 1)).toISOString().slice(0, 7);
  },
};

// 输入是已经按北京时间归档的日期，用 UTC 零点换算天数，避免本地时区影响。
const dayMs = 86_400_000;
export const diaryDays = {
  index(date: string) {
    return Date.parse(date) / dayMs;
  },
  valueAt(position: number) {
    return new Date(position * dayMs).toISOString().slice(0, 10);
  },
};

// 月盘和日盘共用一次选择。拨动时只预览，停下后才把最后的读数交给列表。
export function createDiaryTurn(show: (date: string | null) => void) {
  let stopRing: (() => void) | undefined;
  let pending: string | null = null;
  return {
    begin(stop: () => void) {
      if (stop === stopRing) return;
      stopRing?.();
      stopRing = stop;
    },
    preview(date: string) {
      pending = date;
      show(date);
    },
    get pending() {
      return pending !== null;
    },
    commit(select: (date: string) => void) {
      if (!pending) return;
      const date = pending;
      pending = null;
      show(null);
      select(date);
    },
    cancel() {
      stopRing?.();
      stopRing = undefined;
      pending = null;
      show(null);
    },
  };
}
