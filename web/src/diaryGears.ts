// 模数为 2，节圆半径等于齿数。由相邻轴的横向间距算出相切的轴心和齿相。
const train = [
  { x: 70, teeth: 72 },
  { x: 89, teeth: 44 },
  { x: 25, teeth: 31 },
  { x: 73, teeth: 25 },
  { x: 110, teeth: 19 },
];

export const diaryGears = train.map(({ x, teeth }, i) => ({
  x,
  teeth,
  y: 153,
  phase: 0,
  ratio: (i % 2 ? -44 : 44) / teeth,
}));
for (let i = 1; i < diaryGears.length; i++) {
  const a = diaryGears[i - 1],
    b = diaryGears[i];
  const dx = b.x - a.x;
  b.y = a.y - Math.sqrt((a.teeth + b.teeth) ** 2 - dx ** 2);
  const contact = (Math.atan2(b.y - a.y, dx) * 180) / Math.PI;
  // 接触点处两轮的齿距分数之和为半格，齿尖正对齿槽。
  const fraction = ((contact - a.phase) * a.teeth) / 360;
  b.phase =
    (contact + 180 + ((fraction - 0.5) * 360) / b.teeth) % (360 / b.teeth);
}
