// 用连续的月份编号同时计算日期和转角，跨年时也只移动一格。
export function blogMonths(latest: string, earliest: string) {
  const firstYear = Number(earliest.slice(0, 4));
  const last = (Number(latest.slice(0, 4)) - firstYear + 1) * 12 - 1;
  return {
    index(value: string) {
      return (
        (Number(value.slice(0, 4)) - firstYear) * 12 +
        Number(value.slice(5, 7)) -
        1
      );
    },
    contains(position: number) {
      return position >= 0 && position <= last;
    },
    clamp(position: number) {
      return Math.max(0, Math.min(last, position));
    },
    month(position: number) {
      const offset = Math.floor(position / 12);
      const year = firstYear + offset;
      return year + "-" + String(position - offset * 12 + 1).padStart(2, "0");
    },
  };
}

export function blogDays(month: string) {
  const end = new Date(month + "-01");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const last = end.getUTCDate();
  return {
    clamp(day: number) {
      return Math.max(1, Math.min(last, day));
    },
    date(day: number) {
      return month + "-" + String(day).padStart(2, "0");
    },
  };
}
