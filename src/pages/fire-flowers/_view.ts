// /fire-flowers/: the river at night, drawn in linear light. Everything that
// burns is added into a half-float buffer as short streaks (what the eye
// keeps of a moving point), drawn a second time upside down for the river to
// reflect through its ripples. Smoke is lit by whatever is burning near it,
// the haze glows round each burst, and a bloom and filmic curve bring it to
// the screen.

import { BARGES, EYE, PUFF_STRIDE, STRIDE, type Light } from './_sim';

type V3 = [number, number, number];

const MAX_LIGHTS = 8;

const FULL_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const CAMERA = `
uniform vec3 uEye;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uFwd;
uniform float uTanY;
uniform float uAspect;
uniform float uShift;
vec3 rayDir(vec2 ndc) {
  return normalize(uFwd + uRight * (ndc.x - uShift) * uTanY * uAspect + uUp * ndc.y * uTanY);
}
vec2 toNdc(vec3 d) {
  float z = max(dot(d, uFwd), 1e-4);
  return vec2(dot(d, uRight) / (z * uTanY * uAspect) + uShift, dot(d, uUp) / (z * uTanY));
}
`;

const LIGHTS = `
uniform vec3 uLightPos[${MAX_LIGHTS}];
uniform vec3 uLightCol[${MAX_LIGHTS}];
uniform int uLights;
`;

const BG_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 frag;
uniform sampler2D uSil;
uniform sampler2D uRefl;
uniform float uTime;
uniform float uHaze;
${CAMERA}
${LIGHTS}

float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

vec3 haze(vec3 d) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLights) break;
    vec3 L = uLightPos[i] - uEye;
    float dist = length(L);
    float ct = clamp(dot(d, L / dist), -1.0, 1.0);
    float th = acos(ct);
    c += uLightCol[i] * (exp(-th / 0.035) * 0.6 + exp(-th / 0.18) * 0.2 + exp(-th / 0.7) * 0.04) / (dist * dist);
  }
  return c * uHaze;
}

vec3 sky(vec3 d) {
  float e = d.y;
  vec3 zen = vec3(0.0025, 0.0035, 0.0105);
  vec3 hor = vec3(0.020, 0.019, 0.030);
  vec3 c = mix(hor, zen, smoothstep(-0.02, 0.5, e));
  // Town glow, warm and low.
  c += vec3(0.040, 0.022, 0.010) * exp(-max(e, 0.0) * 22.0);
  // Stars, fewer near the horizon's haze.
  vec3 n = d * 380.0;
  vec3 cell = floor(n);
  float h = hash(cell);
  if (h > 0.9965) {
    vec3 f = fract(n) - 0.5;
    float s = exp(-dot(f, f) * 26.0);
    float tw = 0.75 + 0.25 * sin(uTime * (2.0 + h * 9.0) + h * 70.0);
    c += vec3(0.85, 0.9, 1.0) * s * (h - 0.9965) * 90.0 * tw * smoothstep(0.04, 0.35, e);
  }
  return c + haze(d);
}

