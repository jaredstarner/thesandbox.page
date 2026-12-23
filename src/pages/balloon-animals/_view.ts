// /balloon-animals/: draws the balloon in a photo studio with WebGL 2.
//
// Every frame the bubbles are re-meshed as tubes around a Catmull-Rom curve
// through their particles, with the radius taken from the balloon's own
// profile, so twists pinch to a point and the limp end tapers away. Lighting
// is a softbox and a strip light (their reflections are what make latex look
// like latex), ambient light occluded by spheres standing in for the bubbles,
// and the same spheres casting soft shadows on the floor.

import { Balloon, LATEX, NECK, R, SLACK, TAIL_R, type Span } from './_balloon';

export interface Palette {
  balloon: [number, number, number];
  cyc: [number, number, number];
}

const MAX_SPHERES = 112;
const FLOATS = 12;

const COMMON = /* glsl */ `
precision highp float;
uniform vec3 uCam;
uniform vec3 uCyc;
uniform vec4 uSph[${MAX_SPHERES}];
uniform int uSphN;
uniform vec3 uKeyDir;

vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }

float occlusion(vec3 p, vec3 n) {
  float ao = 1.0;
  for (int i = 0; i < ${MAX_SPHERES}; i++) {
    if (i >= uSphN) break;
    vec4 s = uSph[i];
    vec3 d = s.xyz - p;
    float l = length(d);
    if (l < 1e-3) continue;
    float k = max(dot(n, d / l), 0.0) * (s.w * s.w) / (l * l);
    ao *= 1.0 - clamp(k * 0.92, 0.0, 0.9);
  }
  return ao;
}

float shadow(vec3 p) {
  float lit = 1.0;
  for (int i = 0; i < ${MAX_SPHERES}; i++) {
    if (i >= uSphN) break;
    vec4 s = uSph[i];
    vec3 d = s.xyz - p;
    float t = dot(d, uKeyDir);
    if (t <= 0.0) continue;
    float h = length(d - uKeyDir * t);
    // A softbox about 24 degrees across: the penumbra grows with distance.
    float pen = 0.06 + t * 0.21;
    float o = 1.0 - smoothstep(s.w - pen, s.w + pen, h);
    lit *= 1.0 - o * 0.82;
  }
  return lit;
}

vec3 tonemap(vec3 c) {
  c *= 0.92;
  vec3 a = c * (2.51 * c + 0.03);
  vec3 b = c * (2.43 * c + 0.59) + 0.14;
  c = clamp(a / b, 0.0, 1.0);
  return pow(c, vec3(1.0 / 2.2));
}
`;

