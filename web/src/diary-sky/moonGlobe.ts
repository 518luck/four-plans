export const moonTilt = 200;

// 把光照写进透明度，暗面透出背后的深色。只在月相变化时重算，自转只更新纹理。
export function shadeMoon(disc: ImageData, phase: number) {
  const angle = 2 * Math.PI * phase;
  const bearing = phase > 0.5 ? 180 - 32 : 32;
  const direction = ((bearing - moonTilt) * Math.PI) / 180;
  const side = Math.abs(Math.sin(angle));
  const lightX = side * Math.cos(direction);
  const lightY = side * Math.sin(direction);
  const lightZ = -Math.cos(angle);
  const radius = disc.width / 2;
  for (let y = 0; y < disc.height; y++) {
    const dy = (y + 0.5) / radius - 1;
    for (let x = 0; x < disc.width; x++) {
      const dx = (x + 0.5) / radius - 1;
      const depth = 1 - dx * dx - dy * dy;
      if (depth <= 0) continue;
      const z = Math.sqrt(depth);
      // 球面法线与光线的点积在晨昏线两侧连续变化，平滑过渡而不模糊月面。
      const incidence = dx * lightX + dy * lightY + z * lightZ;
      const t = Math.min(1, Math.max(0, (incidence + 0.18) / 0.5));
      const light = 0.23 + 0.77 * t * t * (3 - 2 * t);
      const coverage = Math.min(1, (depth * radius) / 2);
      disc.data[(y * disc.width + x) * 4 + 3] =
        255 * light * (0.78 + 0.22 * z) * coverage;
    }
  }
}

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
    }
  }

  return (turn: number) => {
    const shift = (turn % 1) * map.width;
    for (let i = 0; i < longitude.length; i++) {
      if (!longitude[i]) continue; // 可见半球只占贴图中间一半，零值在月盘外。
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