// Wavelets with their crests mostly across the view, so reflections break into bands.
float wave(vec2 p, float t) {
  return sin(p.y * 0.9 - p.x * 0.21 + t * 1.3) * 0.3 + sin(p.y * 1.9 + p.x * 0.35 + t * 2.1) * 0.3 +
    sin(p.y * 3.1 - p.x * 0.62 + t * 2.9) * 0.2 + sin(p.y * 5.3 + p.x * 1.1 - t * 3.7) * 0.12 +
    sin(p.x * 2.7 + p.y * 0.4 + t * 2.4) * 0.08;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 d = rayDir(ndc);
  vec4 sil = texture(uSil, vUv);
  vec3 c;
  if (d.y >= 0.0) {
    c = sky(d);
  } else {
    // The river.
    float t = -uEye.y / d.y;
    vec3 p = uEye + d * t;
    float e = 0.12;
    float h0 = wave(p.xz, uTime);
    float hx = wave(p.xz + vec2(e, 0.0), uTime);
    float hz = wave(p.xz + vec2(0.0, e), uTime);
    // Far off, the wavelets are finer than a pixel: let them go flat rather than shimmer.
    float amp = 0.05 / (1.0 + t / 90.0);
    vec3 nrm = normalize(vec3(-(hx - h0) / e * amp, 1.0, -(hz - h0) / e * amp));
    vec3 r0 = vec3(d.x, -d.y, d.z);
    vec3 r = reflect(d, nrm);
    r.y = max(r.y, 0.002);
    float ci = clamp(-d.y, 0.0, 1.0);
    float fres = 0.02 + 0.98 * pow(1.0 - ci, 5.0);
    vec2 rn = toNdc(r);
    vec2 ruv = rn * 0.5 + 0.5;
    vec4 rs = texture(uSil, ruv);
    vec3 refl = sky(r);
    vec3 bank = vec3(0.004, 0.004, 0.006) + haze(r) * 0.25;
    refl = mix(refl, bank, rs.r);
    refl += vec3(1.0, 0.62, 0.28) * rs.g * 0.55;
    // The fireworks, reflected: sample the upside-down pass through the ripples.
    vec2 off = rn - toNdc(r0);
    vec2 uv = vUv + off * 0.5;
    float smear = clamp(4.0 / t, 0.001, 0.012);
    vec3 fw = vec3(0.0);
    fw += texture(uRefl, uv).rgb * 0.3;
    fw += texture(uRefl, uv + vec2(0.0, smear)).rgb * 0.2;
    fw += texture(uRefl, uv - vec2(0.0, smear)).rgb * 0.2;
    fw += texture(uRefl, uv + vec2(0.0, smear * 2.2)).rgb * 0.15;
    fw += texture(uRefl, uv - vec2(0.0, smear * 2.2)).rgb * 0.15;
    fw *= 0.75;
    c = (refl + fw) * fres * vec3(0.9, 0.95, 1.0) + vec3(0.0015, 0.002, 0.003);
  }
  // The far shore, the town, and the bridge, in front of the sky.
  vec3 bank = vec3(0.0035, 0.0035, 0.005) + haze(d) * 0.35;
  c = mix(c, bank, sil.r);
  c += vec3(1.0, 0.62, 0.28) * sil.g * 0.9;
  frag = vec4(c, 1.0);
}`;

const PART_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aVel;
layout(location = 2) in vec3 aCol;
layout(location = 3) in float aSize;
uniform vec2 uRes;
uniform float uShutter;
uniform float uPx;
uniform float uMirror;
${CAMERA}
out vec3 vCol;
out vec2 vA;
out vec2 vB;
out float vW;
vec3 proj(vec3 p) {
  vec3 q = p - uEye;
  float z = dot(q, uFwd);
  vec2 n = vec2(dot(q, uRight) / (z * uTanY * uAspect) + uShift, dot(q, uUp) / (z * uTanY));
  return vec3((n * 0.5 + 0.5) * uRes, z);
}
void main() {
  int id = gl_VertexID;
  vec2 corner = vec2(float(id & 1) * 2.0 - 1.0, float((id >> 1) & 1) * 2.0 - 1.0);
  vec3 p0 = aPos;
  vec3 p1 = aPos - aVel * uShutter;
  if (uMirror > 0.5) {
    p0.y = -p0.y;
    p1.y = -p1.y;
  }
  vec3 a = proj(p0);
  vec3 b = proj(p1);
  if (a.z < 1.0 || b.z < 1.0) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }
  float w = aSize * uPx;
  vec2 dir = a.xy - b.xy;
  float len = length(dir);
  vec2 ax = len > 1e-3 ? dir / len : vec2(1.0, 0.0);
  vec2 nx = vec2(-ax.y, ax.x);
  float ext = w * 2.6;
  vec2 pos = mix(b.xy, a.xy, corner.x * 0.5 + 0.5) + ax * corner.x * ext + nx * corner.y * ext;
  vA = a.xy;
  vB = b.xy;
  vW = w;
  // The same light spread along the streak.
  vCol = aCol / (1.0 + len / (w * 2.2));
  gl_Position = vec4(pos / uRes * 2.0 - 1.0, 0.0, 1.0);
}`;

