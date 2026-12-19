import {
  CanvasTexture,
  Mesh,
  OrthographicCamera,
  QuadraticBezierCurve3,
  Scene,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { ParametricGeometry } from "three/addons/geometries/ParametricGeometry.js";

// 正面观察时，画面左侧是有三叶的右肺，画面右侧的左肺为心脏留出切迹。
function lungSurface(side: number) {
  return new ParametricGeometry(
    (u, v, point) => {
      const angle = side * u * 2 * Math.PI;
      const x = Math.cos(angle);
      const z = Math.sin(angle);
      const t = (1 - Math.cos(v * Math.PI)) / 2;
      const notch = side > 0 ? 0.22 * Math.exp(-(((t - 0.76) / 0.18) ** 2)) : 0;
      const hilum = 0.15 * Math.exp(-(((t - 0.37) / 0.22) ** 2));
      const taper = Math.sqrt((1 - (1 - t) ** 6) * (1 - t ** 36));
      const width = taper * (0.34 + 0.21 * t + 0.065 * Math.sin(Math.PI * t));
      const center = 0.425 + 0.2 * t + 0.016 * Math.sin(11 * t);
      const base = t ** 5 * (0.18 * x - 0.13 * z + 0.065 * x ** 2 + 0.015);
      point.set(
        side *
          (center +
            width * x +
            0.5 * taper * (notch * (1 + z * 0.7) + hilum) * (1 - x)),
        0.87 -
          1.75 * t +
          0.11 * t ** 36 -
          (base * width) / 0.55 +
          (side < 0 ? 0.075 * t : 0),
        z * width * 1.12 - 0.085 * t,
      );
    },
    112,
    144,
  );
}

function airway(
  start: Vector3,
  control: Vector3,
  end: Vector3,
  radius: number,
) {
  const path = new QuadraticBezierCurve3(start, control, end);
  return new TubeGeometry(path, 96, radius, 32);
}

// 在双肺的局部坐标上画血管。每段从肺门向外分叉、逐渐变细。
function vesselTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  ctx.lineCap = "round";
  ctx.strokeStyle = "white";
  for (const side of [-1, 1]) {
    ctx.setTransform(side * 400, 0, 0, -400, 512, 512);
    const offset = side < 0 ? 0.03 : -0.03;
    ctx.translate(0, offset);
    function branch(
      x: number,
      y: number,
      angle: number,
      length: number,
      width: number,
      depth: number,
    ) {
      const bend = 0.34 * Math.sin(x * 31 + y * 19 + side);
      const dx = Math.cos(angle) * length;
      const dy = Math.sin(angle) * length;
      const mx = x + dx * 0.53 - dy * bend;
      const my = y + dy * 0.53 + dx * bend;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + dx * 0.25, y + dy * 0.25, mx, my, x + dx, y + dy);
      ctx.lineWidth = width;
      ctx.globalAlpha = 0.85;
      ctx.stroke();
      ctx.lineWidth = width * 2.4;
      ctx.globalAlpha = 0.22;
      ctx.stroke();
      if (!depth) return;
      const next = angle - bend * 0.7;
      branch(
        x + dx,
        y + dy,
        next + 0.42,
        length * 0.72,
        width * 0.66,
        depth - 1,
      );
      branch(
        x + dx,
        y + dy,
        next - 0.48,
        length * 0.76,
        width * 0.7,
        depth - 1,
      );
    }
    branch(0.15, 0.17, 0.83 + offset * 2, 0.28, 0.019, 4);
    branch(0.16, 0.08, -0.15, 0.3, 0.016, 4);
    branch(0.18, -0.08, -0.91 + offset, 0.34, 0.021, 4);
    branch(0.17, -0.24, -0.88 - offset * 2, 0.32, 0.013, 3);
  }
  return new CanvasTexture(canvas);
}

