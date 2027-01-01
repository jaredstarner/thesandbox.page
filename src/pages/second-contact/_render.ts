// The sky over the observer, drawn in one fragment shader through a
// stereographic lens (circles stay circles at any zoom). The air is lit
// through the Moon's shadow: every ray samples the atmosphere out to a few
// hundred kilometres and asks how much Sun each parcel of air can see, so the
// shadow's approach, the darkness overhead, and the ring of sunset on the
// horizon all come from the same geometry.

import { LIMB_N } from './_limb';

export type V3 = [number, number, number];

export interface Star {
  dir: V3;
  flux: number;
  tint: V3;
}

export interface SkyFrame {
  fwd: V3;
  right: V3;
  up: V3;
  /** tan(half vertical field / 2), the stereographic scale. */
  tanHalf: number;
  sun: V3;
  moon: V3;
  sunR: number;
  moonR: number;
  /** Parallactic angle at the Sun, radians. */
  q: number;
  /** Position angle of the Sun's rotation axis, radians. */
  sunAxis: number;
  beads: { dir: V3; flux: number }[];
  stars: Star[];
  obs: [number, number];
  je: [number, number];
  jn: [number, number];
  axis: [number, number];
  l: [number, number];
  tanF: [number, number];
  zeta: number;
  ambient: number;
  exposure: number;
  glasses: number;
  time: number;
  /** Fraction of the Sun's light still arriving. */
  flux: number;
}

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec3 uFwd, uRight, uUp;
uniform float uTanHalf;
uniform vec3 uSun, uMoon;
uniform float uSunR, uMoonR, uQ, uSunAxis;
uniform sampler2D uLimb;
uniform vec4 uBeads[8];
uniform vec4 uStars[48];
uniform vec3 uTints[48];
uniform int uNStars;
uniform vec2 uObs, uJe, uJn, uAxis, uL, uTanF;
uniform float uZeta, uAmbient, uExposure, uGlasses, uTime, uFlux;
out vec4 outColor;

const float PI = 3.14159265;
const float TAU = 6.2831853;
const float RE = 6371.0;
const vec3 BR = vec3(5.8e-3, 13.5e-3, 33.1e-3);
const float BM = 2.2e-3;
const vec3 AM = vec3(0.78, 1.0, 1.3) * 1.1;
const float ESUN = 24.0;
const float BSUN = 2.0e5;