const PART_FS = `#version 300 es
precision highp float;
in vec3 vCol;
in vec2 vA;
in vec2 vB;
in float vW;
uniform vec2 uRes;
out vec4 frag;
void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 ab = vA - vB;
  float l2 = dot(ab, ab);
  float h = l2 > 1e-6 ? clamp(dot(p - vB, ab) / l2, 0.0, 1.0) : 0.0;
  float d = length(p - (vB + ab * h)) / vW;
  float a = exp(-d * d * 1.6);
  // A fainter tail toward where it was.
  a *= 0.45 + 0.55 * h;
  frag = vec4(vCol * a, 1.0);
}`;

const SMOKE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aRad;
layout(location = 2) in float aOp;
layout(location = 3) in float aSeed;
uniform vec2 uRes;
uniform vec3 uAmbient;
uniform float uSmokeGain;
${CAMERA}
${LIGHTS}
out vec2 vUv;
out vec3 vLit;
out float vOp;
out float vSeed;
void main() {
  int id = gl_VertexID;
  vec2 corner = vec2(float(id & 1) * 2.0 - 1.0, float((id >> 1) & 1) * 2.0 - 1.0);
  vec3 q = aPos - uEye;
  float z = dot(q, uFwd);
  if (z < 5.0) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }
  vec2 n = vec2(dot(q, uRight) / (z * uTanY * uAspect) + uShift, dot(q, uUp) / (z * uTanY));
  vec2 r = vec2(aRad / (z * uTanY * uAspect), aRad / (z * uTanY));
  vec3 lit = uAmbient * (0.6 + 0.4 * clamp(1.0 - aPos.y / 400.0, 0.0, 1.0));
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLights) break;
    vec3 L = uLightPos[i] - aPos;
    float d2 = dot(L, L) + aRad * aRad * 6.0 + 400.0;
    lit += uLightCol[i] * uSmokeGain / d2;
  }
  vUv = corner;
  vLit = lit;
  vOp = aOp;
  vSeed = aSeed;
  gl_Position = vec4(n + corner * r, 0.0, 1.0);
}`;

const SMOKE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vLit;
in float vOp;
in float vSeed;
out vec4 frag;
float h2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  vec2 q = vUv * 1.7 + vSeed * 37.0;
  float n = vnoise(q) * 0.55 + vnoise(q * 2.3) * 0.3 + vnoise(q * 5.1) * 0.15;
  float a = exp(-r2 * 3.2) * smoothstep(0.25, 0.85, n + 0.25) * vOp;
  frag = vec4(vLit * a, a);
}`;

const FG_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 frag;
uniform sampler2D uSil;
uniform vec3 uGlow;
void main() {
  float m = texture(uSil, vUv).b;
  frag = vec4((vec3(0.002, 0.002, 0.003) + uGlow * 0.02) * m, m);
}`;

// Bloom after Jimenez's dual-filter downsample and tent upsample.
const DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 frag;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uPrefilter;
vec3 tap(vec2 o) { return texture(uSrc, vUv + o * uTexel).rgb; }
float karis(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
void main() {
  vec3 a = tap(vec2(-2, 2)), b = tap(vec2(0, 2)), c = tap(vec2(2, 2));
  vec3 d = tap(vec2(-2, 0)), e = tap(vec2(0, 0)), f = tap(vec2(2, 0));
  vec3 g = tap(vec2(-2, -2)), h = tap(vec2(0, -2)), i = tap(vec2(2, -2));
  vec3 j = tap(vec2(-1, 1)), k = tap(vec2(1, 1)), l = tap(vec2(-1, -1)), m = tap(vec2(1, -1));
  vec3 o;
  if (uPrefilter > 0.5) {
    vec3 g0 = (a + b + d + e) * 0.25, g1 = (b + c + e + f) * 0.25, g2 = (d + e + g + h) * 0.25, g3 = (e + f + h + i) * 0.25;
    vec3 g4 = (j + k + l + m) * 0.25;
    float w0 = karis(g0), w1 = karis(g1), w2 = karis(g2), w3 = karis(g3), w4 = karis(g4);
    o = (g0 * w0 * 0.125 + g1 * w1 * 0.125 + g2 * w2 * 0.125 + g3 * w3 * 0.125 + g4 * w4 * 0.5) /
      (w0 * 0.125 + w1 * 0.125 + w2 * 0.125 + w3 * 0.125 + w4 * 0.5);
    float br = max(o.r, max(o.g, o.b));
    float soft = clamp(br - 0.2, 0.0, 0.8);
    soft = soft * soft / 3.2;
    o *= max(soft, br - 0.6) / max(br, 1e-4);
  } else {
    o = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  frag = vec4(o, 1.0);
}`;

