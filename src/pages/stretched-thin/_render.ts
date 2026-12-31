// The studio, drawn with WebGL 2: black velvet, a big softbox behind the camera, a glossy black table, a
// black enamel tray of bubble mix, the wire frames, and the films. A film reflects about 8% of the light at most,
// so the films are added on top of everything else in the light they reflect, with no depth writes.

import { H_MAX, LUT_C, LUT_H, buildLut } from './_optics';
import type { Vec3 } from './_film';

export const TABLE_Y = -0.142;
export const LIQUID_Y = -0.113;
/** The tray: half-widths at the rim, the rim's height, and the inset of the bottom (the walls flare out). */
export const TRAY = { x: 0.165, z: 0.115, top: -0.104, wall: 0.004, flare: 0.016 };
/** Half-widths of the bubble mix's surface. */
export const POOL = { x: 0.165 - 0.004 - 0.016 * (9 / 38), z: 0.115 - 0.004 - 0.016 * (9 / 38) };

// ---------------------------------------------------------------------------
// Small matrix helpers (column-major, as GL wants them).

export type Mat4 = Float32Array;

export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

export function lookAt(eye: Vec3, target: Vec3, up: Vec3): Mat4 {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz);
  zx /= l;
  zy /= l;
  zz /= l;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz);
  xx /= l;
  xy /= l;
  xz /= l;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx;
  m[1] = yx;
  m[2] = zx;
  m[4] = xy;
  m[5] = yy;
  m[6] = zy;
  m[8] = xz;
  m[9] = yz;
  m[10] = zz;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}

// ---------------------------------------------------------------------------
// Shaders.

const COMMON = /* glsl */ `
uniform mat3 uViewRot;

// The studio's light as seen in any direction (world space). Laid out relative to the camera, as a
// photographer moves the softbox with the camera: a big softbox behind and above the lens, a tall strip
// light off to the left, and black velvet everywhere else.
vec3 env(vec3 d) {
  vec3 v = uViewRot * d;
  vec3 c = vec3(0.0016, 0.0016, 0.0019) + vec3(0.005, 0.0052, 0.006) * max(v.y, 0.0);
  if (v.z > 0.05) {
    vec2 p = v.xy / v.z;
    vec2 q = p - vec2(0.0, 0.3);
    float bx = smoothstep(1.8, 1.4, abs(q.x));
    float by = smoothstep(1.1, 0.84, abs(q.y));
    float core = 0.74 + 0.26 * exp(-dot(q, q) * 0.55);
    // The softbox's diffuser has a faint seam down the middle, as a real one does.
    float seam = 1.0 - 0.16 * smoothstep(0.03, 0.0, abs(q.x));
    c += vec3(1.0, 0.982, 0.955) * 6.4 * bx * by * core * seam;
  }
  // A square scrim overhead, for films that face up.
  if (v.y > 0.2) {
    vec2 o = v.xz / v.y;
    float sq = smoothstep(0.62, 0.48, abs(o.x)) * smoothstep(0.62, 0.48, abs(o.y - 0.1));
    c += vec3(0.95, 0.97, 1.0) * 1.7 * sq;
  }
  // Tall panels either side: a broad one on the left, a narrower, dimmer one back on the right, so films
  // turned away from the softbox still catch some light.
  vec2 hz = normalize(v.xz + vec2(1e-5));
  float s = smoothstep(0.93, 0.965, dot(hz, normalize(vec2(-1.0, 0.25)))) * smoothstep(0.85, 0.55, abs(v.y - 0.1));
  float s2 = smoothstep(0.965, 0.985, dot(hz, normalize(vec2(1.0, -0.3)))) * smoothstep(0.75, 0.5, abs(v.y - 0.05));
  c += vec3(0.93, 0.96, 1.0) * (2.4 * s + 1.5 * s2);
  // The far side of the set: the velvet there catches a little light, a faint band that the bubble mix and
  // the films' grazing edges pick up.
  c += vec3(0.16, 0.16, 0.18) * smoothstep(-0.5, -0.8, v.z) * smoothstep(0.5, 0.12, abs(v.y - 0.32));
  // A white bounce card low in front, for films that tip down toward the lens.
  c += vec3(1.0, 0.99, 0.97) * 1.1 * smoothstep(-0.3, -0.5, v.y) * smoothstep(-0.25, 0.25, v.z) * smoothstep(1.2, 0.7, abs(v.x));
  return c;
}

// The black velvet behind everything, by screen position: very slightly lighter up high, where a little of the
// softbox spills onto it.
vec3 velvet(vec2 uv) {
  vec2 c = (uv - vec2(0.5, 0.78)) * vec2(1.0, 1.5);
  float g = 0.0026 * exp(-dot(c, c) * 2.2) + 0.00055;
  return vec3(g) * vec3(0.97, 0.98, 1.0);
}

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x),
                 mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x),
                 mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

float fbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s / 0.9375;
}

vec3 toScreen(vec3 c) {
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}

// Light added on top of what is already drawn. Blending happens on encoded values, which would lift faint
// light far too much over the near-black velvet; this adds what the light adds to a typical velvet pixel.
const vec3 VELVET = vec3(0.0012);
vec3 toScreenAdded(vec3 c) {
  return max(toScreen(c + VELVET) - toScreen(VELVET), vec3(0.0));
}
`;

