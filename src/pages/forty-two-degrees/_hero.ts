// The opening scene: a valley under a shower, seen from a hill with the sun
// behind, and the rain's light added in linear light by a WebGL2 shader.

import { type Profile } from './_optics';
import {
  diameterToSlider,
  fbm,
  formatDiameter,
  profileFor,
  rng,
  sliderToDiameter,
  smoothstep,
  throttleFrame,
  valueNoise,
} from './_util';

const RAD = Math.PI / 180;
/** Eye height above the valley floor, metres. */
const EYE = 40;

interface View {
  w: number;
  h: number;
  f: number;
  cx: number;
  cy: number;
}

/** Stereographic projection centred on the horizon straight ahead (azimuth and elevation in radians). */
function project(v: View, az: number, el: number): [number, number] {
  const ce = Math.cos(el);
  const dx = ce * Math.sin(az);
  const dy = Math.sin(el);
  const dz = ce * Math.cos(az);
  const k = 2 / (1 + dz);
  return [v.cx + v.f * k * dx, v.cy - v.f * k * dy];
}

/** A point on the valley floor, metres to the side and ahead. */
function ground(v: View, x: number, z: number, eye = EYE): [number, number] {
  return project(v, Math.atan2(x, z), Math.atan2(-eye, Math.hypot(x, z)));
}

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const css = (c: RGB, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Sunlight's tint on the land: golden when low, whiter when high. */
function sunTint(sunDeg: number): RGB {
  const t = smoothstep(2, 34, sunDeg);
  const low: RGB = [1.08, 0.86, 0.62];
  const high: RGB = [1.02, 1.0, 0.94];
  const c = mix(low, high, t);
  const b = 0.82 + 0.18 * smoothstep(0, 16, sunDeg);
  return [c[0] * b, c[1] * b, c[2] * b];
}

const tint = (c: RGB, t: RGB): RGB => [
  Math.min(255, c[0] * t[0]),
  Math.min(255, c[1] * t[1]),
  Math.min(255, c[2] * t[2]),
];

interface Field {
  pts: [number, number][];
  colour: RGB;
  z: number;
}

interface Tree {
  x: number;
  z: number;
  r: number;
  shade: number;
}

interface House {
  x: number;
  z: number;
  w: number;
  roof: RGB;
}

/** Everything in the landscape that doesn't depend on the light. */
class Land {
  fields: Field[] = [];
  hedges: [number, number][][] = [];
  trees: Tree[] = [];
  houses: House[] = [];
  grass: { x: number; y: number; l: number; a: number; c: number }[] = [];
  rain: { x: number; y: number; l: number; a: number }[] = [];
  shafts: { x: number; w: number; a: number }[] = [];
  clouds: HTMLCanvasElement;
  ridge: (az: number) => number;
  ridge2: (az: number) => number;
  crest: (az: number) => number;

  constructor() {
    const r = rng(42);
    const palette = [
      '#7f9b4c',
      '#6d8c40',
      '#90a958',
      '#b8a35c',
      '#c6b06c',
      '#8c714f',
      '#94ae5e',
      '#7a9447',
      '#a9a35a',
    ].map(hex);
    // Fields, in rows across the valley floor.
    const rows = [150, 230, 300, 390, 500, 640, 820, 1050, 1350, 1750, 2300, 3000, 4000, 5200];
    for (let ri = 0; ri < rows.length - 1; ri++) {
      const z0 = rows[ri];
      const z1 = rows[ri + 1];
      const span = z1 * 1.9;
      let x = -span;
      while (x < span) {
        const w = (60 + r() * 150) * (0.6 + z0 / 900);
        const x1 = Math.min(span, x + w);
        // Skew the boundaries a little so the grid doesn't read as a grid.
        const s0 = (r() - 0.5) * w * 0.35;
        const s1 = (r() - 0.5) * w * 0.35;
        const pts: [number, number][] = [];
        const edge = (ax: number, az: number, bx: number, bz: number) => {
          for (let i = 0; i < 6; i++) {
            const t = i / 6;
            pts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
          }
        };
        edge(x + s0, z0, x1 + s1, z0);
        edge(x1 + s1, z0, x1 - s1 * 0.5, z1);
        edge(x1 - s1 * 0.5, z1, x - s0 * 0.5, z1);
        edge(x - s0 * 0.5, z1, x + s0, z0);
        this.fields.push({ pts, colour: palette[Math.floor(r() * palette.length)], z: (z0 + z1) / 2 });
        // Hedgerows on the near edge and one side, most of the time.
        if (r() < 0.85) this.hedges.push([pts[0], pts[6]]);
        if (r() < 0.7) this.hedges.push([pts[6], pts[12]]);
        // Trees along the hedges.
        const nt = Math.floor(r() * 4);
        for (let i = 0; i < nt; i++) {
          const t = r();
          this.trees.push({
            x: x + s0 + (x1 + s1 - x - s0) * t,
            z: z0,
            r: 3 + r() * 4,
            shade: r(),
          });
        }
        if (r() < 0.035 && z0 < 2400) {
          this.houses.push({
            x: x + w * 0.4,
            z: z0 + (z1 - z0) * 0.4,
            w: 10 + r() * 8,
            roof: r() < 0.5 ? hex('#5a3a32') : hex('#3d4248'),
          });
        }
        x = x1;
      }
    }
    // Copses.
    for (let i = 0; i < 26; i++) {
      const cz = 300 + r() * 2600;
      const cx = (r() - 0.5) * cz * 3;
      for (let j = 0; j < 7; j++)
        this.trees.push({ x: cx + (r() - 0.5) * 40, z: cz + (r() - 0.5) * 30, r: 4 + r() * 4, shade: r() });
    }
    this.trees.sort((a, b) => b.z - a.z);

    // Skylines, in degrees of elevation by azimuth.
    const p = [r() * 6, r() * 6, r() * 6, r() * 6, r() * 6];
    this.ridge = (az) =>
      1.5 + 0.7 * Math.sin(az * 2.1 + p[0]) + 0.45 * Math.sin(az * 5.3 + p[1]) + 0.18 * Math.sin(az * 13 + p[2]);
    this.ridge2 = (az) => 0.45 + 0.35 * Math.sin(az * 3.3 + p[3]) + 0.14 * Math.sin(az * 9.1 + p[4]);
    this.crest = (az) => -10.5 + 1.6 * Math.sin(az * 1.4 + 0.6) + 0.35 * Math.sin(az * 6.2 + 1.3);

    // Grass strokes on the hill, in unit coordinates of its face.
    for (let i = 0; i < 2600; i++) {
      const y = Math.pow(r(), 0.7);
      this.grass.push({ x: r(), y, l: 0.3 + r() * 0.7, a: (r() - 0.5) * 0.5, c: r() });
    }
    // Rain streaks and shafts.
    for (let i = 0; i < 1400; i++) this.rain.push({ x: r(), y: r(), l: 0.02 + r() * 0.05, a: 0.04 + r() * 0.08 });
    for (let i = 0; i < 7; i++) this.shafts.push({ x: r(), w: 0.04 + r() * 0.12, a: 0.1 + r() * 0.18 });

    // Cloud texture.
    const cw = 320;
    const ch = 140;
    this.clouds = document.createElement('canvas');
    this.clouds.width = cw;
    this.clouds.height = ch;
    const cctx = this.clouds.getContext('2d');
    if (cctx) {
      const img = cctx.createImageData(cw, ch);
      const nz = valueNoise(7, 64);
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          const n = fbm(nz, x / 26, y / 13, 5);
          const lift = smoothstep(0.48, 0.78, n);
          const dark = 1 - smoothstep(0.2, 0.46, n);
          const o = (y * cw + x) * 4;
          const v = 40 + lift * 70 - dark * 22;
          img.data[o] = v * 0.94;
          img.data[o + 1] = v * 0.99;
          img.data[o + 2] = v * 1.06;
          img.data[o + 3] = 255 * (0.35 + 0.5 * Math.max(lift, dark));
        }
      cctx.putImageData(img, 0, 0);
    }
  }
}