const UP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 frag;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uWeight;
void main() {
  vec3 s = texture(uSrc, vUv + vec2(-1, 1) * uTexel).rgb + texture(uSrc, vUv + vec2(1, 1) * uTexel).rgb +
    texture(uSrc, vUv + vec2(-1, -1) * uTexel).rgb + texture(uSrc, vUv + vec2(1, -1) * uTexel).rgb;
  s += 2.0 * (texture(uSrc, vUv + vec2(0, 1) * uTexel).rgb + texture(uSrc, vUv + vec2(0, -1) * uTexel).rgb +
    texture(uSrc, vUv + vec2(1, 0) * uTexel).rgb + texture(uSrc, vUv + vec2(-1, 0) * uTexel).rgb);
  s += 4.0 * texture(uSrc, vUv).rgb;
  frag = vec4(s / 16.0 * uWeight, 1.0);
}`;

const FINAL_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 frag;
uniform sampler2D uHdr;
uniform sampler2D uBloom;
uniform float uBloomAmt;
uniform float uExposure;
uniform float uTime;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
float h2(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453);
}
void main() {
  vec3 c = texture(uHdr, vUv).rgb + texture(uBloom, vUv).rgb * uBloomAmt;
  c = aces(c * uExposure);
  c = pow(c, vec3(1.0 / 2.2));
  c += (h2(gl_FragCoord.xy) - 0.5) / 255.0;
  frag = vec4(c, 1.0);
}`;

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

export interface Camera {
  eye: V3;
  right: V3;
  up: V3;
  fwd: V3;
  tanY: number;
  aspect: number;
  shift: number;
}