const FILM_VS = /* glsl */ `#version 300 es
in vec3 aPos;
in vec3 aNrm;
in vec3 aRest;
in float aEdge;
in float aFilm;
uniform mat4 uProj;
uniform mat4 uView;
uniform vec3 uOffset;
out vec3 vWorld;
out vec3 vN;
out vec3 vRest;
out float vEdge;
flat out int vFilm;
void main() {
  vec3 w = aPos + uOffset;
  vWorld = w;
  vN = aNrm;
  vRest = aRest;
  vEdge = aEdge;
  vFilm = int(aFilm + 0.5);
  gl_Position = uProj * uView * vec4(w, 1.0);
}`;

// A free bubble or a dome on the liquid: a unit sphere moved, sized, and wobbled.
const BUBBLE_VS = /* glsl */ `#version 300 es
in vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
uniform vec3 uCenter;
uniform float uRadius;
uniform vec3 uAxis;
uniform float uWobble;
uniform mat3 uSpin;
out vec3 vWorld;
out vec3 vN;
out vec3 vRest;
out float vEdge;
flat out int vFilm;
void main() {
  float c = dot(aPos, uAxis);
  float p2 = 0.5 * (3.0 * c * c - 1.0);
  vec3 w = uCenter + aPos * uRadius * (1.0 + uWobble * p2);
  vWorld = w;
  vN = aPos;
  vRest = (uSpin * aPos) * uRadius;
  vEdge = max(w.y - ${LIQUID_Y.toFixed(4)}, 0.0);
  vFilm = 0;
  gl_Position = uProj * uView * vec4(w, 1.0);
}`;

const FILM_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
${COMMON}
in vec3 vWorld;
in vec3 vN;
in vec3 vRest;
in float vEdge;
flat in int vFilm;
uniform sampler2D uLut;
uniform float uTop[16];
uniform float uAge;
uniform float uC;
uniform float uBlackT;
uniform float uBlackRate;
uniform float uTurb;
uniform float uSeed;
uniform float uClipY;
uniform float uEdgeScale;
uniform vec4 uPop;
uniform vec3 uEye;
uniform float uFade;
uniform float uPick;
uniform float uId;
out vec4 outColor;