float hash(float n) { return fract(sin(n) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

// Value noise round a circle: a = angle in radians, n cells per turn.
float pnoise(float a, float n, float seed) {
  float x = a / TAU * n;
  float i = floor(x);
  float f = x - i;
  float u = f * f * (3.0 - 2.0 * f);
  float i0 = mod(i, n);
  float i1 = mod(i + 1.0, n);
  return mix(hash(i0 * 17.31 + seed), hash(i1 * 17.31 + seed), u);
}

float angDiff(float a, float b) {
  float d = mod(a - b + PI, TAU) - PI;
  return d;
}

// Fraction of the Sun's disc (radius 1) hidden by the Moon (radius k) at separation s.
float covered(float s, float k) {
  if (s >= 1.0 + k) return 0.0;
  if (s <= k - 1.0) return 1.0;
  float a = acos(clamp((s * s + 1.0 - k * k) / (2.0 * s), -1.0, 1.0));
  float b = acos(clamp((s * s + k * k - 1.0) / (2.0 * s * k), -1.0, 1.0));
  float t = (-s + 1.0 + k) * (s + 1.0 - k) * (s - 1.0 + k) * (s + 1.0 + k);
  return (a + k * k * b - 0.5 * sqrt(max(t, 0.0))) / PI;
}

// Sunlight reaching a parcel of air or ground, offset g (km east, north) from the observer.
float illum(vec2 g) {
  vec2 p = uObs + uJe * g.x + uJn * g.y;
  float m = length(p - uAxis);
  float l1 = uL.x - uZeta * uTanF.x;
  float l2 = uL.y - uZeta * uTanF.y;
  float s = 2.0 * m / (l1 + l2);
  float k = (l1 - l2) / (l1 + l2);
  float c = covered(s, k);
  // The crescent left is near the limb, where the Sun is dimmer.
  return pow(max(1.0 - c, 0.0), 1.12);
}

float airmass(float sinAlt) {
  float h = degrees(asin(clamp(sinAlt, -0.05, 1.0)));
  return 1.0 / (max(sinAlt, -0.05) + 0.50572 * pow(max(h + 6.07995, 0.5), -1.6364));
}

vec3 atmosphere(vec3 d, out vec3 trans, float lim) {
  float e = max(d.z, 0.0);
  float H = 40.0;
  float smax = sqrt((RE + H) * (RE + H) - RE * RE * (1.0 - e * e)) - RE * e;
  smax = min(smax, lim);
  float cosT = dot(d, uSun);
  float phR = 0.0596831 * (1.0 + cosT * cosT);
  float g = 0.76;
  float phM = 0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cosT, 1.5);
  float am = airmass(uSun.z);
  vec3 inR = vec3(0.0);
  vec3 inM = vec3(0.0);
  float tR = 0.0;
  float tM = 0.0;
  const int N = 16;
  float prev = 0.0;
  for (int i = 0; i < N; i++) {
    float f = (float(i) + 1.0) / float(N);
    float s = smax * f * f;
    float ds = s - prev;
    float sm = (s + prev) * 0.5;
    prev = s;
    float h = sqrt(RE * RE + sm * sm + 2.0 * RE * sm * d.z) - RE;
    h = max(h, 0.0);
    float rR = exp(-h / 8.0);
    float rM = exp(-h / 1.2);
    tR += rR * ds;
    tM += rM * ds;
    vec3 sunTau = (BR * 8.0 * rR + BM * AM * 1.2 * rM) * am;
    vec3 att = exp(-(BR * tR + BM * AM * tM) - sunTau);
    vec2 g2 = sm * d.xy - h * uSun.xy / max(uSun.z, 0.06);
    float F = illum(g2);
    inR += F * att * rR * ds;
    inM += F * att * rM * ds;
  }
  trans = exp(-(BR * tR + BM * AM * tM));
  return ESUN * (inR * BR * phR + inM * BM * phM);
}

float horizonAt(float az) {
  // Low desert ridges, a degree or so high, seamless all the way round.
  float h = 0.0045;
  h += 0.010 * pnoise(az, 14.0, 3.0);
  h += 0.006 * pnoise(az, 44.0, 11.0);
  h += 0.0025 * pnoise(az, 145.0, 5.0);
  return h;
}

// The corona, in units of the photosphere's mean radiance, at r solar radii and
// angle phi from the Sun's north pole: Baumbach's mean profile, shaped by
// helmet streamers over the mid-latitudes and short plumes at the poles.
float corona(float r, float phi) {
  float ir = 1.0 / r;
  float base = 1e-6 * (0.0532 * pow(ir, 2.5) + 1.425 * pow(ir, 7.0) + 2.565 * pow(ir, 17.0));
  float s = 0.5;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float lat = (hash(fi * 3.7 + 1.0) - 0.5) * 1.3;
    float side = i % 2 == 0 ? 1.0 : -1.0;
    // Streamers lean toward the solar equator as they rise.
    float psi = PI * 0.5 * side + lat * side * (0.45 + 0.55 * ir);
    float w = (0.18 + 0.2 * hash(fi * 9.3)) * (0.3 + 0.7 * ir);
    float a = 0.5 + 1.2 * hash(fi * 2.9);
    float dd = angDiff(phi, psi) / w;
    s += a * exp(-dd * dd) * (0.35 + 0.65 * smoothstep(1.04, 2.0, r)) * pow(r, 0.85);
  }
  float pole = min(abs(angDiff(phi, 0.0)), abs(angDiff(phi, PI)));
  float plume = pow(pnoise(phi, 110.0, 4.0), 2.0) * exp(-pow(pole / 0.55, 2.0));
  s += plume * 0.55 * smoothstep(2.0, 1.03, r);
  float rays = 0.86 + 0.28 * pnoise(phi + 0.012 * r, 64.0, 9.0);
  rays *= 0.92 + 0.16 * pnoise(phi, 23.0, 2.0);
  return base * s * rays;
}