export class View {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private progs: Record<string, WebGLProgram> = {};
  private locs = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private vaoPart!: WebGLVertexArrayObject;
  private vaoPuff!: WebGLVertexArrayObject;
  private vaoFull!: WebGLVertexArrayObject;
  private partBuf!: WebGLBuffer;
  private puffBuf!: WebGLBuffer;
  private silTex!: WebGLTexture;
  private hdr: Target | null = null;
  private refl: Target | null = null;
  private chain: Target[] = [];
  private W = 1;
  private H = 1;
  private dpr = 1;
  /** CSS px of the left edge the bench covers, so the river centres on what's left. */
  private cover = 0;
  cam!: Camera;
  partData = new Float32Array(160_000 * STRIDE);
  puffData = new Float32Array(9000 * PUFF_STRIDE);
  lost = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false });
    if (!gl) throw new Error('no webgl2');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float targets');
    this.gl = gl;
    this.init();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.gl.getExtension('EXT_color_buffer_float');
      this.progs = {};
      this.locs.clear();
      this.hdr = null;
      this.refl = null;
      this.chain = [];
      this.init();
      this.lost = false;
      this.resize(this.W / this.dpr, this.H / this.dpr, this.dpr, this.cover);
    });
  }

  private init(): void {
    const gl = this.gl;
    this.progs.bg = this.program(FULL_VS, BG_FS);
    this.progs.part = this.program(PART_VS, PART_FS);
    this.progs.smoke = this.program(SMOKE_VS, SMOKE_FS);
    this.progs.fg = this.program(FULL_VS, FG_FS);
    this.progs.down = this.program(FULL_VS, DOWN_FS);
    this.progs.up = this.program(FULL_VS, UP_FS);
    this.progs.final = this.program(FULL_VS, FINAL_FS);

    this.vaoFull = gl.createVertexArray()!;

    this.partBuf = gl.createBuffer()!;
    this.vaoPart = gl.createVertexArray()!;
    gl.bindVertexArray(this.vaoPart);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.partData.byteLength, gl.DYNAMIC_DRAW);
    const ps = STRIDE * 4;
    const attr = (loc: number, n: number, off: number, stride: number) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, off * 4);
      gl.vertexAttribDivisor(loc, 1);
    };
    attr(0, 3, 0, ps);
    attr(1, 3, 3, ps);
    attr(2, 3, 6, ps);
    attr(3, 1, 9, ps);

    this.puffBuf = gl.createBuffer()!;
    this.vaoPuff = gl.createVertexArray()!;
    gl.bindVertexArray(this.vaoPuff);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.puffBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.puffData.byteLength, gl.DYNAMIC_DRAW);
    const fs = PUFF_STRIDE * 4;
    attr(0, 3, 0, fs);
    attr(1, 1, 3, fs);
    attr(2, 1, 4, fs);
    attr(3, 1, 5, fs);
    gl.bindVertexArray(null);

    this.silTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.silTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private program(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const make = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost())
        console.error(gl.getShaderInfoLog(s) ?? 'shader failed');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      console.error(gl.getProgramInfoLog(p) ?? 'link failed');
    this.locs.set(p, new Map());
    return p;
  }

  private u(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    const m = this.locs.get(p)!;
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return m.get(name)!;
  }

  private target(w: number, h: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  }

  private drop(t: Target | null): void {
    if (!t) return;
    this.gl.deleteFramebuffer(t.fb);
    this.gl.deleteTexture(t.tex);
  }

  /** Size the canvas: CSS width and height, device pixel ratio, and CSS px covered on the left. */
  resize(w: number, h: number, dpr: number, cover: number): void {
    this.dpr = dpr;
    this.cover = cover;
    this.W = Math.max(2, Math.round(w * dpr));
    this.H = Math.max(2, Math.round(h * dpr));
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.drop(this.hdr);
    this.drop(this.refl);
    this.chain.forEach((t) => this.drop(t));
    this.hdr = this.target(this.W, this.H);
    this.refl = this.target(Math.max(1, this.W >> 1), Math.max(1, this.H >> 1));
    this.chain = [];
    let cw = this.W >> 1;
    let ch = this.H >> 1;
    for (let i = 0; i < 6 && cw > 4 && ch > 4; i++) {
      this.chain.push(this.target(cw, ch));
      cw >>= 1;
      ch >>= 1;
    }

    const aspect = w / h;
    const portrait = aspect < 0.95;
    const fy = ((portrait ? 74 : 68) * Math.PI) / 180;
    const pitch = ((portrait ? 11 : 10) * Math.PI) / 180;
    const fwd: V3 = [0, Math.sin(pitch), -Math.cos(pitch)];
    const right: V3 = [1, 0, 0];
    const up: V3 = [0, Math.cos(pitch), Math.sin(pitch)];
    const free = Math.min(cover, w * 0.6);
    this.cam = { eye: EYE, right, up, fwd, tanY: Math.tan(fy / 2), aspect, shift: free / w };
    this.drawSilhouettes();
  }

  /** World point to CSS px on the canvas, or null behind you. */
  project(x: number, y: number, z: number): [number, number] | null {
    const c = this.cam;
    const q: V3 = [x - c.eye[0], y - c.eye[1], z - c.eye[2]];
    const zz = q[0] * c.fwd[0] + q[1] * c.fwd[1] + q[2] * c.fwd[2];
    if (zz < 0.5) return null;
    const nx = (q[0] * c.right[0] + q[1] * c.right[1] + q[2] * c.right[2]) / (zz * c.tanY * c.aspect) + c.shift;
    const ny = (q[0] * c.up[0] + q[1] * c.up[1] + q[2] * c.up[2]) / (zz * c.tanY);
    const w = this.W / this.dpr;
    const h = this.H / this.dpr;
    return [(nx * 0.5 + 0.5) * w, (0.5 - ny * 0.5) * h];
  }

  /** Paint the far shore, the town, the bridge, the barges, and the railing you lean on. */
  private drawSilhouettes(): void {
    const W = this.W;
    const H = this.H;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const x = cv.getContext('2d')!;
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    const d = this.dpr;
    const P = (wx: number, wy: number, wz: number): [number, number] => {
      const p = this.project(wx, wy, wz);
      return p ? [p[0] * d, p[1] * d] : [-1e5, -1e5];
    };
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    x.globalCompositeOperation = 'lighter';

    // Hills behind the town.
    x.fillStyle = 'rgb(255,0,0)';
    x.beginPath();
    const hz = -2400;
    let first = true;
    for (let wx = -5200; wx <= 5200; wx += 40) {
      const hgt =
        70 +
        60 * Math.sin(wx / 610 + 1.3) +
        30 * Math.sin(wx / 230 + 0.4) +
        12 * Math.sin(wx / 71 + 2.1) +
        6 * Math.sin(wx / 23);
      const [px, py] = P(wx, Math.max(8, hgt), hz);
      if (first) {
        x.moveTo(px, py);
        first = false;
      } else x.lineTo(px, py);
    }
    const [ex] = P(5200, 0, hz);
    const [sx] = P(-5200, 0, hz);
    const [, hy] = P(0, 0, hz);
    x.lineTo(ex, hy + 2);
    x.lineTo(sx, hy + 2);
    x.closePath();
    x.fill();

    // The town on the far bank: blocks, a few towers, and lit windows.
    const tz = -900;
    let wx = -2600;
    while (wx < 2600) {
      const wdt = 14 + rand() * 40;
      const tower = Math.abs(wx + 420) < 260 && rand() < 0.35;
      const hgt = tower ? 50 + rand() * 60 : 7 + rand() * rand() * 34;
      const [ax, ay] = P(wx, hgt, tz);
      const [bx, by] = P(wx + wdt, 0, tz);
      x.fillStyle = 'rgb(255,0,0)';
      x.fillRect(ax, ay, Math.max(1, bx - ax), by - ay + 1);
      // Windows: one dot per few metres, most dark.
      const rows = Math.floor(hgt / 3.4);
      const cols = Math.floor(wdt / 4.5);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() > (tower ? 0.42 : 0.24)) continue;
          const [qx, qy] = P(wx + 2 + c * 4.5, 2 + r * 3.4, tz);
          const g = Math.round(40 + rand() * 120);
          x.fillStyle = `rgb(0,${g},0)`;
          x.fillRect(qx, qy, Math.max(1, d * 0.9), Math.max(1, d * 0.9));
        }
      }
      wx += wdt + (rand() < 0.15 ? 20 + rand() * 60 : 0);
    }

    // A long bridge reaching from the near bank on the right to the far one.
    const A: V3 = [260, 0, 330];
    const B: V3 = [560, 0, -900];
    const steps = 60;
    x.fillStyle = 'rgb(255,0,0)';
    x.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const [px, py] = P(A[0] + (B[0] - A[0]) * t, 15, A[2] + (B[2] - A[2]) * t);
      if (i === 0) x.moveTo(px, py);
      else x.lineTo(px, py);
    }
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      const [px, py] = P(A[0] + (B[0] - A[0]) * t, 12, A[2] + (B[2] - A[2]) * t);
      x.lineTo(px, py);
    }
    x.closePath();
    x.fill();
    // Piers.
    const span = Math.hypot(B[0] - A[0], B[2] - A[2]);
    for (let s = 0; s <= span; s += 55) {
      const t = s / span;
      const cx = A[0] + (B[0] - A[0]) * t;
      const cz = A[2] + (B[2] - A[2]) * t;
      const [px, py] = P(cx, 12, cz);
      const [, qy] = P(cx, 0, cz);
      const [rx] = P(cx + 2.5, 0, cz);
      const wpx = Math.max(1, Math.abs(rx - px) * 1.6);
      x.fillRect(px - wpx / 2, py, wpx, qy - py + 1);
    }
    // Lamps along the deck, sodium orange.
    for (let s = 10; s <= span; s += 32) {
      const t = s / span;
      const cx = A[0] + (B[0] - A[0]) * t;
      const cz = A[2] + (B[2] - A[2]) * t;
      const [px, py] = P(cx, 15, cz);
      const [, ly] = P(cx, 21, cz);
      x.fillStyle = 'rgb(255,0,0)';
      x.fillRect(px, ly, Math.max(1, d * 0.8), py - ly);
      x.fillStyle = 'rgb(0,230,0)';
      const r = Math.max(1, d * 1.2);
      x.fillRect(px - r / 2, ly - r / 2, r + d * 0.6, r);
    }

    // The barges, each with a mortar rack and a riding light.
    for (const bx of BARGES) {
      const [ax, ay] = P(bx - 13, 2.6, 0);
      const [bx2, by] = P(bx + 13, 0, 0);
      x.fillStyle = 'rgb(255,0,0)';
      x.fillRect(ax, ay, bx2 - ax, by - ay + 1);
      const [cx, cy] = P(bx - 6, 5.5, 0);
      const [dx] = P(bx + 4, 5.5, 0);
      x.fillRect(cx, cy, dx - cx, ay - cy + 1);
      const [mx, my] = P(bx + 9, 9, 0);
      x.fillRect(mx, my, Math.max(1, d * 0.7), ay - my);
      x.fillStyle = 'rgb(0,120,0)';
      x.fillRect(mx - d * 0.5, my - d * 0.5, Math.max(1, d * 1.2), Math.max(1, d * 1.2));
    }

    // The railing along the embankment, in the near foreground.
    x.fillStyle = 'rgb(0,0,255)';
    const railY = H - Math.max(26 * d, H * 0.045);
    x.fillRect(0, railY, W, Math.max(2, 2.4 * d));
    x.fillRect(0, railY + 3.6 * d, W, Math.max(1, 1.2 * d));
    const postGap = 118 * d;
    for (let p = (W % postGap) / 2; p < W; p += postGap) {
      x.fillRect(p - 3 * d, railY - 4 * d, 6 * d, H - railY + 4 * d);
      x.beginPath();
      x.arc(p, railY - 4 * d, 4 * d, 0, Math.PI * 2);
      x.fill();
    }
    for (let p = (W % postGap) / 2 + postGap / 2; p < W; p += postGap / 6) {
      x.fillRect(p - 0.6 * d, railY, 1.2 * d, H - railY);
    }

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.silTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  private setCamera(p: WebGLProgram): void {
    const gl = this.gl;
    const c = this.cam;
    gl.uniform3fv(this.u(p, 'uEye'), c.eye);
    gl.uniform3fv(this.u(p, 'uRight'), c.right);
    gl.uniform3fv(this.u(p, 'uUp'), c.up);
    gl.uniform3fv(this.u(p, 'uFwd'), c.fwd);
    gl.uniform1f(this.u(p, 'uTanY'), c.tanY);
    gl.uniform1f(this.u(p, 'uAspect'), c.aspect);
    gl.uniform1f(this.u(p, 'uShift'), c.shift);
  }

  private setLights(p: WebGLProgram, lights: Light[]): void {
    const gl = this.gl;
    const pos = new Float32Array(MAX_LIGHTS * 3);
    const col = new Float32Array(MAX_LIGHTS * 3);
    lights.forEach((l, i) => {
      pos.set([l.x, l.y, l.z], i * 3);
      col.set([l.r, l.g, l.b], i * 3);
    });
    gl.uniform3fv(this.u(p, 'uLightPos'), pos);
    gl.uniform3fv(this.u(p, 'uLightCol'), col);
    gl.uniform1i(this.u(p, 'uLights'), lights.length);
  }

  private full(p: WebGLProgram): void {
    const gl = this.gl;
    gl.useProgram(p);
    gl.bindVertexArray(this.vaoFull);
  }

  private drawParticles(n: number, mirror: boolean, w: number, h: number, scale: number): void {
    const gl = this.gl;
    const p = this.progs.part;
    gl.useProgram(p);
    this.setCamera(p);
    gl.uniform2f(this.u(p, 'uRes'), w, h);
    gl.uniform1f(this.u(p, 'uShutter'), 0.11);
    gl.uniform1f(this.u(p, 'uPx'), Math.max(1, this.dpr) * scale);
    gl.uniform1f(this.u(p, 'uMirror'), mirror ? 1 : 0);
    gl.bindVertexArray(this.vaoPart);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }

  render(n: number, puffs: number, lights: Light[], time: number): void {
    const gl = this.gl;
    if (this.lost || !this.hdr || !this.refl) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.partData, 0, n * STRIDE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.puffBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.puffData, 0, puffs * PUFF_STRIDE);

    let glow: V3 = [0, 0, 0];
    for (const l of lights) {
      const dd = (l.x - EYE[0]) ** 2 + (l.y - EYE[1]) ** 2 + (l.z - EYE[2]) ** 2;
      glow = [glow[0] + l.r / dd, glow[1] + l.g / dd, glow[2] + l.b / dd];
    }

    // The upside-down pass for the river.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.refl.fb);
    gl.viewport(0, 0, this.refl.w, this.refl.h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.drawParticles(n, true, this.refl.w, this.refl.h, 0.7);

    // Sky, river, and shore.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fb);
    gl.viewport(0, 0, this.W, this.H);
    gl.disable(gl.BLEND);
    let p = this.progs.bg;
    this.full(p);
    this.setCamera(p);
    this.setLights(p, lights);
    gl.uniform1f(this.u(p, 'uTime'), time);
    gl.uniform1f(this.u(p, 'uHaze'), 5);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.silTex);
    gl.uniform1i(this.u(p, 'uSil'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.refl.tex);
    gl.uniform1i(this.u(p, 'uRefl'), 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Smoke.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    p = this.progs.smoke;
    gl.useProgram(p);
    this.setCamera(p);
    this.setLights(p, lights);
    gl.uniform2f(this.u(p, 'uRes'), this.W, this.H);
    gl.uniform3f(this.u(p, 'uAmbient'), 0.03, 0.022, 0.018);
    gl.uniform1f(this.u(p, 'uSmokeGain'), 2.2);
    gl.bindVertexArray(this.vaoPuff);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, puffs);

    // Everything that burns.
    gl.blendFunc(gl.ONE, gl.ONE);
    this.drawParticles(n, false, this.W, this.H, 1);

    // The railing in front of it all.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    p = this.progs.fg;
    this.full(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.silTex);
    gl.uniform1i(this.u(p, 'uSil'), 0);
    gl.uniform3fv(
      this.u(p, 'uGlow'),
      glow.map((v) => Math.min(1, v * 400)),
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);

    // Bloom.
    p = this.progs.down;
    this.full(p);
    let src: Target = this.hdr;
    this.chain.forEach((t, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.viewport(0, 0, t.w, t.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform1i(this.u(p, 'uSrc'), 0);
      gl.uniform2f(this.u(p, 'uTexel'), 1 / src.w, 1 / src.h);
      gl.uniform1f(this.u(p, 'uPrefilter'), i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = t;
    });
    p = this.progs.up;
    this.full(p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.chain.length - 1; i > 0; i--) {
      const from = this.chain[i];
      const to = this.chain[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform1i(this.u(p, 'uSrc'), 0);
      gl.uniform2f(this.u(p, 'uTexel'), 1 / from.w, 1 / from.h);
      gl.uniform1f(this.u(p, 'uWeight'), 0.85);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);

    // To the screen.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.W, this.H);
    p = this.progs.final;
    this.full(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.hdr.tex);
    gl.uniform1i(this.u(p, 'uHdr'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.chain[0]?.tex ?? this.hdr.tex);
    gl.uniform1i(this.u(p, 'uBloom'), 1);
    gl.uniform1f(this.u(p, 'uBloomAmt'), 0.38);
    gl.uniform1f(this.u(p, 'uExposure'), 1.1);
    gl.uniform1f(this.u(p, 'uTime'), time % 100);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