const VS = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D uBase;
uniform sampler2D uMask;
uniform sampler2D uLut;
uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uF;
uniform float uSun;
uniform float uStep;
uniform float uCount;
uniform float uGain;
out vec4 o;
vec3 enc(vec3 x) {
  x = max(x, 0.0);
  vec3 sh = 0.8 + 0.2 * (1.0 - exp(-(x - 0.8) / 0.2));
  x = mix(x, sh, step(0.8, x));
  return mix(12.92 * x, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x));
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 tc = px / uRes;
  vec3 base = texture(uBase, tc).rgb;
  float mask = texture(uMask, tc).r;
  vec2 q = vec2(px.x - uCenter.x, uCenter.y - px.y) / uF;
  float rho = length(q);
  float c = 2.0 * atan(0.5 * rho);
  vec3 d = rho > 1e-6 ? vec3(sin(c) * q / rho, cos(c)) : vec3(0.0, 0.0, 1.0);
  vec3 a = vec3(0.0, -sin(uSun), cos(uSun));
  float th = acos(clamp(dot(d, a), -1.0, 1.0));
  float x = (th / uStep + 0.5) / uCount;
  vec3 L = texture(uLut, vec2(x, 0.25)).rgb + texture(uLut, vec2(x, 0.75)).rgb;
  o = vec4(enc(base + L * mask * uGain), 1.0);
}`;

class Compositor {
  gl: WebGL2RenderingContext;
  prog: WebGLProgram;
  tex: { base: WebGLTexture; mask: WebGLTexture; lut: WebGLTexture };
  uni: Record<string, WebGLUniformLocation | null> = {};
  lutCount = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) throw new Error('shader');
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'compile');
      return s;
    };
    const prog = gl.createProgram();
    if (!prog) throw new Error('program');
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, 'p');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
    this.prog = prog;
    gl.useProgram(prog);
    for (const n of ['uBase', 'uMask', 'uLut', 'uRes', 'uCenter', 'uF', 'uSun', 'uStep', 'uCount', 'uGain'])
      this.uni[n] = gl.getUniformLocation(prog, n);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const mk = () => {
      const t = gl.createTexture();
      if (!t) throw new Error('texture');
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.tex = { base: mk(), mask: mk(), lut: mk() };
    gl.uniform1i(this.uni.uBase, 0);
    gl.uniform1i(this.uni.uMask, 1);
    gl.uniform1i(this.uni.uLut, 2);
  }

  setLand(base: HTMLCanvasElement, mask: HTMLCanvasElement): void {
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.base);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, base);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.mask);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, mask);
  }

  setProfile(p: Profile): void {
    const gl = this.gl;
    const data = new Float32Array(p.count * 2 * 4);
    for (let j = 0; j < p.count; j++) {
      for (let c = 0; c < 3; c++) {
        data[j * 4 + c] = p.s[j * 3 + c];
        data[(p.count + j) * 4 + c] = p.p[j * 3 + c];
      }
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.lut);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, p.count, 2, 0, gl.RGBA, gl.FLOAT, data);
    gl.uniform1f(this.uni.uStep, p.step);
    gl.uniform1f(this.uni.uCount, p.count);
    this.lutCount = p.count;
  }

  draw(v: View, dpr: number, sunDeg: number, gain: number): void {
    const gl = this.gl;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform2f(this.uni.uRes, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform2f(this.uni.uCenter, v.cx * dpr, v.cy * dpr);
    gl.uniform1f(this.uni.uF, v.f * dpr);
    gl.uniform1f(this.uni.uSun, sunDeg * RAD);
    gl.uniform1f(this.uni.uGain, gain);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

export class Hero {
  canvas: HTMLCanvasElement;
  form: HTMLFormElement;
  land = new Land();
  base = document.createElement('canvas');
  mask = document.createElement('canvas');
  comp: Compositor | null = null;
  ctx2d: CanvasRenderingContext2D | null = null;
  view: View = { w: 1, h: 1, f: 1, cx: 0, cy: 0 };
  dpr = 1;
  sun = 14;
  drop = 1;
  hint: HTMLElement | null;
  needLand = true;
  needProfile = true;
  schedule: () => void;

  constructor(root: HTMLElement) {
    const canvas = root.querySelector<HTMLCanvasElement>('.sky');
    const form = root.querySelector<HTMLFormElement>('.hero-controls');
    if (!canvas || !form) throw new Error('hero markup');
    this.canvas = canvas;
    this.form = form;
    this.hint = form.querySelector('.hint');
    this.schedule = throttleFrame(() => this.render());

    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, alpha: false });
    if (gl) {
      try {
        this.comp = new Compositor(gl);
      } catch {
        this.comp = null;
      }
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.comp = null;
      });
      canvas.addEventListener('webglcontextrestored', () => {
        try {
          this.comp = new Compositor(gl);
          this.needLand = true;
          this.needProfile = true;
          this.schedule();
        } catch {
          this.comp = null;
        }
      });
    }
    if (!this.comp) {
      // No WebGL2: show the land alone.
      this.ctx2d = canvas.getContext('2d');
    }

    const sun = form.elements.namedItem('sun') as HTMLInputElement;
    const drop = form.elements.namedItem('drop') as HTMLInputElement;
    const sunOut = form.elements.namedItem('sunOut') as HTMLOutputElement;
    const dropOut = form.elements.namedItem('dropOut') as HTMLOutputElement;
    drop.value = String(Math.round(diameterToSlider(this.drop)));
    sun.value = String(this.sun);
    const read = () => {
      const s = Number(sun.value);
      const d = sliderToDiameter(Number(drop.value));
      if (s !== this.sun) this.needLand = true;
      if (formatDiameter(d) !== formatDiameter(this.drop)) this.needProfile = true;
      this.sun = s;
      this.drop = d;
      sunOut.value = `${s.toFixed(0)}°`;
      dropOut.value = formatDiameter(d);
      this.updateHint();
      this.schedule();
    };
    sun.addEventListener('input', read);
    drop.addEventListener('input', read);
    form.addEventListener('submit', (e) => e.preventDefault());
    read();

    new ResizeObserver(() => {
      this.needLand = true;
      this.schedule();
    }).observe(root);
  }

  updateHint(): void {
    if (!this.hint) return;
    let t: string;
    if (this.sun > 51) t = 'With the sun this high, both bows are below the skyline. Lower it.';
    else if (this.sun > 42)
      t = 'The sun is above 42°, so the main bow has sunk below the skyline. The fainter second bow still shows.';
    else if (this.drop < 0.08)
      t = 'Droplets this small spread every colour so wide that they blur into a white fogbow.';
    else if (this.drop < 0.35) t = 'In drizzle the extra bands inside the violet stand apart.';
    else t = 'The bow is a circle 42° around the shadow of your head. Raise the sun and it sinks.';
    this.hint.textContent = t;
  }

  layout(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const narrow = w < 720;
    const f = Math.max(w / 2.2, h / 1.9);
    this.view = { w, h, f, cx: w * (narrow ? 0.5 : 0.57), cy: h * (narrow ? 0.66 : 0.63) };
    const bw = Math.round(w * this.dpr);
    const bh = Math.round(h * this.dpr);
    for (const c of [this.canvas, this.base, this.mask]) {
      if (c.width !== bw || c.height !== bh) {
        c.width = bw;
        c.height = bh;
      }
    }
  }

  render(): void {
    if (this.needLand) {
      this.layout();
      this.paintLand();
      this.paintMask();
      this.comp?.setLand(this.base, this.mask);
      this.needLand = false;
    }
    if (this.comp) {
      if (this.needProfile) {
        this.comp.setProfile(profileFor(this.drop));
        this.needProfile = false;
      }
      this.comp.draw(this.view, this.dpr, this.sun, 0.34);
    } else if (this.ctx2d) {
      this.ctx2d.drawImage(this.base, 0, 0);
    }
  }

  paintLand(): void {
    const ctx = this.base.getContext('2d');
    if (!ctx) return;
    const v = this.view;
    const L = this.land;
    const light = sunTint(this.sun);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const { w, h } = v;

    // Sky.
    const top = project(v, 0, 60 * RAD)[1];
    const sky = ctx.createLinearGradient(0, Math.min(0, top), 0, v.cy);
    sky.addColorStop(0, '#1b2026');
    sky.addColorStop(0.55, '#2c343c');
    sky.addColorStop(0.92, '#4a535b');
    sky.addColorStop(1, '#646c71');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, v.cy + 4);
    // Cloud masses, drifting darker to the upper left behind the title.
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(L.clouds, -w * 0.05, -v.cy * 0.1, w * 1.1, v.cy * 1.05);
    ctx.restore();
    const vig = ctx.createRadialGradient(w * 0.1, 0, 0, w * 0.1, 0, Math.max(w, h) * 0.75);
    vig.addColorStop(0, 'rgba(12,15,19,0.55)');
    vig.addColorStop(1, 'rgba(12,15,19,0)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, v.cy);
    // A paler strip of distant sky on the skyline.
    const glow = ctx.createLinearGradient(0, v.cy - h * 0.12, 0, v.cy);
    glow.addColorStop(0, 'rgba(150,152,146,0)');
    glow.addColorStop(1, 'rgba(150,152,146,0.35)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, v.cy - h * 0.12, w, h * 0.12);
    // Rain shafts, feathered, then streaks.
    ctx.save();
    ctx.filter = `blur(${Math.round(w * 0.012)}px)`;
    for (const s of L.shafts) {
      const x = s.x * w;
      const g = ctx.createLinearGradient(0, v.cy - h * 0.5, 0, v.cy + 6);
      g.addColorStop(0, 'rgba(20,24,28,0)');
      g.addColorStop(0.45, `rgba(24,29,34,${s.a})`);
      g.addColorStop(1, `rgba(40,46,52,${s.a * 0.8})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - s.w * w * 0.3, v.cy - h * 0.5);
      ctx.lineTo(x + s.w * w * 0.3, v.cy - h * 0.5);
      ctx.lineTo(x + s.w * w * 0.6, v.cy + 6);
      ctx.lineTo(x - s.w * w * 0.4, v.cy + 6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.lineCap = 'round';
    for (const d of L.rain) {
      const x = d.x * w;
      const y = d.y * (v.cy + h * 0.04);
      const len = d.l * h;
      ctx.strokeStyle = `rgba(190,198,205,${d.a})`;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.12, y + len);
      ctx.stroke();
    }

    // Far ridge, hazy behind the rain.
    const skyline = (fn: (az: number) => number, baseDeg: number, fill: string | CanvasGradient) => {
      ctx.beginPath();
      const span = 100;
      for (let a = -span; a <= span; a += 0.5) {
        const [x, y] = project(v, a * RAD, fn(a * RAD) * RAD);
        if (a === -span) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      const [xr, yr] = project(v, span * RAD, baseDeg * RAD);
      const [xl, yl] = project(v, -span * RAD, baseDeg * RAD);
      ctx.lineTo(xr, yr);
      ctx.lineTo(xl, yl);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    skyline(L.ridge, -0.8, css(tint(hex('#646f72'), mix(light, [1, 1, 1], 0.6))));
    skyline(L.ridge2, -1.2, css(tint(hex('#57644f'), mix(light, [1, 1, 1], 0.4))));

    // Valley floor.
    const [, yFar] = project(v, 0, -0.5 * RAD);
    const [, yNear] = project(v, 0, -12 * RAD);
    const floor = ctx.createLinearGradient(0, yFar, 0, yNear);
    floor.addColorStop(0, css(tint(hex('#6c7564'), light)));
    floor.addColorStop(1, css(tint(hex('#6f8a45'), light)));
    ctx.fillStyle = floor;
    ctx.fillRect(0, yFar - 2, w, h - yFar + 4);
    const haze: RGB = hex('#7a8486');
    // Fields, far to near.
    const fields = [...L.fields].sort((a, b) => b.z - a.z);
    for (const fd of fields) {
      const c = mix(tint(fd.colour, light), haze, 1 - Math.exp(-fd.z / 2600));
      ctx.beginPath();
      fd.pts.forEach(([x, z], i) => {
        const [sx, sy] = ground(v, x, z);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = css(c);
      ctx.fill();
    }
    // Hedgerows.
    for (const hd of L.hedges) {
      const z = (hd[0][1] + hd[1][1]) / 2;
      const c = mix(hex('#3a4c2c'), haze, 1 - Math.exp(-z / 2200));
      ctx.strokeStyle = css(c, 0.85);
      ctx.lineWidth = Math.max(0.5, 380 / z);
      ctx.beginPath();
      const [ax, ay] = ground(v, hd[0][0], hd[0][1]);
      const [bx, by] = ground(v, hd[1][0], hd[1][1]);
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    // Houses.
    for (const hs of L.houses) {
      const [x0, y0] = ground(v, hs.x - hs.w / 2, hs.z);
      const [x1] = ground(v, hs.x + hs.w / 2, hs.z);
      const [, yt] = ground(v, hs.x, hs.z, EYE - hs.w * 0.55);
      const [, yr] = ground(v, hs.x, hs.z, EYE - hs.w * 0.95);
      const fade = 1 - Math.exp(-hs.z / 2600);
      ctx.fillStyle = css(mix(tint(hex('#e4ddcd'), light), haze, fade));
      ctx.fillRect(x0, yt, x1 - x0, y0 - yt);
      ctx.fillStyle = css(mix(hs.roof, haze, fade));
      ctx.beginPath();
      ctx.moveTo(x0 - 1, yt);
      ctx.lineTo((x0 + x1) / 2, yr);
      ctx.lineTo(x1 + 1, yt);
      ctx.closePath();
      ctx.fill();
    }
    // Trees, far to near: a few lobes each, darker below, lit from behind you.
    for (const t of L.trees) {
      const [x, y] = ground(v, t.x, t.z);
      const [, yTop] = ground(v, t.x, t.z, EYE - t.r * 1.7);
      const rad = Math.max(0.7, (y - yTop) * 0.42);
      const fade = 1 - Math.exp(-t.z / 2200);
      const dark = css(mix(hex('#2b3c21'), haze, fade));
      const lit = css(mix(tint(mix(hex('#4f6c34'), hex('#6b8842'), t.shade), light), haze, fade));
      // An irregular crown: lobe sizes and places vary with each tree.
      const q = t.shade;
      const lobes: [number, number, number][] = [
        [-0.5 - q * 0.2, -0.8, 0.5 + q * 0.15],
        [0.45 + q * 0.15, -0.85 - q * 0.1, 0.55 - q * 0.1],
        [-0.1 + q * 0.2, -1.3, 0.62],
        [0.2 - q * 0.3, -0.7, 0.55],
      ];
      ctx.fillStyle = dark;
      ctx.beginPath();
      for (const [ox, oy, r] of lobes) {
        ctx.moveTo(x + ox * rad + r * rad, y + oy * rad);
        ctx.arc(x + ox * rad, y + oy * rad, r * rad, 0, Math.PI * 2);
      }
      ctx.fill();
      if (rad > 1.4) {
        ctx.fillStyle = lit;
        ctx.beginPath();
        for (const [ox, oy, r] of lobes) {
          ctx.moveTo(x + ox * rad + r * rad * 0.72, y + (oy - 0.12) * rad);
          ctx.arc(x + ox * rad, y + (oy - 0.12) * rad, r * rad * 0.72, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    }

    // The hill you stand on.
    const crest = new Path2D();
    {
      const span = 100;
      for (let a = -span; a <= span; a += 0.5) {
        const [x, y] = project(v, a * RAD, L.crest(a * RAD) * RAD);
        if (a === -span) crest.moveTo(x, y);
        else crest.lineTo(x, y);
      }
      crest.lineTo(w + 50, h + 50);
      crest.lineTo(-50, h + 50);
      crest.closePath();
    }
    const [, yCrest] = project(v, 0, L.crest(0) * RAD);
    const hill = ctx.createLinearGradient(0, yCrest - 20, 0, h);
    hill.addColorStop(0, css(tint(hex('#94a95a'), light)));
    hill.addColorStop(0.5, css(tint(hex('#7a9447'), light)));
    hill.addColorStop(1, css(tint(hex('#5b7534'), light)));
    ctx.fillStyle = hill;
    ctx.fill(crest);
    ctx.save();
    ctx.clip(crest);
    // Grass.
    const grassDark = css(tint(hex('#4f6a2c'), light), 0.55);
    const grassLight = css(tint(hex('#b3c06e'), light), 0.5);
    for (const g of L.grass) {
      const x = g.x * w;
      const y = yCrest - 10 + g.y * (h - yCrest + 20);
      const len = (2 + g.y * 13) * g.l;
      ctx.strokeStyle = g.c < 0.55 ? grassDark : grassLight;
      ctx.lineWidth = 0.6 + g.y * 1.1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + g.a * len, y - len);
      ctx.stroke();
    }
    // Your shadow, with the head at the antisolar point.
    this.paintShadow(ctx);
    ctx.restore();
  }

  paintShadow(ctx: CanvasRenderingContext2D): void {
    const s = this.sun * RAD;
    if (s < 0.5 * RAD) return;
    const v = this.view;
    const eye = 1.65;
    const len = eye / Math.tan(s);
    // The outline in metres on the ground: half-width against distance ahead,
    // from the feet to the crown, foreshortened by the projection.
    const outline: [number, number][] = [
      [0.04, 0.13],
      [0.46, 0.15],
      [0.52, 0.19],
      [0.62, 0.2],
      [0.8, 0.23],
      [0.85, 0.2],
      [0.88, 0.08],
      [0.905, 0.07],
    ];
    // The head: an ellipse centred on the antisolar point.
    const hr = 0.11;
    // A head 0.26 m tall lies 0.26 / tan(sun) long on the ground: as a share of the shadow, 0.26 / eye.
    const hl = 0.13 / eye;
    for (let k = 0; k <= 10; k++) {
      const a = -0.35 * Math.PI + (k / 10) * 0.85 * Math.PI;
      outline.push([1 + Math.sin(a) * hl, Math.cos(a) * hr]);
    }
    const pts: [number, number][] = [];
    for (const [t, hw] of outline) pts.push(ground(v, hw, Math.max(0.3, len * t), eye));
    for (let i = outline.length - 1; i >= 0; i--) {
      const [t, hw] = outline[i];
      pts.push(ground(v, -hw, Math.max(0.3, len * t), eye));
    }
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    // The sun's half-degree disc softens a shadow with distance: past about
    // 40 m a body's umbra is gone, so the shadow fades out along its length.
    const [, yFeet] = ground(v, 0, 0.3, eye);
    const [, yFar] = ground(v, 0, len * 1.08, eye);
    const fadeTo = Math.max(0, 1 - (len * 1.08) / 42);
    const grad = ctx.createLinearGradient(0, yFeet, 0, yFar);
    grad.addColorStop(0, 'rgba(92,112,146,0.5)');
    grad.addColorStop(1, `rgba(92,112,146,${(0.5 * fadeTo).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.filter = `blur(${(1.5 + Math.min(4, len / 12)).toFixed(1)}px)`;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  paintMask(): void {
    const ctx = this.mask.getContext('2d');
    if (!ctx) return;
    const v = this.view;
    const L = this.land;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const [, yFar] = project(v, 0, -0.6 * RAD);
    const [, yNear] = project(v, 0, (L.crest(0) + 0.5) * RAD);
    const g = ctx.createLinearGradient(0, yFar, 0, yNear);
    g.addColorStop(0, 'rgb(235,235,235)');
    g.addColorStop(1, 'rgb(40,40,40)');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, v.w, yFar);
    ctx.fillStyle = g;
    ctx.fillRect(0, yFar, v.w, v.h - yFar);
    ctx.fillStyle = '#000';
    ctx.beginPath();
    for (let a = -100; a <= 100; a += 0.5) {
      const [x, y] = project(v, a * RAD, L.crest(a * RAD) * RAD);
      if (a === -100) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(v.w + 50, v.h + 50);
    ctx.lineTo(-50, v.h + 50);
    ctx.closePath();
    ctx.fill();
  }
}
