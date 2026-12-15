import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  MathUtils,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";

// 从肺尖到膈面逐层取椭圆截面。正面观察时，画面右侧是带心切迹的左肺。
function lungPoint(side: number, t: number, angle: number, radius: number) {
  const notch = side > 0 ? 0.25 * Math.exp(-(((t - 0.73) / 0.18) ** 2)) : 0;
  const width =
    Math.sqrt(1 - (1 - t) ** 6) *
    (0.34 + 0.22 * t + 0.045 * Math.sin(Math.PI * t));
  const x = radius * Math.cos(angle);
  const z = radius * Math.sin(angle);
  const center = 0.42 + 0.18 * t + 0.015 * Math.sin(12 * t);
  const base = t ** 5 * (0.18 * radius ** 2 + 0.08 * x - 0.06 * z);
  return new Vector3(
    side * (center + width * x + 0.5 * notch * (1 - x) * (1 + z * 0.7)),
    0.89 - 1.72 * t - base + (side < 0 ? 0.055 * t : 0),
    z * width * 1.1 - 0.085 * t,
  );
}

function lungGeometry() {
  const random = MathUtils.seededRandom;
  random(1976);
  const positions: number[] = [];
  const details: number[] = [];
  function add(p: Vector3, light: number, size: number, airway = 0) {
    positions.push(p.x, p.y, p.z);
    details.push(light, size, airway);
  }

  // 沿管壁采样，保留气管软骨环和向末端逐渐变细的支气管。
  function tube(a: Vector3, b: Vector3, radius: number, trachea = false) {
    const axis = b.clone().sub(a);
    const count = Math.ceil(axis.length() * (80 + 58000 * radius));
    const u = new Vector3(0, 0, 1).cross(axis).normalize();
    const v = axis.clone().cross(u).normalize();
    for (let i = 0; i < count; i++) {
      const t = random();
      const angle = random() * Math.PI * 2;
      const ring = trachea && (t * 13) % 1 < 0.32;
      const r = radius * (trachea ? (ring ? 1.07 : 1) : 1 - 0.28 * t);
      const p = a
        .clone()
        .lerp(b, t)
        .addScaledVector(u, r * Math.cos(angle))
        .addScaledVector(v, r * Math.sin(angle));
      add(p, ring ? 0.55 : Math.min(0.38, 0.075 + 7 * radius), 1.65, 1);
    }
  }

  // 递归划分肺内的末梢点，让每条分支向各自区域的中心延伸。
  function branch(start: Vector3, targets: Vector3[], radius: number) {
    const center = new Vector3();
    for (const p of targets) center.add(p);
    center.divideScalar(targets.length);
    const end = start.clone().lerp(center, targets.length === 1 ? 1 : 0.62);
    tube(start, end, radius);
    if (targets.length === 1) return;
    const spread = new Vector3();
    for (const p of targets) {
      const d = p.clone().sub(center);
      spread.add(d.multiply(d));
    }
    const axis =
      spread.y > spread.x && spread.y > spread.z
        ? "y"
        : spread.x > spread.z
          ? "x"
          : "z";
    targets.sort((a, b) => a[axis] - b[axis]);
    const half = Math.floor(targets.length / 2);
    branch(end, targets.slice(0, half), radius * 0.72);
    branch(end, targets.slice(half), radius * 0.72);
  }

  const fork = new Vector3(0, 0.33, -0.07);
  tube(new Vector3(0, 1.12, -0.12), fork, 0.069, true);
  for (const side of [-1, 1]) {
    const root = new Vector3(side * 0.32, side < 0 ? 0.04 : 0.11, -0.08);
    tube(fork, root, 0.055);
    const tips = Array.from({ length: 384 }, () =>
      lungPoint(
        side,
        0.045 + random() * 0.92,
        random() * 2 * Math.PI,
        0.9 * Math.sqrt(random()),
      ),
    );
    branch(
      root,
      tips.filter((p) => p.y > root.y),
      0.032,
    );
    branch(
      root,
      tips.filter((p) => p.y <= root.y),
      0.04,
    );
    for (let i = 0; i < 35000; i++) {
      const angle = random() * 2 * Math.PI;
      const t = i < 4000 ? 1 : random();
      const r = i < 4000 ? Math.sqrt(random()) : 1 - 0.035 * random() ** 4;
      const p = lungPoint(side, t, angle, r);
      const seam =
        Math.abs(t - 0.68 - 0.17 * Math.sin(angle) + 0.07 * Math.cos(angle)) <
          0.005 ||
        (side < 0 && Math.abs(t - 0.53 - 0.04 * Math.cos(angle)) < 0.004);
      add(
        p,
        seam || t > 0.995 ? 0.42 : 0.043 + random() ** 5 * 0.33,
        1.1 + random(),
      );
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("detail", new Float32BufferAttribute(details, 3));
  return geometry;
}

export function createLungScene(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("webgl2", { alpha: true, depth: false });
  if (!context) throw new Error("WebGL 2 unavailable");
  const renderer = new WebGLRenderer({ canvas, context, alpha: true });
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 4;
  const scene = new Scene();
  const uniforms = {
    scale: { value: 1 },
    exposure: { value: 0 },
    time: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
    vertexShader: `
      attribute vec3 detail;
      uniform float scale, exposure, time;
      varying vec4 tint;
      void main() {
        vec3 p = position;
        // Patchy attenuation spreads outward from the airways.
        float noise = sin(14.*p.x+4.*sin(5.*p.z))*cos(11.*p.y)
                    + .48*sin(31.*p.z+23.*p.y)*cos(27.*p.x)
                    + .2*sin(71.*p.y-32.*p.x);
        float threshold = clamp(.23 + .34*length(p) + .26*noise, .13, .89);
        float damage = smoothstep(threshold-.11, threshold+.11, exposure);
        float breath = (.5-.5*cos(time*1.57))*(1.-.67*exposure);
        p.xz *= 1.+.046*breath;
        p.y -= .045*breath*(1.-p.y);
        float scan = exp(-pow(abs(p.y-1.2*cos(time*.785))*15.,2.));
        vec3 blue = mix(vec3(.12,.58,1.),vec3(.38,.91,1.),detail.z);
        vec3 ember = mix(vec3(1.,.26,.10),vec3(1.,.56,.25),detail.z);
        float light = detail.x * (1.+scan*2.) * (1.+.4*p.z);
        light *= mix(1.,.12+.80*smoothstep(-.65,.85,noise),damage);
        tint = vec4(mix(blue, ember, damage),light);
        gl_PointSize = detail.y * scale;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
      }
    `,
    fragmentShader: `
      varying vec4 tint;
      void main() {
        float glow = 1.-smoothstep(.05,.5,length(gl_PointCoord-.5));
        gl_FragColor = vec4(tint.rgb, tint.a*glow);
      }
    `,
  });
  const lungs = new Points(lungGeometry(), material);
  scene.add(lungs);
  function render() {
    renderer.render(scene, camera);
  }
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(window.devicePixelRatio, 2);
    renderer.setSize(w * ratio, h * ratio, false);
    const unit = Math.min(w / 2.65, h / 2.55);
    camera.right = w / (2 * unit);
    camera.left = -camera.right;
    camera.top = h / (2 * unit);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    uniforms.scale.value = (unit * ratio) / 108;
    render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  return {
    draw(seconds: number, exposure: number) {
      uniforms.time.value = seconds;
      uniforms.exposure.value = exposure;
      lungs.rotation.y = 0.32 * Math.sin((seconds * Math.PI) / 8);
      render();
    },
    dispose() {
      observer.disconnect();
      lungs.geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
