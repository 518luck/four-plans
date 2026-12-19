const day = 86_400_000;

// 日记和人生地图共用北京时间的季节性晨昏估算，无需定位。
export function skyClock(now: number) {
  const local = now + 8 * 3600000;
  const date = new Date(local);
  const hour = (local % day) / 3600000;
  const elapsed = (local - Date.UTC(date.getUTCFullYear(), 0, 1)) / day;
  const shift = 1.35 * Math.sin(((elapsed - 80) * 2 * Math.PI) / 365.25);
  const rise = 6.25 - shift,
    set = 18.25 + shift;
  const night = hour < rise || hour >= set;
  const progress = night
    ? ((hour - set + 24) % 24) / (24 - set + rise)
    : (hour - rise) / (set - rise);
  const glow = Math.max(
    0,
    1 - Math.min(Math.abs(hour - rise), Math.abs(hour - set)) / 0.9,
  );
  return {
    night,
    progress,
    glow,
    twilight: hour < 12 ? "sunrise" : "sunset",
    slot: Math.floor(local / 10800000),
  } as const;
}