float prominence(float r, float pa) {
  float h = r - 1.0;
  if (h < 0.0 || h > 0.08) return 0.0;
  float v = 0.0;
  for (int i = 0; i < 10; i++) {
    float fi = float(i);
    float a = hash(fi * 11.7 + 0.3) * TAU;
    float w = 0.025 + 0.06 * hash(fi * 4.1);
    float top = 0.015 + 0.045 * hash(fi * 6.3);
    float dd = angDiff(pa, a) / w;
    float across = exp(-dd * dd * 1.6);
    float tufts = 0.55 + 0.45 * pnoise(pa + h * 14.0, 700.0, fi);
    float height = top * (0.55 + 0.45 * pnoise(pa, 300.0, fi + 7.0));
    v += across * tufts * smoothstep(height, height * 0.35, h);
  }
  return v;
}

// Glare from a point of photosphere: most of the light in a tight core, the
// rest in wide wings (a Moffat profile), normalized over the sky.
float glare(float th, float core) {
  float a = 0.003;
  float b = 2.3;
  float wing = (b - 1.0) / (PI * a * a) * pow(1.0 + th * th / (a * a), -b);
  float c2 = core * core;
  float cor = exp(-th * th / (2.0 * c2)) / (TAU * c2);
  return 0.92 * cor + 0.08 * wing;
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec2 ndc = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes.y);
  vec2 p = ndc * uTanHalf;
  float r2 = dot(p, p);
  vec3 dc = vec3(2.0 * p, 1.0 - r2) / (1.0 + r2);
  vec3 d = normalize(uRight * dc.x + uUp * dc.y + uFwd * dc.z);
  float pix = 2.0 * uTanHalf / (0.5 * uRes.y) * 2.0 / (1.0 + r2);

  float az = atan(d.x, d.y);
  float elev = asin(clamp(d.z, -1.0, 1.0));
  float hz = horizonAt(az);
  vec3 trans;
  vec3 col;
  // Emission-line light (chromosphere, prominences), kept apart so its colour survives.
  float emis = 0.0;
  float glareL = 0.0;
  float Fobs = illum(vec2(0.0));
  vec3 fill = uAmbient * vec3(0.011, 0.019, 0.048);
  float core = max(4e-4, 0.8 * pix);

  // How much of this pixel the ridge covers, so the skyline is anti-aliased.
  float cover = clamp((hz - elev) / pix + 0.5, 0.0, 1.0);
  vec3 skyCol = vec3(0.0);
  vec3 groundCol = vec3(0.0);
  if (cover < 1.0) {
    skyCol = atmosphere(d, trans, 700.0);
    skyCol += fill * (0.75 + 0.5 * (1.0 - d.z));

    // Stars and planets.
    // About a pixel across: planets are points, however bright.
    float sig = max(0.42 * pix, 2.0e-5);
    float norm = 1.0 / (TAU * sig * sig);
    for (int i = 0; i < 48; i++) {
      if (i >= uNStars) break;
      vec3 sd = uStars[i].xyz;
      vec3 dd = d - sd;
      float th2 = dot(dd, dd);
      if (th2 > 2e-3) continue;
      skyCol += uStars[i].w * norm * exp(-th2 / (2.0 * sig * sig)) * uTints[i] * trans;
    }

    // The Sun's neighbourhood: photosphere, chromosphere, prominences, corona.
    float cs = dot(d, uSun);
    if (cs > 0.98) {
      vec3 zu = normalize(vec3(0.0, 0.0, 1.0) - uSun * uSun.z);
      vec3 rt = cross(uSun, zu);
      vec2 q = vec2(dot(d, rt), dot(d, zu)) / uSunR;
      vec2 mc = vec2(dot(uMoon, rt), dot(uMoon, zu)) / uSunR;
      float r = length(q);
      float pa = atan(-q.x, q.y) + uQ;
      vec2 pm = q - mc;
      float rm = length(pm);
      float pam = atan(-pm.x, pm.y) + uQ;
      float k = uMoonR / uSunR;
      float edge = k * (1.0 + texture(uLimb, vec2(fract(pam / TAU), 0.5)).r);
      float aa = max(pix / uSunR * 0.75, 0.0015);
      float open = smoothstep(edge - aa, edge + aa, rm);
      vec3 sunl = vec3(0.0);
      if (r < 1.0 + aa) {
        float mu = sqrt(max(1.0 - r * r, 0.0));
        float inside = smoothstep(1.0 + aa, 1.0 - aa, r);
        float ld = 1.0 - 0.6 * (1.0 - mu);
        // A few sunspot groups.
        float spots = 1.0;
        for (int i = 0; i < 4; i++) {
          float fi = float(i);
          float sa = hash(fi * 13.1 + 2.0) * TAU;
          float sr = 0.25 + 0.55 * hash(fi * 3.3 + 8.0);
          vec2 sp = sr * vec2(-sin(sa - uQ), cos(sa - uQ));
          float dsp = length(q - sp);
          float size = 0.012 + 0.02 * hash(fi * 7.7);
          spots *= 1.0 - 0.55 * smoothstep(size * 2.2, size * 1.2, dsp) - 0.3 * smoothstep(size, size * 0.5, dsp);
        }
        sunl = BSUN * ld * spots * inside * vec3(1.0, 0.93, 0.83);
      }
      float outside = smoothstep(1.0 - aa, 1.0 + aa, r);
      float chrom = smoothstep(1.009, 1.002, r) * outside;
      float prom = prominence(r, pa);
      vec3 cor = vec3(0.0);
      if (r > 0.99) {
        float phi = pa - uSunAxis;
        cor = corona(max(r, 1.0), phi) * mix(vec3(1.0, 0.95, 0.86), vec3(0.93, 0.95, 1.0), smoothstep(1.3, 3.5, r));
        cor *= BSUN * outside;
      }
      skyCol += (sunl + cor) * open * trans;
      // A band a few thousandths of a radius thick only shows once the view resolves it.
      emis += (chrom * 1.6e-3 + prom * 5e-4) * open * trans.r * smoothstep(0.09, 0.035, aa);
    }

    // Glare from whatever photosphere is left, piece by piece.
    vec3 gl = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      if (uBeads[i].w <= 0.0) continue;
      float th = length(d - uBeads[i].xyz);
      gl += uBeads[i].w * glare(th, core);
    }
    skyCol += gl * 13.2 * vec3(1.0, 0.95, 0.86) * 0.9;
    glareL = dot(gl, vec3(0.3333)) * 13.2 * 0.9;
  }
  if (cover > 0.0) {
    // The ground and the far ridges, seen through the air between.
    float sunZ = max(uSun.z, 0.0);
    float below = hz - elev;
    float near = smoothstep(0.0, 0.08, below);
    vec3 albedo = mix(vec3(0.13, 0.105, 0.085), vec3(0.26, 0.2, 0.145), near);
    float tSun = exp(-0.12 * airmass(uSun.z));
    vec3 lit = albedo * (Fobs * (sunZ * tSun * 1.1 + 0.2) + uAmbient * 0.0025);
    // Low dunes catching the light, no more than a hint.
    lit *= 0.9 + 0.1 * pnoise(az + below * 5.0, 188.0, 6.0) + 0.06 * pnoise(az - below * 4.4, 565.0, 8.0);
    vec3 hdir = normalize(vec3(d.xy, 0.0) * cos(0.004) + vec3(0.0, 0.0, sin(0.004)));
    vec3 haze = atmosphere(hdir, trans, mix(28.0, 1.5, near));
    groundCol = lit * trans + haze + fill * 0.2;
  }
  col = mix(skyCol, groundCol, cover);

  // Through eclipse glasses only the Sun itself shows, dimmed a hundred thousand times.
  if (uGlasses > 0.0) {
    vec3 zu = normalize(vec3(0.0, 0.0, 1.0) - uSun * uSun.z);
    vec3 rt = cross(uSun, zu);
    vec2 q = vec2(dot(d, rt), dot(d, zu)) / uSunR;
    vec2 mc = vec2(dot(uMoon, rt), dot(uMoon, zu)) / uSunR;
    float r = length(q);
    vec2 pm = q - mc;
    float pam = atan(-pm.x, pm.y) + uQ;
    float k = uMoonR / uSunR;
    float edge = k * (1.0 + texture(uLimb, vec2(fract(pam / TAU), 0.5)).r);
    float aa = max(pix / uSunR * 0.75, 0.0015);
    float open = smoothstep(edge - aa, edge + aa, length(pm));
    float mu = sqrt(max(1.0 - r * r, 0.0));
    float inside = smoothstep(1.0 + aa, 1.0 - aa, r);
    vec3 filt = vec3(1.0, 0.52, 0.16) * 1.8 * inside * open * (1.0 - 0.6 * (1.0 - mu));
    col = mix(col, filt / max(uExposure, 1e-3), uGlasses);
  }

  vec3 c = aces(col * uExposure);
  c = pow(c, vec3(1.0 / 2.2));
  // Hydrogen-alpha pink at the limb, seen only once the photosphere has all but gone.
  float dark = 1.0 - smoothstep(2e-5, 6e-4, uFlux);
  float a = (1.0 - exp(-emis * BSUN * uExposure * 0.004)) * dark * (1.0 - uGlasses);
  // Where a bead's own glare outshines the pink, the white wins.
  a *= 1.0 - smoothstep(1.5, 12.0, glareL * uExposure);
  c = mix(c, vec3(1.0, 0.36, 0.52), a);
  c += (hash2(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) / 255.0;
  outColor = vec4(c, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(log ?? 'shader failed');
  }
  return s;
}