// 将纹理固定在组织坐标上，呼吸或转动时暗斑不会在表面滑动。
function tissueMaterial(rings: number, vessels?: CanvasTexture) {
  return new ShaderMaterial({
    uniforms: {
      rings: { value: rings },
      vessels: { value: vessels ?? null },
      exposure: { value: 0 },
      breath: { value: 0 },
    },
    vertexShader: `
      uniform float rings, breath;
      varying vec3 tissue, surfaceNormal;
      varying vec2 crease;

      void main() {
        tissue = position;
        vec3 p = position;
        surfaceNormal = normalMatrix * normal;
        if (rings > 0.) {
          crease = vec2(.5 + .5*cos(uv.x * rings * 6.28318 + .2*sin(p.x*25.)),0.);
          p -= normal * .005 * crease.x;
        } else {
          float x = abs(p.x);
          float oblique = p.y + 1.03 - 1.04*x + .13*p.z + .07*sin(5.*x);
          float horizontal = p.y + .02 - .05*cos(4.*x + .4);
          crease = vec2(oblique, horizontal);
          float gap = abs(oblique);
          if (p.x < 0. && oblique > horizontal) gap = min(gap,abs(horizontal));
          float groove = exp(-gap*gap*560.);
          p.z *= 1. - .065 * groove;
          p.x += sign(p.x) * (.6-x) * .045 * groove;
          float expansion = (1. - smoothstep(-.8, .8, p.y)) * breath;
          p.xz *= 1. + .055 * expansion;
          p.y -= .085 * expansion;
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }
    `,
    fragmentShader: `
      uniform float exposure, rings;
      uniform sampler2D vessels;
      varying vec3 tissue, surfaceNormal;
      varying vec2 crease;

      float hash(vec2 p) {
        vec3 a = fract(p.xyx * vec3(.1031,.1030,.0973));
        a += dot(a, a.yzx + 33.33);
        return fract((a.x+a.y)*a.z);
      }

      float grain(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }

      void main() {
        vec2 uv = tissue.xy + vec2(.08,.19) * tissue.z;
        float fine = grain(uv * 245.);
        float mottling = .46*grain(uv*6.) + .29*grain(uv*15.) +
                         .16*grain(uv*41.) + .09*fine;
        vec3 n = normalize(surfaceNormal);
        vec3 light = normalize(vec3(-.55,.83,.7));
        float diffuse = dot(n,light)*.5+.5;
        float gloss = max(0.,dot(n,normalize(light+vec3(0.,0.,1.))));
        float rim = pow(1.-clamp(n.z,0.,1.),3.);
        vec3 color;
        float fold = crease.x;
        if(rings > 0.) {
          color = mix(vec3(.93,.79,.68),vec3(.69,.48,.42),pow(fold,2.));
          color *= .78 + .32*mottling;
          color *= .72 + .28*smoothstep(.08,.42,tissue.y);
        } else {
          float gap = abs(crease.x);
          if (tissue.x < 0. && crease.x > crease.y) gap = min(gap,abs(crease.y));
          fold = exp(-gap * 78.);
          float damage = smoothstep(0.,.60,exposure) * smoothstep(.60, .89, mottling + exposure*.49);
          vec3 rose = mix(vec3(.72,.31,.32),vec3(1.,.73,.65),mottling);
          vec3 ash = mix(vec3(.47,.29,.30),vec3(.12,.10,.12),smoothstep(.34,.67,mottling));
          color = mix(rose, ash, damage);
          // 最近两处纹理中心的距离相近时，勾出细小的不规则分隔。
          vec2 cells = uv*25. + .32*vec2(grain(uv*33.),grain(uv*38.));
          vec2 nearest = vec2(2.);
          for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) {
            vec2 offset = vec2(i,j);
            vec2 id = floor(cells)+offset;
            vec2 delta = offset + .15 + .7*vec2(hash(id),hash(id+13.)) - fract(cells);
            float d = dot(delta,delta);
            nearest = vec2(min(nearest.x,d),min(nearest.y,max(nearest.x,d)));
          }
          float edge = 1.-smoothstep(.0,.095,nearest.y-nearest.x);
          color *= 1. + .115*(fine-.5) - vec3(.09,.18,.14)*edge;
          vec2 warp = vec2(grain(uv*12.),grain(uv*15.)) - .5;
          vec2 vesselUV = .5 + (tissue.xy + .022 * warp) * (400./1024.);
          float vein = texture2D(vessels, vesselUV).a * smoothstep(.0,.22,tissue.z);
          vein *= smoothstep(.17,.39,abs(tissue.x));
          color = mix(color, vec3(.15,.38,.41), vein * (.53 - .32*damage) * (1.-fold));
          color *= 1. - .68*fold;
          color *= .76 + .24*smoothstep(.03,.37,abs(tissue.x));
        }
        color *= .41 + .73 * diffuse;
        color += vec3(.98,.83,.80) * (.11*pow(gloss,12.) + .27*pow(gloss,86.))
                 * (.38 + .72*fine) * (1.-fold);
        color += .09 * rim;
        gl_FragColor = vec4(color,1.);
      }
    `,
  });
}

export function createLungScene(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) throw new Error("WebGL 2 unavailable");
  const renderer = new WebGLRenderer({ canvas, context, alpha: true });
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 4;
  const scene = new Scene();
  const vessels = vesselTexture();
  const tissue = tissueMaterial(0, vessels);
  const trachea = tissueMaterial(13);
  const bronchi = tissueMaterial(7);
  const fork = new Vector3(0, 0.28, -0.09);
  scene.add(
    new Mesh(
      airway(
        new Vector3(0, 1.12, -0.12),
        new Vector3(-0.02, 0.7, -0.09),
        fork,
        0.087,
      ),
      trachea,
    ),
  );
  for (const side of [-1, 1]) {
    scene.add(
      new Mesh(lungSurface(side), tissue),
      new Mesh(
        airway(
          fork,
          new Vector3(0.15 * side, 0.2, -0.07),
          new Vector3(0.37 * side, side < 0 ? -0.04 : 0.05, -0.08),
          0.066,
        ),
        bronchi,
      ),
    );
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return false;
    const ratio = Math.min(window.devicePixelRatio, 2);
    if (
      canvas.width === Math.floor(w * ratio) &&
      canvas.height === Math.floor(h * ratio)
    )
      return false;
    renderer.setSize(w * ratio, h * ratio, false);
    const unit = Math.min(w / 2.7, h / 2.6);
    camera.right = w / (2 * unit);
    camera.left = -camera.right;
    camera.top = h / (2 * unit);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    return true;
  }
  const observer = new ResizeObserver(() => {
    if (resize()) renderer.render(scene, camera);
  });
  observer.observe(canvas);
  resize();
  return {
    draw(seconds: number, exposure: number) {
      tissue.uniforms.breath.value =
        (0.5 - 0.5 * Math.cos((seconds * Math.PI) / 2)) * (1 - 0.67 * exposure);
      tissue.uniforms.exposure.value = exposure;
      scene.rotation.y = 0.13 * Math.sin((seconds * Math.PI) / 8);
      renderer.render(scene, camera);
    },
    dispose() {
      observer.disconnect();
      for (const part of scene.children) {
        if (part instanceof Mesh) part.geometry.dispose();
      }
      vessels.dispose();
      tissue.dispose();
      trachea.dispose();
      bronchi.dispose();
      renderer.dispose();
    },
  };
}
