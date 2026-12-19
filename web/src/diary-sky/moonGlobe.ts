// 正交投影。每个像素的纬度和可见半球经度只需算一次，自转时仅改变经度偏移。
export function createMoonProjection(map: ImageData, disc: ImageData) {
  const size = disc.width;
  const longitude = new Float32Array(size * size);
  const rows = new Uint32Array(size);
  for (let y = 0; y < size; y++) {
    const dy = (2 * y + 1) / size - 1;
    const latitude = Math.asin(dy);
    rows[y] = Math.floor((latitude / Math.PI + 0.5) * map.height) * map.width;
    for (let x = 0; x < size; x++) {
      const dx = (2 * x + 1) / size - 1;
      const depth = 1 - dx * dx - dy * dy;
      if (depth <= 0) continue;
      const i = y * size + x;
      const z = Math.sqrt(depth);
      longitude[i] = (Math.atan2(dx, z) / (2 * Math.PI) + 0.5) * map.width;
      disc.data[i * 4 + 3] = 255;
    }
  }

  return (turn: number) => {
    const shift = (turn % 1) * map.width;
    for (let i = 0; i < longitude.length; i++) {
      if (!disc.data[i * 4 + 3]) continue;
      const u = longitude[i] + shift;
      const row = rows[Math.floor(i / size)];
      const left = Math.floor(u);
      // 在相邻两条经线间插值，跨过贴图接缝时也能平滑转动。
      const a = (row + (left % map.width)) * 4;
      const b = (row + ((left + 1) % map.width)) * 4;
      for (let c = 0; c < 3; c++) {
        const value = map.data[a + c];
        disc.data[i * 4 + c] = value + (map.data[b + c] - value) * (u - left);
      }
    }
  };
}