export function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
  return p;
}

export function quad(gl: WebGL2RenderingContext, prog: WebGLProgram) {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  return vao;
}

export class SkyRenderer {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private beadBuf = new Float32Array(32);
  private starBuf = new Float32Array(192);
  private tintBuf = new Float32Array(144);

  constructor(
    readonly canvas: HTMLCanvasElement,
    limb: Float32Array,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.prog = program(gl, VERT, FRAG);
    this.vao = quad(gl, this.prog);
    gl.useProgram(this.prog);
    const names = [
      'uRes',
      'uFwd',
      'uRight',
      'uUp',
      'uTanHalf',
      'uSun',
      'uMoon',
      'uSunR',
      'uMoonR',
      'uQ',
      'uSunAxis',
      'uLimb',
      'uBeads',
      'uStars',
      'uTints',
      'uNStars',
      'uObs',
      'uJe',
      'uJn',
      'uAxis',
      'uL',
      'uTanF',
      'uZeta',
      'uAmbient',
      'uExposure',
      'uGlasses',
      'uTime',
      'uFlux',
    ];
    for (const n of names) this.loc[n] = gl.getUniformLocation(this.prog, n);
    // The limb profile as a one-row float texture.
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, LIMB_N, 1, 0, gl.RED, gl.FLOAT, limb);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(this.loc.uLimb, 0);
  }

  draw(f: SkyFrame) {
    const gl = this.gl;
    const L = this.loc;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.uniform2f(L.uRes, this.canvas.width, this.canvas.height);
    gl.uniform3fv(L.uFwd, f.fwd);
    gl.uniform3fv(L.uRight, f.right);
    gl.uniform3fv(L.uUp, f.up);
    gl.uniform1f(L.uTanHalf, f.tanHalf);
    gl.uniform3fv(L.uSun, f.sun);
    gl.uniform3fv(L.uMoon, f.moon);
    gl.uniform1f(L.uSunR, f.sunR);
    gl.uniform1f(L.uMoonR, f.moonR);
    gl.uniform1f(L.uQ, f.q);
    gl.uniform1f(L.uSunAxis, f.sunAxis);
    this.beadBuf.fill(0);
    f.beads.slice(0, 8).forEach((b, i) => {
      this.beadBuf.set([...b.dir, b.flux], i * 4);
    });
    gl.uniform4fv(L.uBeads, this.beadBuf);
    const n = Math.min(48, f.stars.length);
    this.starBuf.fill(0);
    this.tintBuf.fill(0);
    for (let i = 0; i < n; i++) {
      const s = f.stars[i];
      this.starBuf.set([...s.dir, s.flux], i * 4);
      this.tintBuf.set(s.tint, i * 3);
    }
    gl.uniform4fv(L.uStars, this.starBuf);
    gl.uniform3fv(L.uTints, this.tintBuf);
    gl.uniform1i(L.uNStars, n);
    gl.uniform2fv(L.uObs, f.obs);
    gl.uniform2fv(L.uJe, f.je);
    gl.uniform2fv(L.uJn, f.jn);
    gl.uniform2fv(L.uAxis, f.axis);
    gl.uniform2fv(L.uL, f.l);
    gl.uniform2fv(L.uTanF, f.tanF);
    gl.uniform1f(L.uZeta, f.zeta);
    gl.uniform1f(L.uAmbient, f.ambient);
    gl.uniform1f(L.uExposure, f.exposure);
    gl.uniform1f(L.uGlasses, f.glasses);
    gl.uniform1f(L.uTime, f.time);
    gl.uniform1f(L.uFlux, f.flux);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