// The film's thickness in nanometres. Water drains down through the film under gravity, so it is thinnest
// at the top and thins everywhere with time, roughly as the square root of depth over time; the flow carries
// swirls with it, thin patches rise from the edges (marginal regeneration), and once the top is thin
// enough it turns to black film, whose edge creeps down.
float thickness() {
  float d = max(uTop[vFilm] - vWorld.y, 0.0);
  float a = uAge;
  float h = uC * sqrt((d + 0.003) / (a + 1.6));
  // Swirls: strong just after the dip, when lifting the frame stirred the film, then settling into
  // horizontal bands as the drainage takes over. Stretched sideways, as the flow lays them down.
  vec3 q = vRest * vec3(24.0, 40.0, 24.0) + vec3(uSeed);
  vec3 warp = vec3(
    fbm(q + vec3(0.0, -a * 0.09, 0.0)),
    fbm(q + vec3(5.2, 1.3 - a * 0.07, 2.1)),
    fbm(q + vec3(1.7, 9.2, 4.4 + a * 0.05)));
  float sw = fbm(q * 1.2 + (warp - 0.5) * (2.2 + 3.5 * uTurb) + vec3(0.0, -a * 0.12 - uTurb * 0.4, 0.0));
  float stir = 0.07 + 0.2 * exp(-a / 7.0) + 0.45 * uTurb;
  h += (25.0 + stir * h) * (sw - 0.5) * 2.0;
  float edge = exp(-vEdge * uEdgeScale / 0.0035);
  float pl = smoothstep(0.48, 0.74, fbm(vec3(vRest.x * 75.0, vRest.y * 75.0 - a * 1.2, vRest.z * 75.0) + vec3(uSeed)));
  h *= 1.0 - 0.5 * edge * pl;
  float bd = max(0.0, a - uBlackT) * uBlackRate;
  // The black film's edge is ragged: thin patches run ahead of it and pockets hang back.
  float rag = fbm(vec3(vRest.x * 90.0, vRest.y * 60.0 - a * 0.4, vRest.z * 90.0) + vec3(uSeed * 1.7));
  float front = bd + 0.004 * (sw - 0.5) + 0.006 * (rag - 0.5);
  float black = bd > 0.0 ? smoothstep(front + 0.0007, front - 0.0007, d) : 0.0;
  // Black film is a few nanometres thick: it reflects almost nothing, and the step down to it is sudden.
  h = mix(h, 5.0, black);
  h = mix(5.0, h, smoothstep(40.0, 80.0, h));
  return clamp(h, 0.0, ${(H_MAX - 1).toFixed(1)});
}

void main() {
  if (vWorld.y < uClipY) discard;
  float rim = 0.0;
  if (uPop.w >= 0.0) {
    float dd = distance(vWorld, uPop.xyz) - uPop.w;
    if (dd < 0.0) discard;
    rim = smoothstep(0.003, 0.0, dd);
  }
  float h = thickness();
  if (uPick > 0.5) {
    outColor = vec4(floor(h / 256.0) / 255.0, mod(floor(h), 256.0) / 255.0, uId / 255.0, 1.0);
    return;
  }
  vec3 V = normalize(uEye - vWorld);
  vec3 N = normalize(vN);
  if (dot(N, V) < 0.0) N = -N;
  float ci = clamp(dot(N, V), 0.02, 1.0);
  float j = (ci - 0.02) / 0.98 * ${(LUT_C - 1).toFixed(1)};
  vec2 uv = vec2((h / ${H_MAX.toFixed(1)} * ${(LUT_H - 1).toFixed(1)} + 0.5) / ${LUT_H.toFixed(1)}, (j + 0.5) / ${LUT_C.toFixed(1)});
  vec3 R = texture(uLut, uv).rgb;
  vec3 col = R * env(reflect(-V, N)) + rim * vec3(0.55, 0.56, 0.58);
  outColor = vec4(toScreenAdded(col * uFade), 1.0);
}`;

const SOLID_VS = /* glsl */ `#version 300 es
in vec3 aPos;
in vec3 aNrm;
uniform mat4 uProj;
uniform mat4 uView;
uniform vec3 uOffset;
out vec3 vWorld;
out vec3 vN;
void main() {
  vec3 w = aPos + uOffset;
  vWorld = w;
  vN = aNrm;
  gl_Position = uProj * uView * vec4(w, 1.0);
}`;

const SOLID_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec3 vWorld;
in vec3 vN;
uniform int uMat;
uniform vec3 uEye;
uniform float uTime;
uniform vec2 uRes;
uniform vec4 uRipples[4];
out vec4 outColor;

float fresnel(float f0, float c) {
  return f0 + (1.0 - f0) * pow(1.0 - c, 5.0);
}

void main() {
  vec3 V = normalize(uEye - vWorld);
  vec3 N = normalize(vN);
  vec3 col;
  if (uMat == 0) {
    // Black lacquered table: the softbox's sheen in it near the tray, fading into the velvet with distance.
    float c = max(dot(N, V), 0.0);
    vec3 r = env(reflect(-V, N));
    float dist = length(vWorld.xz);
    col = vec3(0.0005) + r * fresnel(0.035, c) * 0.4 * exp(-dist * 5.0);
    col = mix(col, velvet(gl_FragCoord.xy / uRes), smoothstep(0.25, 0.9, dist));
  } else if (uMat == 1) {
    // The tray's rolled rim: black enamel catching a line of the softbox.
    float c = abs(dot(N, V));
    col = vec3(0.0012) + env(reflect(-V, N)) * fresnel(0.04, c) * 0.7;
  } else if (uMat == 6) {
    // The tray's walls: satin black enamel, so the lights smear to a faint sheen.
    float c = abs(dot(N, V));
    col = vec3(0.0008) + env(reflect(-V, N)) * fresnel(0.02, c) * 0.12;
  } else if (uMat == 2) {
    // The bubble mix, rippled where a frame went in.
    vec2 g = vec2(0.0);
    for (int i = 0; i < 4; i++) {
      vec4 rp = uRipples[i];
      float t = uTime - rp.z;
      if (rp.w <= 0.0 || t < 0.0 || t > 4.0) continue;
      vec2 dv = vWorld.xz - rp.xy;
      float r = length(dv) + 1e-4;
      float front = t * 0.22;
      float k = 260.0;
      float env1 = exp(-abs(r - front) * 60.0) * exp(-t * 0.9) * rp.w;
      g += dv / r * cos((r - front) * k) * env1 * 0.25;
    }
    N = normalize(vec3(-g.x, 1.0, -g.y));
    float c = max(dot(N, V), 0.0);
    col = vec3(0.0016, 0.002, 0.0022) + env(reflect(-V, N)) * fresnel(0.022, c) * 0.75;
  } else if (uMat == 3) {
    // Wet galvanised wire.
    float c = max(dot(N, V), 0.0);
    vec3 r = reflect(-V, N);
    col = env(r) * vec3(0.52, 0.53, 0.55) * 0.5 + env(r) * fresnel(0.03, c) * 0.5 + vec3(0.003);
  } else if (uMat == 4) {
    // A Plateau border: the thin channel of liquid where films meet.
    float c = abs(dot(N, V));
    col = env(reflect(-V, N)) * fresnel(0.03, c) * 0.85 + vec3(0.006, 0.0065, 0.007);
  } else {
    // The hanging rods: blackened steel.
    float c = max(dot(N, V), 0.0);
    col = vec3(0.0015) + env(reflect(-V, N)) * (0.018 + 0.3 * pow(1.0 - c, 5.0));
  }
  outColor = vec4(toScreen(col), 1.0);
}`;

