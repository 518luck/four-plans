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
