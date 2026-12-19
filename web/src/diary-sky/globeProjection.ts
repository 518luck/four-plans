export const moonTilt = 200;

// 观测图只覆盖正面。沿三个正交方向投射日面纹理，避免转到侧面时拉长日缘。
export function solarMap(photo: ImageData, map: ImageData) {
  const center = photo.width / 2;
  const radius = center * 0.75;
  function pixel(x: number, y: number) {
    const row = Math.floor(center + y * radius);
    return (row * photo.width + Math.floor(center + x * radius)) * 4;
  }
  for (let row = 0; row < map.height; row++) {
    const lat = ((row + 0.5) / map.height - 0.5) * Math.PI;
    const y = Math.sin(lat);
    const ring = Math.cos(lat);
    for (let col = 0; col < map.width; col++) {
      const lon = (col / map.width - 0.5) * 2 * Math.PI;
      const x = Math.sin(lon) * ring;
      const z = Math.cos(lon) * ring;
      const front = z > 0 ? pixel(x, y) : pixel(-y, -x);
      const side = x > 0 ? pixel(z, -y) : pixel(y, -z);
      const pole = y > 0 ? pixel(-x, z) : pixel(x, z);
      // 按球面法线的分量混合三张投影，正对该方向的纹理保留更多细节。
      const wx = x ** 6;
      const wy = y ** 6;
      const wz = z ** 6;
      const index = (row * map.width + col) * 4;
      for (let c = 0; c < 3; c++) {
        map.data[index + c] =
          (photo.data[front + c] * wz +
            photo.data[side + c] * wx +
            photo.data[pole + c] * wy) /
          (wx + wy + wz);
      }
      // 在生成贴图时压低高光，保留日面暗纹和耀斑之间的层次。
      map.data[index] = 254 * (map.data[index] / 255) ** 0.24;
      map.data[index + 1] = 218 * (map.data[index + 1] / 255) ** 0.41;
      map.data[index + 2] = 42 + 118 * Math.sqrt(map.data[index + 2] / 255);
      map.data[index + 3] = 255;
    }
  }
  return map;
}

// 太阳始终显示完整亮面。月球只在月相变化时重算阴影，自转只更新纹理。
export function shadeGlobe(disc: ImageData, phase = 0.5) {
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
export function createGlobeProjection(map: ImageData, disc: ImageData) {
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
      if (!longitude[i]) continue; // 可见半球只占贴图中间一半，零值在球面外。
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