const BG_VS = /* glsl */ `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = P[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.999, 1.0);
}`;

const BG_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec2 vUv;
uniform vec2 uRes;
out vec4 outColor;
float h(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
void main() {
  float grain = (h(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(toScreen(velvet(gl_FragCoord.xy / uRes)) + grain, 1.0);
}`;

const DROP_VS = /* glsl */ `#version 300 es
in vec3 aPos;
in float aLife;
uniform mat4 uProj;
uniform mat4 uView;
uniform float uScale;
out float vLife;
void main() {
  vec4 v = uView * vec4(aPos, 1.0);
  gl_Position = uProj * v;
  gl_PointSize = max(1.0, uScale * 0.0007 / max(-v.z, 0.01));
  vLife = aLife;
}`;

const DROP_FS = /* glsl */ `#version 300 es
precision highp float;
in float vLife;
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.1, length(p)) * clamp(vLife, 0.0, 1.0);
  outColor = vec4(vec3(0.75, 0.77, 0.8) * a, 1.0);
}`;

// ---------------------------------------------------------------------------

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const s = gl.createShader(type);
    if (!s) throw new Error('shader');
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(s));
      throw new Error('shader compile');
    }
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.bindAttribLocation(p, 1, 'aNrm');
  gl.bindAttribLocation(p, 2, 'aRest');
  gl.bindAttribLocation(p, 3, 'aEdge');
  gl.bindAttribLocation(p, 4, 'aFilm');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(p));
    throw new Error('program link');
  }
  return p;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;

function uniforms(gl: WebGL2RenderingContext, p: WebGLProgram): Uniforms {
  const out: Uniforms = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    if (!info) continue;
    const name = info.name.replace(/\[0\]$/, '');
    out[name] = gl.getUniformLocation(p, info.name);
  }
  return out;
}

/** Interleaved position + normal triangles, uploaded to one buffer. */
export interface SolidMesh {
  vao: WebGLVertexArrayObject;
  buf: WebGLBuffer;
  count: number;
}

export interface FilmBuffers {
  vao: WebGLVertexArrayObject;
  pos: WebGLBuffer;
  nrm: WebGLBuffer;
  idx: WebGLBuffer;
  count: number;
}

export interface FilmUniforms {
  offset: Vec3;
  top: Float32Array;
  age: number;
  c: number;
  blackT: number;
  blackRate: number;
  turb: number;
  seed: number;
  clipY: number;
  pop: [number, number, number, number];
  fade: number;
  id: number;
}

export interface BubbleDraw {
  center: Vec3;
  radius: number;
  axis: Vec3;
  wobble: number;
  spin: Float32Array;
  film: FilmUniforms;
}

export interface Camera {
  eye: Vec3;
  target: Vec3;
  fov: number;
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement;
  private film: WebGLProgram;
  private bubble: WebGLProgram;
  private solid: WebGLProgram;
  private bg: WebGLProgram;
  private drop: WebGLProgram;
  private uFilm: Uniforms;
  private uBubble: Uniforms;
  private uSolid: Uniforms;
  private uBg: Uniforms;
  private uDrop: Uniforms;
  private lut: WebGLTexture;
  private emptyVao: WebGLVertexArrayObject;
  private sphere: { vao: WebGLVertexArrayObject; count: number };
  private dropVao: WebGLVertexArrayObject;
  private dropBuf: WebGLBuffer;
  private pickFbo: WebGLFramebuffer | null = null;
  private pickTex: WebGLTexture | null = null;
  private pickDepth: WebGLRenderbuffer | null = null;
  private pickW = 0;
  private pickH = 0;
  proj: Mat4 = new Float32Array(16);
  view: Mat4 = new Float32Array(16);
  viewRot = new Float32Array(9);
  eye: Vec3 = [0, 0, 1];
  width = 1;
  height = 1;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.canvas = canvas;
    this.film = compile(gl, FILM_VS, FILM_FS);
    this.bubble = compile(gl, BUBBLE_VS, FILM_FS);
    this.solid = compile(gl, SOLID_VS, SOLID_FS);
    this.bg = compile(gl, BG_VS, BG_FS);
    this.drop = compile(gl, DROP_VS, DROP_FS);
    this.uFilm = uniforms(gl, this.film);
    this.uBubble = uniforms(gl, this.bubble);
    this.uSolid = uniforms(gl, this.solid);
    this.uBg = uniforms(gl, this.bg);
    this.uDrop = uniforms(gl, this.drop);
    this.emptyVao = gl.createVertexArray();

    this.lut = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, LUT_H, LUT_C, 0, gl.RGBA, gl.FLOAT, buildLut());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.sphere = this.makeSphere(4);
    this.dropVao = gl.createVertexArray();
    this.dropBuf = gl.createBuffer();
    gl.bindVertexArray(this.dropVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dropBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    gl.bindVertexArray(null);
  }

  private makeSphere(level: number): { vao: WebGLVertexArrayObject; count: number } {
    const t = (1 + Math.sqrt(5)) / 2;
    let verts: Vec3[] = [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ].map((v) => {
      const l = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / l, v[1] / l, v[2] / l] as Vec3;
    });
    let faces = [
      [0, 11, 5],
      [0, 5, 1],
      [0, 1, 7],
      [0, 7, 10],
      [0, 10, 11],
      [1, 5, 9],
      [5, 11, 4],
      [11, 10, 2],
      [10, 7, 6],
      [7, 1, 8],
      [3, 9, 4],
      [3, 4, 2],
      [3, 2, 6],
      [3, 6, 8],
      [3, 8, 9],
      [4, 9, 5],
      [2, 4, 11],
      [6, 2, 10],
      [8, 6, 7],
      [9, 8, 1],
    ];
    for (let l = 0; l < level; l++) {
      const mid = new Map<string, number>();
      const m = (a: number, b: number) => {
        const k = a < b ? `${a}_${b}` : `${b}_${a}`;
        let i = mid.get(k);
        if (i === undefined) {
          const p = verts[a];
          const q = verts[b];
          const v: Vec3 = [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
          const len = Math.hypot(v[0], v[1], v[2]);
          i = verts.length;
          verts = [...verts, [v[0] / len, v[1] / len, v[2] / len]];
          mid.set(k, i);
        }
        return i;
      };
      const next: number[][] = [];
      for (const [a, b, c] of faces) {
        const ab = m(a, b);
        const bc = m(b, c);
        const ca = m(c, a);
        next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      }
      faces = next;
    }
    const gl = this.gl;
    const data = new Float32Array(faces.length * 9);
    faces.forEach((f, i) => f.forEach((vi, k) => data.set(verts[vi], i * 9 + k * 3)));
    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
    return { vao, count: faces.length * 3 };
  }

  /** Upload interleaved position/normal triangles. Reuse `into` to replace an existing mesh's data. */
  solidMesh(data: Float32Array, into?: SolidMesh): SolidMesh {
    const gl = this.gl;
    if (into) {
      gl.bindBuffer(gl.ARRAY_BUFFER, into.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      into.count = data.length / 6;
      return into;
    }
    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
    return { vao, buf, count: data.length / 6 };
  }

  /** Film buffers: static rest positions, edge distances, and film ids; positions and normals stream. */
  filmBuffers(rest: Float32Array, edge: Float32Array, film: Float32Array, idx: Uint32Array): FilmBuffers {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const make = (loc: number, data: Float32Array, size: number, usage: number) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return b;
    };
    const pos = make(0, rest, 3, gl.DYNAMIC_DRAW);
    const nrm = make(1, new Float32Array(rest.length), 3, gl.DYNAMIC_DRAW);
    make(2, rest, 3, gl.STATIC_DRAW);
    make(3, edge, 1, gl.STATIC_DRAW);
    make(4, film, 1, gl.STATIC_DRAW);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, pos, nrm, idx: ib, count: idx.length };
  }

  updateFilm(b: FilmBuffers, pos: Float32Array, nrm: Float32Array): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.nrm);
    gl.bufferData(gl.ARRAY_BUFFER, nrm, gl.DYNAMIC_DRAW);
  }

  resize(): boolean {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (w === this.canvas.width && h === this.canvas.height) return false;
    this.canvas.width = w;
    this.canvas.height = h;
    return true;
  }

  setCamera(cam: Camera): void {
    this.width = this.canvas.width;
    this.height = this.canvas.height;
    this.proj = perspective(cam.fov, this.width / this.height, 0.02, 6);
    this.view = lookAt(cam.eye, cam.target, [0, 1, 0]);
    const v = this.view;
    // World-to-view rotation, column-major mat3.
    this.viewRot.set([v[0], v[1], v[2], v[4], v[5], v[6], v[8], v[9], v[10]]);
    this.eye = cam.eye;
  }

  begin(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0.02, 0.02, 0.024, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.bg);
    gl.uniform2f(this.uBg.uRes, this.width, this.height);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
  }

  drawSolid(m: SolidMesh, mat: number, offset: Vec3, time: number, ripples: Float32Array): void {
    const gl = this.gl;
    gl.useProgram(this.solid);
    const u = this.uSolid;
    gl.uniformMatrix4fv(u.uProj, false, this.proj);
    gl.uniformMatrix4fv(u.uView, false, this.view);
    gl.uniformMatrix3fv(u.uViewRot, false, this.viewRot);
    gl.uniform3fv(u.uOffset, offset);
    gl.uniform3fv(u.uEye, this.eye);
    gl.uniform1i(u.uMat, mat);
    gl.uniform1f(u.uTime, time);
    gl.uniform2f(u.uRes, this.width, this.height);
    gl.uniform4fv(u.uRipples, ripples);
    gl.bindVertexArray(m.vao);
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
  }

  private setFilmUniforms(u: Uniforms, f: FilmUniforms, pick: boolean): void {
    const gl = this.gl;
    gl.uniformMatrix4fv(u.uProj, false, this.proj);
    gl.uniformMatrix4fv(u.uView, false, this.view);
    gl.uniformMatrix3fv(u.uViewRot, false, this.viewRot);
    gl.uniform3fv(u.uEye, this.eye);
    gl.uniform1fv(u.uTop, f.top);
    gl.uniform1f(u.uAge, f.age);
    gl.uniform1f(u.uC, f.c);
    gl.uniform1f(u.uBlackT, f.blackT);
    gl.uniform1f(u.uBlackRate, f.blackRate);
    gl.uniform1f(u.uTurb, f.turb);
    gl.uniform1f(u.uSeed, f.seed);
    gl.uniform1f(u.uClipY, f.clipY);
    gl.uniform4fv(u.uPop, f.pop);
    gl.uniform1f(u.uFade, f.fade);
    gl.uniform1f(u.uPick, pick ? 1 : 0);
    gl.uniform1f(u.uId, f.id);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.uniform1i(u.uLut, 0);
  }

  /** Start the additive film pass (or the pick pass, which writes depth so the nearest film wins). */
  beginFilms(pick: boolean): void {
    const gl = this.gl;
    if (pick) {
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
    }
  }

  drawFilm(b: FilmBuffers, f: FilmUniforms, pick = false, start = 0, count = b.count): void {
    const gl = this.gl;
    gl.useProgram(this.film);
    this.setFilmUniforms(this.uFilm, f, pick);
    gl.uniform3fv(this.uFilm.uOffset, f.offset);
    gl.uniform1f(this.uFilm.uEdgeScale, 1);
    gl.bindVertexArray(b.vao);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, start * 4);
  }

  drawBubble(d: BubbleDraw, pick = false): void {
    const gl = this.gl;
    gl.useProgram(this.bubble);
    const u = this.uBubble;
    this.setFilmUniforms(u, d.film, pick);
    gl.uniform3fv(u.uCenter, d.center);
    gl.uniform1f(u.uRadius, d.radius);
    gl.uniform3fv(u.uAxis, d.axis);
    gl.uniform1f(u.uWobble, d.wobble);
    gl.uniformMatrix3fv(u.uSpin, false, d.spin);
    gl.uniform1f(u.uEdgeScale, 1);
    gl.bindVertexArray(this.sphere.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.sphere.count);
  }

  drawDrops(data: Float32Array, count: number): void {
    if (count === 0) return;
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    gl.useProgram(this.drop);
    gl.uniformMatrix4fv(this.uDrop.uProj, false, this.proj);
    gl.uniformMatrix4fv(this.uDrop.uView, false, this.view);
    gl.uniform1f(this.uDrop.uScale, this.height);
    gl.bindVertexArray(this.dropVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dropBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 4), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.POINTS, 0, count);
  }

  end(): void {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  /** Bind the pick target for one pixel at (x, y) in canvas pixels; returns false if out of range. */
  beginPick(x: number, y: number): boolean {
    const gl = this.gl;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
    if (!this.pickFbo || this.pickW !== this.width || this.pickH !== this.height) {
      if (this.pickFbo) gl.deleteFramebuffer(this.pickFbo);
      if (this.pickTex) gl.deleteTexture(this.pickTex);
      if (this.pickDepth) gl.deleteRenderbuffer(this.pickDepth);
      this.pickFbo = gl.createFramebuffer();
      this.pickTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.pickTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.width, this.height);
      this.pickDepth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.pickDepth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, this.width, this.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.pickTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.pickDepth);
      this.pickW = this.width;
      this.pickH = this.height;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, this.height - 1 - y, 1, 1);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    return true;
  }

  /** Read the picked pixel: thickness in nm and the object id, or null for nothing. */
  endPick(x: number, y: number): { h: number; id: number } | null {
    const gl = this.gl;
    const px = new Uint8Array(4);
    gl.readPixels(x, this.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (px[3] === 0) return null;
    return { h: px[0] * 256 + px[1], id: px[2] };
  }
}

// ---------------------------------------------------------------------------
// Geometry for the solid things.

/** A tube along a polyline, as interleaved position/normal triangles. */
export function tube(pts: Vec3[], closed: boolean, r: number, sides: number, out: number[]): void {
  const n = pts.length;
  if (n < 2) return;
  const tangents: Vec3[] = pts.map((_, i) => {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const t: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(t[0], t[1], t[2]) || 1;
    return [t[0] / l, t[1] / l, t[2] / l];
  });
  // Parallel transport a normal along the line.
  const t0 = tangents[0];
  let nx: Vec3 = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const dot0 = nx[0] * t0[0] + nx[1] * t0[1] + nx[2] * t0[2];
  nx = norm([nx[0] - t0[0] * dot0, nx[1] - t0[1] * dot0, nx[2] - t0[2] * dot0]);
  const rings: Vec3[][] = [];
  const normals: Vec3[][] = [];
  const count = closed ? n + 1 : n;
  for (let i = 0; i < count; i++) {
    const k = i % n;
    const t = tangents[k];
    const d = nx[0] * t[0] + nx[1] * t[1] + nx[2] * t[2];
    nx = norm([nx[0] - t[0] * d, nx[1] - t[1] * d, nx[2] - t[2] * d]);
    const bx: Vec3 = [t[1] * nx[2] - t[2] * nx[1], t[2] * nx[0] - t[0] * nx[2], t[0] * nx[1] - t[1] * nx[0]];
    const ring: Vec3[] = [];
    const nring: Vec3[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (2 * Math.PI * s) / sides;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const dir: Vec3 = [nx[0] * c + bx[0] * sn, nx[1] * c + bx[1] * sn, nx[2] * c + bx[2] * sn];
      ring.push([pts[k][0] + dir[0] * r, pts[k][1] + dir[1] * r, pts[k][2] + dir[2] * r]);
      nring.push(dir);
    }
    rings.push(ring);
    normals.push(nring);
  }
  for (let i = 0; i + 1 < rings.length; i++)
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      const quad: [number, number][] = [
        [i, s],
        [i + 1, s],
        [i + 1, s2],
        [i, s],
        [i + 1, s2],
        [i, s2],
      ];
      for (const [ri, si] of quad) out.push(...rings[ri][si], ...normals[ri][si]);
    }
}

function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function quad(out: number[], a: Vec3, b: Vec3, c: Vec3, d: Vec3, n: Vec3): void {
  out.push(...a, ...n, ...b, ...n, ...c, ...n, ...a, ...n, ...c, ...n, ...d, ...n);
}

/** The table, as one big quad. */
export function tableGeometry(): Float32Array {
  const out: number[] = [];
  const S = 3;
  quad(out, [-S, TABLE_Y, -S], [-S, TABLE_Y, S], [S, TABLE_Y, S], [S, TABLE_Y, -S], [0, 1, 0]);
  return new Float32Array(out);
}

/** A quad with its own face normal, from its winding. */
function face(out: number[], a: Vec3, b: Vec3, c: Vec3, d: Vec3): void {
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec3 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const n = norm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
  quad(out, a, b, c, d, n);
}

/** The developing tray: black enamel walls that flare out from the base (`rim` false), or its rolled rim. */
export function trayGeometry(rim: boolean): Float32Array {
  const out: number[] = [];
  const { x, z, top, wall, flare } = TRAY;
  const y0 = TABLE_Y;
  const ring = (hx: number, hz: number, y: number): Vec3[] => [
    [-hx, y, -hz],
    [hx, y, -hz],
    [hx, y, hz],
    [-hx, y, hz],
  ];
  const ob = ring(x - flare, z - flare, y0);
  const ot = ring(x, z, top);
  const ib = ring(x - flare - wall, z - flare - wall, y0 + wall);
  const it = ring(x - wall, z - wall, top);
  if (!rim) {
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      // Outside faces outward, inside faces inward.
      face(out, ob[k2], ob[k], ot[k], ot[k2]);
      face(out, ib[k], ib[k2], it[k2], it[k]);
    }
    return new Float32Array(out);
  }
  // The rolled rim: a tube round a rounded rectangle.
  const pts: Vec3[] = [];
  const rr = 0.012;
  const cx = x - wall / 2 - rr;
  const cz = z - wall / 2 - rr;
  const corners: [number, number, number][] = [
    [cx, cz, 0],
    [-cx, cz, Math.PI / 2],
    [-cx, -cz, Math.PI],
    [cx, -cz, (3 * Math.PI) / 2],
  ];
  for (const [px, pz, a0] of corners)
    for (let i = 0; i <= 8; i++) {
      const a = a0 + (i / 8) * (Math.PI / 2);
      pts.push([px + rr * Math.cos(a), top, pz + rr * Math.sin(a)]);
    }
  tube(pts, true, 0.0028, 12, out);
  return new Float32Array(out);
}

/** The surface of the bubble mix inside the tray. */
export function liquidGeometry(): Float32Array {
  const out: number[] = [];
  const a = POOL.x;
  const b = POOL.z;
  quad(out, [-a, LIQUID_Y, -b], [-a, LIQUID_Y, b], [a, LIQUID_Y, b], [a, LIQUID_Y, -b], [0, 1, 0]);
  return new Float32Array(out);
}