const BG_VS = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p * 2.0 - 1.0;
  gl_Position = vec4(vUv, 0.0, 1.0);
}`;

const BG_FS = /* glsl */ `#version 300 es
${COMMON}
uniform mat4 uInvVP;
uniform vec3 uFocus;
uniform vec4 uBound;
in vec2 vUv;
out vec4 frag;
void main() {
  vec4 near = uInvVP * vec4(vUv, -1.0, 1.0);
  vec4 far = uInvVP * vec4(vUv, 1.0, 1.0);
  vec3 ro = near.xyz / near.w;
  vec3 rd = normalize(far.xyz / far.w - ro);
  vec3 cyc = toLinear(uCyc);
  vec3 col;
  // The paper sweep: a floor that curves up into the wall well behind the work.
  float t = rd.y < -1e-4 ? -ro.y / rd.y : 1e9;
  vec3 wall = cyc * (0.86 + 0.14 * smoothstep(-0.2, 0.5, rd.y));
  if (t < 5000.0) {
    vec3 p = ro + rd * t;
    float dist = length(p.xz - uFocus.xz);
    float sweep = smoothstep(260.0, 900.0, dist);
    // Only floor near the balloon can be shaded by it.
    bool near = length(p.xz - uBound.xz) < uBound.w;
    float ao = near ? occlusion(p, vec3(0, 1, 0)) : 1.0;
    float sh = near ? shadow(p) : 1.0;
    float key = 0.62 + 0.38 * sh;
    vec3 floorCol = cyc * (0.92 - 0.08 * smoothstep(0.0, 300.0, dist));
    col = floorCol * key * mix(ao, 1.0, 0.15);
    col = mix(col, wall, sweep);
  } else {
    col = wall;
  }
  // A soft pool of light where the work sits.
  vec2 v = vUv * vec2(0.9, 1.0);
  col *= 1.06 - 0.22 * dot(v, v);
  frag = vec4(tonemap(col * 1.18), 1.0);
}`;

const MESH_VS = /* glsl */ `#version 300 es
precision highp float;
uniform mat4 uVP;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec3 aCol;
layout(location = 3) in vec3 aMat;
out vec3 vPos;
out vec3 vNor;
out vec3 vCol;
out vec3 vMat;
void main() {
  vPos = aPos;
  vNor = aNor;
  vCol = aCol;
  vMat = aMat;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const MESH_FS = /* glsl */ `#version 300 es
${COMMON}
uniform vec3 uKeyU;
uniform vec3 uKeyV;
in vec3 vPos;
in vec3 vNor;
in vec3 vCol;
in vec3 vMat;
out vec4 frag;

// A rectangular softbox seen in the reflection, with soft edges.
float softbox(vec3 r, vec3 dir, vec3 u, vec3 v, vec2 size, float soft) {
  float d = dot(r, dir);
  if (d <= 0.0) return 0.0;
  vec3 q = r / d;
  float a = dot(q, u);
  float b = dot(q, v);
  vec2 e = vec2(abs(a), abs(b)) - size;
  return (1.0 - smoothstep(-soft, soft, e.x)) * (1.0 - smoothstep(-soft, soft, e.y));
}

void main() {
  vec3 n = normalize(vNor);
  vec3 v = normalize(uCam - vPos);
  float kind = vMat.z;
  if (kind > 1.5 && dot(n, v) < 0.0) n = -n;
  float fill = vMat.x;
  float stretch = vMat.y;
  vec3 base = toLinear(vCol);
  // Unstretched latex near a twist is thicker: deeper colour, less light through.
  vec3 deep = base * base * 0.9;
  vec3 albedo = mix(deep, base, mix(0.35, 1.0, stretch));
  float plastic = step(0.5, kind) * step(kind, 1.5);

  float ndl = dot(n, uKeyDir);
  float wrap = clamp((ndl + 0.35) / 1.35, 0.0, 1.0);
  float sh = shadow(vPos + n * 0.6);
  float ao = occlusion(vPos + n * 0.15, n);
  vec3 cyc = toLinear(uCyc);
  vec3 sky = mix(vec3(1.0), cyc, 0.35);
  vec3 bounce = cyc * 0.85;
  vec3 amb = mix(bounce, sky, n.y * 0.5 + 0.5) * 0.3;

  vec3 col = albedo * (wrap * 1.02 * mix(0.3, 1.0, sh) + amb * ao);
  // Light through the latex: saturated colour where the key comes from behind.
  float back = clamp(-ndl, 0.0, 1.0) * (1.0 - abs(dot(n, v)));
  col += base * base * back * 0.9 * fill * stretch;

  // Reflections: the softbox, a strip light behind, and the room at grazing angles.
  vec3 r = reflect(-v, n);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  float fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  float gloss = mix(0.5, 1.0, fill) * (1.0 - plastic * 0.5);
  float soft = mix(0.16, 0.035, gloss);
  float key = softbox(r, uKeyDir, uKeyU, uKeyV, vec2(0.34, 0.22), soft);
  vec3 stripDir = normalize(vec3(0.75, 0.25, -0.62));
  vec3 stripU = normalize(cross(stripDir, vec3(0, 1, 0)));
  vec3 stripV = cross(stripU, stripDir);
  float strip = softbox(r, stripDir, stripU, stripV, vec2(0.07, 0.6), soft * 1.3);
  vec3 env = mix(bounce * 0.9, sky * 1.1, smoothstep(-0.25, 0.35, r.y));
  float spec = (0.05 + fres) * gloss;
  col += vec3(key) * 3.2 * (0.06 + fres) * gloss * mix(0.4, 1.0, sh);
  col += vec3(strip) * 1.6 * (0.08 + fres);
  col += env * spec * 0.9 * ao;
  if (kind > 1.5) col *= 0.85;
  frag = vec4(tonemap(col), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const make = (type: number, src: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'shader');
    return sh;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
  return prog;
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export class Camera {
  yaw = -0.5;
  pitch = 0.32;
  dist = 260;
  zoom = 1;
  target: V3 = [0, 40, 0];
  fov = (32 * Math.PI) / 180;
  aspect = 1;
  /** Share of the width kept clear for the card, and a lens shift (NDC) to centre the work beside it. */
  reserve = 0;
  shiftX = 0;
  shiftY = 0;
  eye: V3 = [0, 0, 0];
  view = new Float32Array(16);
  proj = new Float32Array(16);
  vp = new Float32Array(16);
  inv = new Float32Array(16);

  update(): void {
    const d = this.dist * this.zoom;
    const cp = Math.cos(this.pitch);
    this.eye = [
      this.target[0] + Math.sin(this.yaw) * cp * d,
      this.target[1] + Math.sin(this.pitch) * d,
      this.target[2] + Math.cos(this.yaw) * cp * d,
    ];
    lookAt(this.view, this.eye, this.target);
    perspective(this.proj, this.fov, this.aspect, 4, 6000);
    this.proj[8] = -this.shiftX;
    this.proj[9] = -this.shiftY;
    mul(this.vp, this.proj, this.view);
    invert(this.inv, this.vp);
  }

  /** Screen position (CSS px) of a world point, and its depth. */
  project(p: V3, w: number, h: number): [number, number, number] {
    const m = this.vp;
    const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
    const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    const ww = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return [((x / ww) * 0.5 + 0.5) * w, (1 - ((y / ww) * 0.5 + 0.5)) * h, ww];
  }

  ray(sx: number, sy: number, w: number, h: number): { o: V3; d: V3 } {
    const nx = (sx / w) * 2 - 1;
    const ny = 1 - (sy / h) * 2;
    const a = transform(this.inv, [nx, ny, -1]);
    const b = transform(this.inv, [nx, ny, 1]);
    return { o: a, d: norm(sub(b, a)) };
  }
}

function transform(m: Float32Array, p: V3): V3 {
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return [x / w, y / w, z / w];
}

function lookAt(out: Float32Array, eye: V3, at: V3): void {
  const f = norm(sub(at, eye));
  const s = norm(cross(f, [0, 1, 0]));
  const u = cross(s, f);
  out.set([
    s[0],
    u[0],
    -f[0],
    0,
    s[1],
    u[1],
    -f[1],
    0,
    s[2],
    u[2],
    -f[2],
    0,
    -dot(s, eye),
    -dot(u, eye),
    dot(f, eye),
    1,
  ]);
}

function perspective(out: Float32Array, fov: number, aspect: number, near: number, far: number): void {
  const f = 1 / Math.tan(fov / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
}

function mul(out: Float32Array, a: Float32Array, b: Float32Array): void {
  const r = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let rr = 0; rr < 4; rr++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += a[k * 4 + rr] * b[c * 4 + k];
      r[c * 4 + rr] = v;
    }
  out.set(r);
}

function invert(out: Float32Array, m: Float32Array): void {
  const inv = new Float64Array(16);
  inv[0] =
    m[5] * m[10] * m[15] -
    m[5] * m[11] * m[14] -
    m[9] * m[6] * m[15] +
    m[9] * m[7] * m[14] +
    m[13] * m[6] * m[11] -
    m[13] * m[7] * m[10];
  inv[4] =
    -m[4] * m[10] * m[15] +
    m[4] * m[11] * m[14] +
    m[8] * m[6] * m[15] -
    m[8] * m[7] * m[14] -
    m[12] * m[6] * m[11] +
    m[12] * m[7] * m[10];
  inv[8] =
    m[4] * m[9] * m[15] -
    m[4] * m[11] * m[13] -
    m[8] * m[5] * m[15] +
    m[8] * m[7] * m[13] +
    m[12] * m[5] * m[11] -
    m[12] * m[7] * m[9];
  inv[12] =
    -m[4] * m[9] * m[14] +
    m[4] * m[10] * m[13] +
    m[8] * m[5] * m[14] -
    m[8] * m[6] * m[13] -
    m[12] * m[5] * m[10] +
    m[12] * m[6] * m[9];
  inv[1] =
    -m[1] * m[10] * m[15] +
    m[1] * m[11] * m[14] +
    m[9] * m[2] * m[15] -
    m[9] * m[3] * m[14] -
    m[13] * m[2] * m[11] +
    m[13] * m[3] * m[10];
  inv[5] =
    m[0] * m[10] * m[15] -
    m[0] * m[11] * m[14] -
    m[8] * m[2] * m[15] +
    m[8] * m[3] * m[14] +
    m[12] * m[2] * m[11] -
    m[12] * m[3] * m[10];
  inv[9] =
    -m[0] * m[9] * m[15] +
    m[0] * m[11] * m[13] +
    m[8] * m[1] * m[15] -
    m[8] * m[3] * m[13] -
    m[12] * m[1] * m[11] +
    m[12] * m[3] * m[9];
  inv[13] =
    m[0] * m[9] * m[14] -
    m[0] * m[10] * m[13] -
    m[8] * m[1] * m[14] +
    m[8] * m[2] * m[13] +
    m[12] * m[1] * m[10] -
    m[12] * m[2] * m[9];
  inv[2] =
    m[1] * m[6] * m[15] -
    m[1] * m[7] * m[14] -
    m[5] * m[2] * m[15] +
    m[5] * m[3] * m[14] +
    m[13] * m[2] * m[7] -
    m[13] * m[3] * m[6];
  inv[6] =
    -m[0] * m[6] * m[15] +
    m[0] * m[7] * m[14] +
    m[4] * m[2] * m[15] -
    m[4] * m[3] * m[14] -
    m[12] * m[2] * m[7] +
    m[12] * m[3] * m[6];
  inv[10] =
    m[0] * m[5] * m[15] -
    m[0] * m[7] * m[13] -
    m[4] * m[1] * m[15] +
    m[4] * m[3] * m[13] +
    m[12] * m[1] * m[7] -
    m[12] * m[3] * m[5];
  inv[14] =
    -m[0] * m[5] * m[14] +
    m[0] * m[6] * m[13] +
    m[4] * m[1] * m[14] -
    m[4] * m[2] * m[13] -
    m[12] * m[1] * m[6] +
    m[12] * m[2] * m[5];
  inv[3] =
    -m[1] * m[6] * m[11] +
    m[1] * m[7] * m[10] +
    m[5] * m[2] * m[11] -
    m[5] * m[3] * m[10] -
    m[9] * m[2] * m[7] +
    m[9] * m[3] * m[6];
  inv[7] =
    m[0] * m[6] * m[11] -
    m[0] * m[7] * m[10] -
    m[4] * m[2] * m[11] +
    m[4] * m[3] * m[10] +
    m[8] * m[2] * m[7] -
    m[8] * m[3] * m[6];
  inv[11] =
    -m[0] * m[5] * m[11] +
    m[0] * m[7] * m[9] +
    m[4] * m[1] * m[11] -
    m[4] * m[3] * m[9] -
    m[8] * m[1] * m[7] +
    m[8] * m[3] * m[5];
  inv[15] =
    m[0] * m[5] * m[10] -
    m[0] * m[6] * m[9] -
    m[4] * m[1] * m[10] +
    m[4] * m[2] * m[9] +
    m[8] * m[1] * m[6] -
    m[8] * m[2] * m[5];
  let det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
  det = det === 0 ? 1 : 1 / det;
  for (let i = 0; i < 16; i++) out[i] = inv[i] * det;
}

/** Mesh builder: interleaved position, normal, colour, material. */
class Mesh {
  v = new Float32Array(FLOATS * 60000);
  i = new Uint32Array(360000);
  nv = 0;
  ni = 0;
  reset() {
    this.nv = 0;
    this.ni = 0;
  }
  vert(p: V3, n: V3, c: V3, m: V3): number {
    if (this.nv >= 60000) return this.nv - 1;
    const o = this.nv * FLOATS;
    const v = this.v;
    v[o] = p[0];
    v[o + 1] = p[1];
    v[o + 2] = p[2];
    v[o + 3] = n[0];
    v[o + 4] = n[1];
    v[o + 5] = n[2];
    v[o + 6] = c[0];
    v[o + 7] = c[1];
    v[o + 8] = c[2];
    v[o + 9] = m[0];
    v[o + 10] = m[1];
    v[o + 11] = m[2];
    return this.nv++;
  }
  tri(a: number, b: number, c: number) {
    if (this.ni + 3 > this.i.length) return;
    this.i[this.ni++] = a;
    this.i[this.ni++] = b;
    this.i[this.ni++] = c;
  }
}

export class View {
  gl: WebGL2RenderingContext;
  cam = new Camera();
  width = 1;
  height = 1;
  private bg: WebGLProgram;
  private mesh: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;
  private ibo: WebGLBuffer;
  private build = new Mesh();
  private spheres = new Float32Array(MAX_SPHERES * 4);
  private sphereN = 0;
  private uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  keyDir: V3 = norm([-0.5, 0.82, 0.52]);

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.bg = compile(gl, BG_VS, BG_FS);
    this.mesh = compile(gl, MESH_VS, MESH_FS);
    this.vao = gl.createVertexArray()!;
    this.vbo = gl.createBuffer()!;
    this.ibo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.build.v.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.build.i.byteLength, gl.DYNAMIC_DRAW);
    const stride = FLOATS * 4;
    for (let a = 0; a < 4; a++) {
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 3, gl.FLOAT, false, stride, a * 12);
    }
    gl.bindVertexArray(null);
  }

  private u(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    let m = this.uniforms.get(prog);
    if (!m) {
      m = new Map();
      this.uniforms.set(prog, m);
    }
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(prog, name));
    return m.get(name) ?? null;
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.width = w;
    this.height = h;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.cam.aspect = w / Math.max(1, h);
  }

  render(b: Balloon, pal: Palette, extras: { pumpTip: boolean }): void {
    const gl = this.gl;
    this.cam.update();
    this.collectSpheres(b);
    this.meshBalloon(b, pal.balloon, extras.pumpTip);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.bg);
    this.common(this.bg, pal);
    gl.uniformMatrix4fv(this.u(this.bg, 'uInvVP'), false, this.cam.inv);
    gl.uniform3fv(this.u(this.bg, 'uFocus'), this.cam.target);
    gl.uniform4fv(this.u(this.bg, 'uBound'), this.bound);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (this.build.ni === 0) return;
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.mesh);
    this.common(this.mesh, pal);
    gl.uniformMatrix4fv(this.u(this.mesh, 'uVP'), false, this.cam.vp);
    const ku = norm(cross(this.keyDir, [0, 1, 0]));
    const kv = cross(ku, this.keyDir);
    gl.uniform3fv(this.u(this.mesh, 'uKeyU'), ku);
    gl.uniform3fv(this.u(this.mesh, 'uKeyV'), kv);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.build.v, 0, this.build.nv * FLOATS);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, this.build.i, 0, this.build.ni);
    gl.drawElements(gl.TRIANGLES, this.build.ni, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
  }

  private common(prog: WebGLProgram, pal: Palette): void {
    const gl = this.gl;
    gl.uniform3fv(this.u(prog, 'uCam'), this.cam.eye);
    gl.uniform3fv(this.u(prog, 'uCyc'), pal.cyc);
    gl.uniform3fv(this.u(prog, 'uKeyDir'), this.keyDir);
    gl.uniform4fv(this.u(prog, 'uSph[0]'), this.spheres);
    gl.uniform1i(this.u(prog, 'uSphN'), this.sphereN);
  }

  /** Where on the floor the bubbles' shadows can fall: centre and reach. */
  private bound = new Float32Array(4);

  /** Spheres standing in for the bubbles, for shadows and occlusion. */
  private collectSpheres(b: Balloon): void {
    let k = 0;
    const out = this.spheres;
    if (!b.gone) {
      for (let i = 0; i < b.n - 1 && k < MAX_SPHERES; i++) {
        if (b.link[i + 1] < 0) continue;
        const [r] = b.radiusAt((b.s[i] + b.s[i + 1]) / 2);
        if (r < 0.9) continue;
        out[k * 4] = (b.x[i * 3] + b.x[i * 3 + 3]) / 2;
        out[k * 4 + 1] = (b.x[i * 3 + 1] + b.x[i * 3 + 4]) / 2;
        out[k * 4 + 2] = (b.x[i * 3 + 2] + b.x[i * 3 + 5]) / 2;
        out[k * 4 + 3] = r * 0.96;
        k++;
      }
    }
    this.sphereN = k;
    // Shadows stretch away from the key light with height: reach covers the farthest.
    let lo = [Infinity, Infinity, Infinity];
    let hi = [-Infinity, -Infinity, -Infinity];
    for (let q = 0; q < k; q++)
      for (let c = 0; c < 3; c++) {
        lo[c] = Math.min(lo[c], out[q * 4 + c] - out[q * 4 + 3]);
        hi[c] = Math.max(hi[c], out[q * 4 + c] + out[q * 4 + 3]);
      }
    if (!k) {
      lo = [0, 0, 0];
      hi = [0, 0, 0];
    }
    const reach = Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) / 2 + hi[1] * 1.3 + 40;
    this.bound.set([(lo[0] + hi[0]) / 2, 0, (lo[2] + hi[2]) / 2, k ? reach : 0]);
  }

  private meshBalloon(b: Balloon, colour: V3, pumpTip: boolean): void {
    const m = this.build;
    m.reset();
    if (!b.gone) {
      for (const span of b.spans) {
        if (b.isPopped(span)) continue;
        this.tube(b, span, colour);
      }
      for (const pt of b.sortedPoints()) this.knot(b, pt.id, colour);
      if (pumpTip) this.pumpTip(b);
    }
    for (const sh of b.shreds) this.shred(sh, colour);
  }

  /** Indices of the particles in a span, in order. */
  private spanParticles(b: Balloon, span: Span): number[] {
    const out: number[] = [];
    for (let i = 0; i < b.n; i++) if (b.s[i] >= span.a - 1e-6 && b.s[i] <= span.b + 1e-6) out.push(i);
    return out;
  }

  private tube(b: Balloon, span: Span, colour: V3): void {
    const idx = this.spanParticles(b, span);
    if (idx.length < 2) return;
    const P = (k: number): V3 => {
      if (k < 0) {
        const a = P(0);
        const c = P(1);
        return [2 * a[0] - c[0], 2 * a[1] - c[1], 2 * a[2] - c[2]];
      }
      if (k >= idx.length) {
        const a = P(idx.length - 1);
        const c = P(idx.length - 2);
        return [2 * a[0] - c[0], 2 * a[1] - c[1], 2 * a[2] - c[2]];
      }
      const i = idx[k];
      return [b.x[i * 3], b.x[i * 3 + 1], b.x[i * 3 + 2]];
    };
    const S = idx.map((i) => b.s[i]);
    const curve = (sv: number): [V3, V3] => {
      let k = 0;
      while (k < S.length - 2 && S[k + 1] < sv) k++;
      const t = S[k + 1] > S[k] ? Math.min(1, Math.max(0, (sv - S[k]) / (S[k + 1] - S[k]))) : 0;
      const p0 = P(k - 1);
      const p1 = P(k);
      const p2 = P(k + 1);
      const p3 = P(k + 2);
      const t2 = t * t;
      const t3 = t2 * t;
      const pos: V3 = [0, 0, 0];
      const tan: V3 = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        pos[c] =
          0.5 *
          (2 * p1[c] +
            (-p0[c] + p2[c]) * t +
            (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 +
            (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3);
        tan[c] =
          0.5 *
          (-p0[c] +
            p2[c] +
            2 * (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t +
            3 * (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t2);
      }
      return [pos, norm(tan)];
    };

    // Sample along the latex: close together where the shape changes.
    const end = span.b;
    const samples: number[] = [];
    let sv = span.a;
    const inflatedTo = span.kind === 'open' ? b.front : span.b;
    while (sv < end) {
      samples.push(sv);
      const nearEnd = Math.min(sv - span.a, inflatedTo - sv);
      const inflated = span.kind !== 'nozzle' && sv < inflatedTo + R;
      const step = !inflated ? 1.6 : nearEnd < R ? 0.28 : 0.6;
      sv += step;
    }
    samples.push(end);

    const segs = 22;
    const ringR: number[] = [];
    const ringF: number[] = [];
    const ringC: V3[] = [];
    const ringT: V3[] = [];
    const tight = (sv2: number) => this.tightness(b, span, sv2);
    for (const s2 of samples) {
      const [r, fr] = b.radiusAt(s2, span);
      // The rounded front is inflated latex like the rest; only past it is the latex limp.
      const f = span.kind === 'open' ? Math.min(1, Math.max(0, (b.front + 0.4 - s2) / 0.8)) : fr;
      const tt = tight(s2);
      ringR.push(r + (Math.min(R, Math.max(r, R * 0.9)) - r) * (1 - tt));
      ringF.push(f);
      const [c, t] = curve(s2);
      ringC.push(c);
      ringT.push(t);
    }
    // The inflated front is a dome on the bubble's own axis: draw it straight on from
    // where it starts rounding, whatever the limp end does, and ease the limp end onto it.
    if (span.kind === 'open' && b.front > span.a + 2 * R) {
      const s0 = b.front - 1.8 * R;
      const [c0, t0] = curve(s0);
      let shift: V3 | null = null;
      for (let k = 0; k < samples.length; k++) {
        const s2 = samples[k];
        if (s2 <= s0) continue;
        if (s2 <= b.front) {
          const d = s2 - s0;
          ringC[k] = [c0[0] + t0[0] * d, c0[1] + t0[1] * d, c0[2] + t0[2] * d];
          ringT[k] = t0;
          continue;
        }
        if (!shift) {
          const d = b.front - s0;
          const [cf] = curve(b.front);
          shift = [c0[0] + t0[0] * d - cf[0], c0[1] + t0[1] * d - cf[1], c0[2] + t0[2] * d - cf[2]];
        }
        const fade = Math.max(0, 1 - (s2 - b.front) / 10);
        ringC[k] = [ringC[k][0] + shift[0] * fade, ringC[k][1] + shift[1] * fade, ringC[k][2] + shift[2] * fade];
      }
    }
    // Parallel-transported frames.
    let nrm: V3 = norm(cross(ringT[0], Math.abs(ringT[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const base = m0(this.build);
    const count = samples.length;
    for (let k = 0; k < count; k++) {
      const t = ringT[k];
      nrm = norm(sub(nrm, scale(t, dot(nrm, t))));
      const bin = cross(t, nrm);
      const r = ringR[k];
      const kp = Math.min(count - 1, k + 1);
      const km = Math.max(0, k - 1);
      const dl = Math.hypot(...sub(ringC[kp], ringC[km])) || 1e-3;
      const drdl = (ringR[kp] - ringR[km]) / dl;
      const f = ringF[k];
      // Latex is thick and dark where it is unstretched: at a twist's neck, and past the
      // inflated front. The rounded front itself is as stretched as the rest of the bubble.
      const stretch =
        span.kind === 'open' && samples[k] > span.a + R ? f : Math.min(1, Math.max(0, (r - TAIL_R) / (R - TAIL_R)));
      // Limp latex lies flat; the inflated dome stays round.
      const flat = span.kind === 'open' && samples[k] > b.front ? 1 - f : 0;
      for (let j = 0; j < segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        // Limp latex lies a little flat: an ellipse rather than a round tube.
        const rx = r * (1 + flat * 0.45);
        const ry = r * (1 - flat * 0.3);
        const rad: V3 = [nrm[0] * ca + bin[0] * sa, nrm[1] * ca + bin[1] * sa, nrm[2] * ca + bin[2] * sa];
        const p: V3 = [
          ringC[k][0] + (nrm[0] * ca * rx + bin[0] * sa * ry),
          ringC[k][1] + (nrm[1] * ca * rx + bin[1] * sa * ry),
          ringC[k][2] + (nrm[2] * ca * rx + bin[2] * sa * ry),
        ];
        const radN: V3 = norm([
          nrm[0] * ca * ry + bin[0] * sa * rx,
          nrm[1] * ca * ry + bin[1] * sa * rx,
          nrm[2] * ca * ry + bin[2] * sa * rx,
        ]);
        void rad;
        const n = norm(sub(radN, scale(t, drdl)));
        this.build.vert(p, n, colour, [f, stretch, 0]);
      }
    }
    for (let k = 0; k < count - 1; k++) {
      for (let j = 0; j < segs; j++) {
        const a = base + k * segs + j;
        const b2 = base + k * segs + ((j + 1) % segs);
        const c = a + segs;
        const d = b2 + segs;
        this.build.tri(a, c, b2);
        this.build.tri(b2, c, d);
      }
    }
  }

  /** 0 just as a twist is made, 1 once it is tight: the bubble pinches in over a quarter second. */
  private tightness(b: Balloon, span: Span, sv: number): number {
    if (span.kind === 'nozzle') return 1;
    const ends: [number, number][] = [];
    for (const pt of b.points) {
      if (Math.abs(pt.s - span.a) < 1e-6 || Math.abs(pt.s - span.b) < 1e-6) ends.push([pt.s, pt.born]);
    }
    let t = 1;
    for (const [s0, born] of ends) {
      const age = b.time - born;
      if (age > 0.3) continue;
      const k = Math.min(1, Math.max(0, age / 0.25));
      const near = Math.exp(-Math.abs(sv - s0) / R);
      t = Math.min(t, 1 - (1 - k * k) * near);
    }
    return t;
  }

  private knot(b: Balloon, id: number, colour: V3): void {
    const i = b.particleOf(id);
    if (i < 0) return;
    if (id === 0 && !b.tied) return;
    const c: V3 = [b.x[i * 3], b.x[i * 3 + 1], b.x[i * 3 + 2]];
    const size = id === 0 ? 0.95 : 0.62;
    const rings = 7;
    const segs = 10;
    const base = m0(this.build);
    for (let a = 0; a <= rings; a++) {
      const th = (a / rings) * Math.PI;
      for (let j = 0; j < segs; j++) {
        const ph = (j / segs) * Math.PI * 2;
        // Twisted latex: a ball with a spiral of wrinkles.
        const wob = 1 + 0.14 * Math.sin(ph * 3 + th * 5 + id * 1.7);
        const n: V3 = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
        const p: V3 = [c[0] + n[0] * size * wob, c[1] + n[1] * size * wob, c[2] + n[2] * size * wob];
        this.build.vert(p, n, colour, [0.7, 0.05, 0]);
      }
    }
    for (let a = 0; a < rings; a++)
      for (let j = 0; j < segs; j++) {
        const p = base + a * segs + j;
        const q = base + a * segs + ((j + 1) % segs);
        this.build.tri(p, p + segs, q);
        this.build.tri(q, p + segs, q + segs);
      }
  }

  private pumpTip(b: Balloon): void {
    if (b.n < 2) return;
    const a: V3 = [b.x[0], b.x[1], b.x[2]];
    const c: V3 = [b.x[3], b.x[4], b.x[5]];
    const dir = norm(sub(a, c));
    const nrm = norm(cross(dir, [0, 0, 1]));
    const bin = cross(dir, nrm);
    const black: V3 = [0.1, 0.1, 0.12];
    const red: V3 = [0.86, 0.22, 0.19];
    // The hand pump: a black tip the nozzle is pushed over, a collar, and the red barrel running out of shot.
    const prof: [number, number, V3][] = [
      [-1.4, 0.42, black],
      [0.2, 0.5, black],
      [0.2, 0.62, black],
      [3.2, 0.95, black],
      [3.2, 1.5, black],
      [5.2, 1.5, black],
      [5.2, 2.6, red],
      [80, 2.6, red],
    ];
    const segs = 18;
    const base = m0(this.build);
    for (const [along, r, col] of prof) {
      for (let j = 0; j < segs; j++) {
        const ang = (j / segs) * Math.PI * 2;
        const n: V3 = [
          nrm[0] * Math.cos(ang) + bin[0] * Math.sin(ang),
          nrm[1] * Math.cos(ang) + bin[1] * Math.sin(ang),
          nrm[2] * Math.cos(ang) + bin[2] * Math.sin(ang),
        ];
        const p: V3 = [
          a[0] + dir[0] * along + n[0] * r,
          a[1] + dir[1] * along + n[1] * r,
          a[2] + dir[2] * along + n[2] * r,
        ];
        this.build.vert(p, n, col, [0.5, 1, 1]);
      }
    }
    for (let k = 0; k < prof.length - 1; k++)
      for (let j = 0; j < segs; j++) {
        const p = base + k * segs + j;
        const q = base + k * segs + ((j + 1) % segs);
        this.build.tri(p, p + segs, q);
        this.build.tri(q, p + segs, q + segs);
      }
  }

  private shred(sh: Balloon['shreds'][number], colour: V3): void {
    const ax = norm([sh.ax, sh.ay, sh.az]);
    const up: V3 = sh.rest ? [0, 1, 0] : norm(cross(ax, [0.3, 1, 0.2]));
    const side = norm(cross(up, ax));
    const ca = Math.cos(sh.angle);
    const sa = Math.sin(sh.angle);
    const u: V3 = sh.rest
      ? [Math.cos(sh.angle), 0, Math.sin(sh.angle)]
      : [ax[0] * ca + side[0] * sa, ax[1] * ca + side[1] * sa, ax[2] * ca + side[2] * sa];
    const v: V3 = norm(cross(up, u));
    const base = m0(this.build);
    const L = sh.size * 1.4;
    const W = sh.size * 0.55;
    for (let a = 0; a < 3; a++)
      for (let c = 0; c < 2; c++) {
        const t = a / 2 - 0.5;
        const curl = (sh.rest ? 0.25 : 1) * sh.curl * t * t * L;
        const p: V3 = [
          sh.x + u[0] * t * L + v[0] * (c - 0.5) * W + up[0] * curl,
          sh.y + u[1] * t * L + v[1] * (c - 0.5) * W + up[1] * curl + (sh.rest ? 0.05 : 0),
          sh.z + u[2] * t * L + v[2] * (c - 0.5) * W + up[2] * curl,
        ];
        const n = norm([up[0] - u[0] * t * sh.curl, up[1] - u[1] * t * sh.curl, up[2] - u[2] * t * sh.curl]);
        this.build.vert(p, n, colour, [0.2, 0.1, 2]);
      }
    for (let a = 0; a < 2; a++) {
      const p = base + a * 2;
      this.build.tri(p, p + 2, p + 1);
      this.build.tri(p + 1, p + 2, p + 3);
    }
  }

  /** The point on the balloon under the pointer, as a latex coordinate. */
  pick(b: Balloon, sx: number, sy: number): { s: number; i: number; p: V3 } | null {
    if (b.gone) return null;
    const { o, d } = this.cam.ray(sx, sy, this.width, this.height);
    let best = Infinity;
    let hit: { s: number; i: number; p: V3 } | null = null;
    for (let i = 0; i < b.n - 1; i++) {
      if (b.link[i + 1] < 0) continue;
      const a: V3 = [b.x[i * 3], b.x[i * 3 + 1], b.x[i * 3 + 2]];
      const c: V3 = [b.x[i * 3 + 3], b.x[i * 3 + 4], b.x[i * 3 + 5]];
      const [rm] = b.radiusAt((b.s[i] + b.s[i + 1]) / 2);
      const r = Math.max(rm, 1.4);
      const res = rayCapsule(o, d, a, c, r);
      if (res && res.t < best) {
        best = res.t;
        hit = { s: b.s[i] + (b.s[i + 1] - b.s[i]) * res.u, i: res.u < 0.5 ? i : i + 1, p: res.p };
      }
    }
    return hit;
  }
}

function m0(m: Mesh): number {
  return m.nv;
}

function scale(a: V3, k: number): V3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}

/** Ray against a capsule: nearest hit distance, the hit point, and where along the axis it lies. */
function rayCapsule(o: V3, d: V3, a: V3, b: V3, r: number): { t: number; u: number; p: V3 } | null {
  const ba = sub(b, a);
  const oa = sub(o, a);
  const baba = dot(ba, ba);
  const bard = dot(ba, d);
  const baoa = dot(ba, oa);
  const rdoa = dot(d, oa);
  const oaoa = dot(oa, oa);
  const aa = baba - bard * bard;
  let bb = baba * rdoa - baoa * bard;
  let cc = baba * oaoa - baoa * baoa - r * r * baba;
  let h = bb * bb - aa * cc;
  let t = -1;
  if (h >= 0 && aa > 1e-9) {
    t = (-bb - Math.sqrt(h)) / aa;
    const y = baoa + t * bard;
    if (!(y > 0 && y < baba)) t = -1;
  }
  if (t < 0) {
    // Caps
    for (const end of [a, b]) {
      const oc = sub(o, end);
      bb = dot(d, oc);
      cc = dot(oc, oc) - r * r;
      h = bb * bb - cc;
      if (h > 0) {
        const tt = -bb - Math.sqrt(h);
        if (tt > 0 && (t < 0 || tt < t)) t = tt;
      }
    }
  }
  if (t < 0) return null;
  const p: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  const u = baba > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ba) / baba)) : 0;
  return { t, u, p };
}

export { LATEX, NECK, SLACK };
