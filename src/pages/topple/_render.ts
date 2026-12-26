// /topple/: draws the gym. A maple floor with court lines and the sun coming
// through the high windows in panes, every domino as one instance of a
// rounded block that tips in the vertex shader, sun shadows from a depth map,
// soft contact shadows under each domino, and a depth-of-field pass so a
// close view reads like a macro photograph.

import { H, T, W, type Dominoes } from './_sim';
import { paletteLinear } from './_palette';
import { lookAt, mul, norm, ortho, perspective, invert, transform, type M4, type V3 } from './_math';

export interface Camera {
  target: V3;
  az: number;
  el: number;
  dist: number;
}

export interface Ghost {
  x: Float32Array;
  z: Float32Array;
  yaw: Float32Array;
  back: Uint8Array;
  n: number;
}

export interface Overlay {
  /** Gold ring on the floor: x, z, radius, strength. */
  marker: [number, number, number, number];
  /** Pick-up brush: x, z, radius, strength. */
  brush: [number, number, number, number];
  /** Index of the domino under the pointer, or -1. */
  hover: number;
}

const DEG = Math.PI / 180;
const SUN_EL = 31 * DEG;
const SUN_AZ = 27 * DEG;
export const SUN: V3 = norm([
  -Math.cos(SUN_EL) * Math.sin(SUN_AZ),
  Math.sin(SUN_EL),
  -Math.cos(SUN_EL) * Math.cos(SUN_AZ),
]);
/** The gym: walls at x = ±GYM_X and z = WALL_Z (the windows) and z = BACK_Z. */
const GYM_X = 18;
const BACK_Z = 11;

const COMMON = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
uniform vec3 uSun;
uniform vec3 uCam;
uniform mat4 uShadowMat;
uniform sampler2DShadow uShadow;
uniform float uShadowOn;

const vec3 SUN_COL = vec3(3.4, 3.0, 2.45);
const vec3 SKY = vec3(0.42, 0.47, 0.56);
const vec3 BOUNCE = vec3(0.46, 0.32, 0.19);
const vec3 HAZE = vec3(0.66, 0.58, 0.48);
const float WALL_Z = -10.0;

// The window band: 3 m to 7.4 m up the long wall, panes 2.6 m wide every 3.4 m,
// each split by two mullions and a transom. Returns how much glass is at a
// point on the wall, with edges softened by pen.
float bar(float d, float w, float pen) { return smoothstep(w - pen, w + pen, abs(d)); }
float glass(vec2 q, float pen) {
  float vy = smoothstep(3.0 - pen, 3.0 + pen, q.y) * (1.0 - smoothstep(7.4 - pen, 7.4 + pen, q.y));
  float xc = mod(q.x + 1.7, 3.4) - 1.7;
  float vx = 1.0 - smoothstep(1.3 - pen, 1.3 + pen, abs(xc));
  vx *= bar(xc - 0.433, 0.045, pen) * bar(xc + 0.433, 0.045, pen);
  vy *= bar(q.y - 5.2, 0.05, pen);
  return vy * vx;
}
// Sunlight through the windows: trace towards the sun to the wall.
float windowLight(vec3 P) {
  float t = (WALL_Z - P.z) / uSun.z;
  vec3 Q = P + uSun * t;
  return glass(Q.xy, 0.03 + t * 0.011);
}

float shadowAt(vec3 P, vec3 N) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 s = uShadowMat * vec4(P + N * 0.0006, 1.0);
  vec3 c = s.xyz / s.w * 0.5 + 0.5;
  if (c.x <= 0.0 || c.x >= 1.0 || c.y <= 0.0 || c.y >= 1.0 || c.z >= 1.0) return 1.0;
  vec2 texel = 1.0 / vec2(textureSize(uShadow, 0));
  float sum = 0.0;
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      sum += texture(uShadow, vec3(c.xy + vec2(float(i), float(j)) * texel * 1.25, c.z - 0.00015));
    }
  }
  return sum / 9.0;
}

vec3 tonemap(vec3 c) {
  c *= 0.62;
  vec3 a = c * (2.51 * c + 0.03);
  vec3 b = c * (2.43 * c + 0.59) + 0.14;
  return pow(clamp(a / b, 0.0, 1.0), vec3(1.0 / 2.2));
}

vec3 fog(vec3 c, vec3 P) {
  float d = length(P - uCam);
  float f = 1.0 - exp(-max(0.0, d - 7.0) * 0.035);
  return mix(c, HAZE, f);
}
`;

const DOMINO_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec4 aInst;
layout(location = 3) in vec2 aCol;
uniform mat4 uViewProj;
out vec3 vWorld;
out vec3 vNor;
out vec3 vLocal;
out vec3 vLocalN;
flat out ivec2 vCol;
flat out int vId;
const float T = ${T.toFixed(5)};
void main() {
  float th = aInst.w;
  float sg = th >= 0.0 ? 1.0 : -1.0;
  float c = cos(th), s = sin(th);
  vec3 p = aPos;
  vec3 n = aNor;
  vec2 q = vec2(p.x - sg * T * 0.5, p.y);
  p.xy = vec2(q.x * c + q.y * s + sg * T * 0.5, -q.x * s + q.y * c);
  n.xy = vec2(n.x * c + n.y * s, -n.x * s + n.y * c);
  float cy = cos(aInst.z), sy = sin(aInst.z);
  vWorld = vec3(aInst.x + p.x * cy - p.z * sy, p.y, aInst.y + p.x * sy + p.z * cy);
  vNor = vec3(n.x * cy - n.z * sy, n.y, n.x * sy + n.z * cy);
  vLocal = aPos;
  vLocalN = aNor;
  vCol = ivec2(aCol);
  vId = gl_InstanceID;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;

const DOMINO_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vWorld;
in vec3 vNor;
in vec3 vLocal;
in vec3 vLocalN;
flat in ivec2 vCol;
flat in int vId;
uniform vec3 uPal[12];
uniform int uHover;
uniform float uGhost;
out vec4 outColor;
const float H = ${H.toFixed(5)};
void main() {
  vec3 N = normalize(vNor);
  vec3 V = normalize(uCam - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  int ci = vLocalN.x < -0.55 ? vCol.y : vCol.x;
  vec3 base = uPal[ci];
  float L = max(dot(N, uSun), 0.0);
  float sun = L * shadowAt(vWorld, N) * windowLight(vWorld);
  vec3 Hh = normalize(uSun + V);
  float nh = max(dot(N, Hh), 0.0);
  float rough = 0.34;
  float a2 = rough * rough * rough * rough;
  float dd = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * dd * dd);
  float nv = max(dot(N, V), 0.0);
  float F = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  float spec = D * (0.04 + 0.96 * pow(1.0 - max(dot(Hh, V), 0.0), 5.0)) * 0.25;
  vec3 amb = mix(BOUNCE, SKY, N.y * 0.5 + 0.5);
  float aoY = mix(0.5, 1.0, smoothstep(0.0, 0.028, vWorld.y));
  float ao = mix(aoY, 1.0, max(N.y, 0.0) * 0.7);
  vec3 col = base * (amb * ao + SUN_COL * sun * 0.92) + SUN_COL * sun * spec + amb * F * 0.25 * ao;
  if (vId == uHover) col += vec3(0.25, 0.18, 0.04);
  col = fog(col, vWorld);
  outColor = vec4(tonemap(col), 1.0);
  if (uGhost > 0.0) outColor = vec4(mix(outColor.rgb, vec3(1.0, 0.86, 0.45), 0.35), uGhost);
}`;

const SHADOW_FS = /* glsl */ `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(1.0); }`;

const FLOOR_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
uniform mat4 uViewProj;
out vec3 vWorld;
void main() {
  vWorld = vec3(aPos.x, 0.0, aPos.y);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;

const FLOOR_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vWorld;
uniform vec4 uMarker;
uniform vec4 uBrush;
uniform float uTime;
out vec4 outColor;

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
  return s;
}
float segD(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
float paint(float d, float w, float aa) { return 1.0 - smoothstep(w * 0.5 - aa, w * 0.5 + aa, d); }

void main() {
  vec2 p = vWorld.xz;
  float aa = max(fwidth(p.x), fwidth(p.y));
  // Maple strips, 57 mm wide, running along x, in random lengths.
  float stripW = 0.057;
  float si = floor(p.y / stripW);
  float fz = fract(p.y / stripW);
  float len = mix(1.3, 2.7, hash(si + 17.0));
  float bx = (p.x + hash(si) * 9.0) / len;
  float bi = floor(bx);
  float fx = fract(bx);
  float tint = hash2(vec2(si, bi));
  vec3 maple = mix(vec3(0.55, 0.34, 0.15), vec3(0.70, 0.47, 0.23), tint);
  maple = mix(maple, vec3(0.62, 0.38, 0.17), 0.25 * hash2(vec2(bi, si * 3.1)));
  float grain = fbm(vec2(p.x * 4.0 + bi * 13.0, p.y * 70.0 + si * 3.0));
  float fleck = fbm(vec2(p.x * 40.0, p.y * 140.0) + tint * 50.0);
  float detail = clamp(1.0 - aa * 120.0, 0.0, 1.0);
  maple *= mix(1.0, 0.86 + 0.26 * grain + 0.06 * (fleck - 0.5), detail);
  float seamAA = aa / stripW;
  float seamZ = smoothstep(0.0, 0.01 + seamAA, fz) * smoothstep(0.0, 0.01 + seamAA, 1.0 - fz);
  float seamX = smoothstep(0.0, 0.0012 / len + aa / len, fx) * smoothstep(0.0, 0.0012 / len + aa / len, 1.0 - fx);
  maple *= mix(1.0, mix(0.62, 1.0, seamZ * seamX), clamp(1.0 - seamAA * 2.5, 0.0, 1.0));
  vec3 base = maple;

  // Court lines, 50 mm wide: basketball in red, volleyball in blue, badminton in yellow.
  float lw = 0.05;
  float red = paint(abs(length(p) - 1.8 + lw * 0.5), lw, aa);
  red = max(red, paint(abs(p.x), lw, aa) * step(abs(p.y), 7.5));
  red = max(red, paint(abs(abs(p.y) - 7.5), lw, aa) * step(abs(p.x), 14.0));
  float blue = paint(abs(abs(p.x) - 3.0), lw, aa) * step(abs(p.y), 4.5);
  blue = max(blue, paint(abs(abs(p.y) - 4.5), lw, aa) * step(abs(p.x), 9.0));
  float yel = paint(abs(abs(p.x) - 1.98), 0.04, aa) * step(abs(p.y), 3.05);
  yel = max(yel, paint(abs(abs(p.y) - 3.05), 0.04, aa) * step(1.98, abs(p.x)) * step(abs(p.x), 6.7));
  yel = max(yel, paint(abs(abs(p.y) - 2.59), 0.04, aa) * step(1.98, abs(p.x)) * step(abs(p.x), 6.7));
  yel = max(yel, paint(abs(p.y), 0.04, aa) * step(1.98, abs(p.x)) * step(abs(p.x), 6.7));
  base = mix(base, vec3(0.62, 0.08, 0.06), red * 0.92);
  base = mix(base, vec3(0.06, 0.16, 0.48), blue * 0.9);
  base = mix(base, vec3(0.86, 0.56, 0.05), yel * 0.92);
  float painted = max(red, max(blue, yel));

  vec3 N = vec3(0.0, 1.0, 0.0);
  vec3 V = normalize(uCam - vWorld);
  float sun = uSun.y * shadowAt(vWorld, N) * windowLight(vWorld);
  vec3 col = base * (mix(BOUNCE, SKY, 0.8) * 0.9 + SUN_COL * sun * 0.9);

  // Varnish: the windows and the sun reflected, blurred by the finish.
  vec3 R = reflect(-V, N);
  float nv = max(V.y, 0.0);
  float F = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  // What the varnish mirrors: the wall pads low down, painted block above, the windows.
  vec3 env = mix(vec3(0.05, 0.07, 0.14), vec3(0.62, 0.56, 0.46), smoothstep(0.05, 0.16, R.y));
  env = mix(env, vec3(0.22, 0.2, 0.2), smoothstep(0.45, 0.8, R.y));
  if (R.z < -0.05) {
    float t = (WALL_Z - vWorld.z) / R.z;
    vec3 Q = vWorld + R * t;
    env += vec3(2.4, 2.55, 2.8) * glass(Q.xy, 0.1 + t * 0.05);
  }
  vec3 Hh = normalize(uSun + V);
  float nh = max(Hh.y, 0.0);
  float a2 = pow(0.16, 4.0);
  float dd = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * dd * dd);
  float gloss = mix(1.0, 0.35, painted);
  col += env * F * 0.55 * gloss + SUN_COL * sun * min(D * F, 6.0) * 0.12 * gloss;

  // Gold ring round the domino to push, and the pick-up brush.
  if (uMarker.w > 0.0) {
    float d = abs(length(p - uMarker.xy) - uMarker.z);
    float ring = 1.0 - smoothstep(0.0015, 0.0015 + aa * 1.5, d);
    float glow = exp(-d * 120.0) * 0.35;
    col = mix(col, vec3(1.6, 1.05, 0.25), (ring + glow) * uMarker.w);
  }
  if (uBrush.w > 0.0) {
    float d = abs(length(p - uBrush.xy) - uBrush.z);
    float ring = 1.0 - smoothstep(0.001, 0.001 + aa * 1.5, d);
    col = mix(col, vec3(1.8, 1.8, 1.7), ring * uBrush.w);
  }
  col = fog(col, vWorld);
  outColor = vec4(tonemap(col), 1.0);
}`;

const WALL_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
out vec3 vWorld;
void main() {
  vWorld = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const WALL_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vWorld;
out vec4 outColor;
float mortar(vec2 p, float aa) {
  vec2 b = vec2(0.4, 0.2);
  float row = floor(p.y / b.y);
  vec2 q = vec2(p.x / b.x + mod(row, 2.0) * 0.5, p.y / b.y);
  vec2 f = abs(fract(q) - 0.5);
  float e = 0.5 - 0.012 / b.y;
  return smoothstep(e - aa, e + aa, max(f.x * b.x / b.y, f.y));
}
void main() {
  vec3 P = vWorld;
  float aa = max(fwidth(P.x) + fwidth(P.z), fwidth(P.y)) * 6.0;
  // Which wall: along-wall coordinate u.
  bool side = abs(abs(P.x) - ${GYM_X.toFixed(1)}) < 0.01;
  float u = side ? P.z : P.x;
  vec3 col;
  if (P.y > 8.9) {
    // Ceiling: dark steel deck with trusses.
    col = vec3(0.10, 0.10, 0.11) * (0.8 + 0.2 * step(0.5, fract(P.x / 1.5)));
  } else if (side && P.y < 2.0) {
    // Wall pads behind the baskets, navy vinyl in 1.2 m panels.
    float seam = smoothstep(0.0, 0.02 + aa, abs(fract(u / 1.2) - 0.5) * 1.2 - 0.585);
    col = vec3(0.045, 0.07, 0.17) * (0.9 + 0.1 * smoothstep(0.0, 2.0, P.y)) * (1.0 - seam * 0.5);
    col *= 1.0 - smoothstep(1.92, 2.0, P.y) * 0.3;
  } else if (P.y < 0.15) {
    // Skirting.
    col = vec3(0.06, 0.08, 0.16);
  } else if (abs(P.y - 1.3) < 0.14) {
    // School stripe: navy edged in gold.
    col = abs(P.y - 1.3) < 0.08 ? vec3(0.05, 0.08, 0.2) : vec3(0.86, 0.56, 0.06);
  } else {
    // Painted block.
    col = vec3(0.80, 0.74, 0.62) * (1.0 - mortar(vec2(u, P.y), aa) * 0.12);
  }
  // Light: bounce from the sunlit floor, brighter low on the walls.
  vec3 light = mix(BOUNCE * 1.4, SKY * 1.1, smoothstep(0.0, 9.0, P.y));
  col *= light;
  // The window band on the long wall, bright with the sky beyond.
  if (P.z < -9.99) {
    float g = glass(P.xy, 0.01 + aa * 0.3);
    vec3 sky = mix(vec3(2.2, 2.4, 2.7), vec3(1.5, 1.8, 2.3), smoothstep(3.0, 7.4, P.y));
    col = mix(col * 0.55, sky, g);
  }
  col = fog(col, P);
  outColor = vec4(tonemap(col), 1.0);
}`;

const AO_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 2) in vec4 aInst;
uniform mat4 uViewProj;
out vec2 vLocal;
out vec4 vRect;
out float vLie;
const float T = ${T.toFixed(5)};
const float H = ${H.toFixed(5)};
const float W = ${W.toFixed(5)};
void main() {
  float th = aInst.w;
  float a = abs(th);
  float reach = H * sin(a) * smoothstep(0.25, 1.45, a);
  float x0 = -T * 0.5, x1 = T * 0.5;
  if (th >= 0.0) x1 += reach; else x0 -= reach;
  float m = 0.011;
  vec2 lo = vec2(x0 - m, -W * 0.5 - m);
  vec2 hi = vec2(x1 + m, W * 0.5 + m);
  vec2 lp = mix(lo, hi, aCorner * 0.5 + 0.5);
  vLocal = lp;
  vRect = vec4(x0, -W * 0.5, x1, W * 0.5);
  vLie = smoothstep(0.6, 1.5, a);
  float cy = cos(aInst.z), sy = sin(aInst.z);
  vec3 w = vec3(aInst.x + lp.x * cy - lp.y * sy, 0.0, aInst.y + lp.x * sy + lp.y * cy);
  gl_Position = uViewProj * vec4(w, 1.0);
}`;

const AO_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vRect;
in float vLie;
out vec4 o;
void main() {
  vec2 d = max(vRect.xy - vLocal, vLocal - vRect.zw);
  float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  float ao = (1.0 - smoothstep(-0.001, mix(0.009, 0.006, vLie), sd)) * mix(0.42, 0.5, vLie);
  o = vec4(vec3(1.0 - ao), 1.0);
}`;

const POST_VS = /* glsl */ `#version 300 es
precision highp float;
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = P[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const POST_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform float uFocus;
uniform float uAperture;
uniform float uMaxCoc;
uniform float uDof;
out vec4 outColor;
float linZ(float d) {
  float z = d * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
}
float coc(float z) { return clamp(uAperture * abs(1.0 / uFocus - 1.0 / z), 0.0, uMaxCoc); }
void main() {
  vec3 col = texture(uColor, vUv).rgb;
  if (uDof > 0.5) {
    float zc = linZ(texture(uDepth, vUv).r);
    float cc = coc(zc);
    vec3 acc = col;
    float wsum = 1.0;
    if (uMaxCoc > 0.5) {
      for (int i = 0; i < 36; i++) {
        float r = sqrt((float(i) + 0.5) / 36.0);
        float a = float(i) * 2.39996;
        float dist = r * uMaxCoc;
        vec2 suv = vUv + vec2(cos(a), sin(a)) * dist * uTexel;
        float zs = linZ(texture(uDepth, suv).r);
        float cs = coc(zs);
        float c = zs > zc ? min(cs, cc) : cs;
        float w = smoothstep(dist - 1.0, dist + 0.5, c);
        acc += texture(uColor, suv).rgb * w;
        wsum += w;
      }
    }
    col = acc / wsum;
  }
  vec2 q = vUv - 0.5;
  col *= 1.0 - dot(q, q) * 0.42;
  outColor = vec4(col, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(s) ?? 'shader failed');
    }
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
  }
  return p;
}

/** A domino as a rounded block: base on y = 0, thickness along x, width along z. */
function dominoMesh(): { data: Float32Array; index: Uint16Array } {
  const r = 0.0011;
  const hx = T / 2;
  const hy = H / 2;
  const hz = W / 2;
  const t30 = Math.tan(30 * DEG);
  const coords = (h: number) => [-h, -(h - r) - r * t30, -(h - r), h - r, h - r + r * t30, h];
  const verts: number[] = [];
  const index: number[] = [];
  const faces: [number, number, number, number][] = [
    // axis, sign, u axis, v axis
    [0, 1, 2, 1],
    [0, -1, 1, 2],
    [1, 1, 0, 2],
    [1, -1, 2, 0],
    [2, 1, 1, 0],
    [2, -1, 0, 1],
  ];
  const half = [hx, hy, hz];
  for (const [ax, sg, ua, va] of faces) {
    const us = coords(half[ua]);
    const vs = coords(half[va]);
    const base = verts.length / 6;
    for (let j = 0; j < vs.length; j++) {
      for (let i = 0; i < us.length; i++) {
        const p = [0, 0, 0];
        p[ax] = sg * half[ax];
        p[ua] = us[i];
        p[va] = vs[j];
        const c = p.map((v, k) => Math.max(-(half[k] - r), Math.min(half[k] - r, v)));
        let n = p.map((v, k) => v - c[k]);
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        n = n.map((v) => v / l);
        const q = c.map((v, k) => v + n[k] * r);
        verts.push(q[0], q[1] + hy, q[2], n[0], n[1], n[2]);
      }
    }
    const nu = us.length;
    for (let j = 0; j < vs.length - 1; j++) {
      for (let i = 0; i < nu - 1; i++) {
        const a = base + j * nu + i;
        index.push(a, a + 1, a + nu + 1, a, a + nu + 1, a + nu);
      }
    }
  }
  return { data: new Float32Array(verts), index: new Uint16Array(index) };
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private progDomino: WebGLProgram;
  private progShadow: WebGLProgram;
  private progFloor: WebGLProgram;
  private progAo: WebGLProgram;
  private progPost: WebGLProgram;
  private progWall: WebGLProgram;
  private vaoWall: WebGLVertexArrayObject;
  private vaoDomino: WebGLVertexArrayObject;
  private vaoShadow: WebGLVertexArrayObject;
  private vaoGhost: WebGLVertexArrayObject;
  private vaoAo: WebGLVertexArrayObject;
  private vaoFloor: WebGLVertexArrayObject;
  private instBuf: WebGLBuffer;
  private colBuf: WebGLBuffer;
  private ghostInst: WebGLBuffer;
  private ghostCol: WebGLBuffer;
  private indexCount: number;
  private instCap = 0;
  private ghostCap = 0;
  private inst = new Float32Array(0);
  private cols = new Uint8Array(0);
  private shadowTex: WebGLTexture;
  private shadowFbo: WebGLFramebuffer;
  private shadowSize: number;
  private msFbo: WebGLFramebuffer | null = null;
  private msColor: WebGLRenderbuffer | null = null;
  private msDepth: WebGLRenderbuffer | null = null;
  private rsFbo: WebGLFramebuffer | null = null;
  private rsColor: WebGLTexture | null = null;
  private rsDepth: WebGLTexture | null = null;
  private samples: number;
  private width = 0;
  private height = 0;
  private uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private palette = paletteLinear();
  dof = true;
  viewProj: M4 = new Float32Array(16);
  invViewProj: M4 = new Float32Array(16);
  camPos: V3 = [0, 1, 1];
  private near = 0.01;
  private far = 80;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.progDomino = compile(gl, DOMINO_VS, DOMINO_FS);
    this.progShadow = compile(gl, DOMINO_VS, SHADOW_FS);
    this.progFloor = compile(gl, FLOOR_VS, FLOOR_FS);
    this.progAo = compile(gl, AO_VS, AO_FS);
    this.progPost = compile(gl, POST_VS, POST_FS);
    this.progWall = compile(gl, WALL_VS, WALL_FS);

    const mesh = dominoMesh();
    this.indexCount = mesh.index.length;
    const meshBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
    const idxBuf = gl.createBuffer()!;
    this.instBuf = gl.createBuffer()!;
    this.colBuf = gl.createBuffer()!;
    this.ghostInst = gl.createBuffer()!;
    this.ghostCol = gl.createBuffer()!;

    const dominoVao = (inst: WebGLBuffer, col: WebGLBuffer) => {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, 0);
      gl.vertexAttribDivisor(2, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, col);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, false, 2, 0);
      gl.vertexAttribDivisor(3, 1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      return vao;
    };
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);
    this.vaoDomino = dominoVao(this.instBuf, this.colBuf);
    this.vaoShadow = dominoVao(this.instBuf, this.colBuf);
    this.vaoGhost = dominoVao(this.ghostInst, this.ghostCol);

    // Contact shadows: a quad per domino.
    const quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    this.vaoAo = gl.createVertexArray()!;
    gl.bindVertexArray(this.vaoAo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(2, 1);

    // Floor: one big quad.
    const F = 30;
    const floorBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, floorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-F, -F, F, -F, F, F, -F, -F, F, F, -F, F]), gl.STATIC_DRAW);
    this.vaoFloor = gl.createVertexArray()!;
    gl.bindVertexArray(this.vaoFloor);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // The gym's four walls and ceiling, facing in.
    const X = GYM_X;
    const Z0 = -10;
    const Z1 = BACK_Z;
    const Y = 9;
    const quadsW: number[][] = [
      [-X, 0, Z0, X, 0, Z0, X, Y, Z0, -X, Y, Z0],
      [X, 0, Z1, -X, 0, Z1, -X, Y, Z1, X, Y, Z1],
      [-X, 0, Z1, -X, 0, Z0, -X, Y, Z0, -X, Y, Z1],
      [X, 0, Z0, X, 0, Z1, X, Y, Z1, X, Y, Z0],
      [-X, Y, Z0, X, Y, Z0, X, Y, Z1, -X, Y, Z1],
    ];
    const wv: number[] = [];
    for (const q of quadsW) {
      const v = (k: number) => [q[k * 3], q[k * 3 + 1], q[k * 3 + 2]];
      wv.push(...v(0), ...v(1), ...v(2), ...v(0), ...v(2), ...v(3));
    }
    const wallBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, wallBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wv), gl.STATIC_DRAW);
    this.vaoWall = gl.createVertexArray()!;
    gl.bindVertexArray(this.vaoWall);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // Sun shadow map.
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.shadowSize = Math.min(4096, maxTex);
    this.shadowTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    this.shadowFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
  }

  private u(prog: WebGLProgram, name: string) {
    let m = this.uniforms.get(prog);
    if (!m) this.uniforms.set(prog, (m = new Map()));
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(prog, name));
    return m.get(name) ?? null;
  }

  /** Match the drawing buffer to the canvas's size on screen. */
  resize(dprCap = 2) {
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;
    const gl = this.gl;
    for (const rb of [this.msColor, this.msDepth]) if (rb) gl.deleteRenderbuffer(rb);
    for (const t of [this.rsColor, this.rsDepth]) if (t) gl.deleteTexture(t);
    for (const f of [this.msFbo, this.rsFbo]) if (f) gl.deleteFramebuffer(f);
    this.msColor = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.msColor);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, w, h);
    this.msDepth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.msDepth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH_COMPONENT24, w, h);
    this.msFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msFbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.msColor);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.msDepth);
    const tex = (internal: number, format: number, type: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.rsColor = tex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    gl.bindTexture(gl.TEXTURE_2D, this.rsColor);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.rsDepth = tex(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT);
    this.rsFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rsFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.rsColor, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.rsDepth, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  get size() {
    return { w: this.width, h: this.height };
  }

  /** Camera position for an orbit. */
  static eye(cam: Camera): V3 {
    const c = Math.cos(cam.el);
    return [
      cam.target[0] + cam.dist * c * Math.cos(cam.az),
      cam.target[1] + cam.dist * Math.sin(cam.el),
      cam.target[2] + cam.dist * c * Math.sin(cam.az),
    ];
  }

  /** Ray through a point on the canvas (CSS pixels): origin and direction. */
  ray(px: number, py: number): { o: V3; d: V3 } {
    const x = (px / this.canvas.clientWidth) * 2 - 1;
    const y = 1 - (py / this.canvas.clientHeight) * 2;
    const a = transform(this.invViewProj, [x, y, -1]);
    const b = transform(this.invViewProj, [x, y, 1]);
    return { o: a, d: norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]) };
  }

  /** Where a canvas point meets the plane y = h, or null. */
  floorPoint(px: number, py: number, h = 0): V3 | null {
    const { o, d } = this.ray(px, py);
    if (Math.abs(d[1]) < 1e-6) return null;
    const t = (h - o[1]) / d[1];
    if (t <= 0) return null;
    return [o[0] + d[0] * t, h, o[2] + d[2] * t];
  }

  /** Screen position (CSS pixels) of a world point. */
  project(p: V3): [number, number] {
    const c = transform(this.viewProj, p);
    return [((c[0] + 1) / 2) * this.canvas.clientWidth, ((1 - c[1]) / 2) * this.canvas.clientHeight];
  }

  private upload(d: Dominoes) {
    const gl = this.gl;
    const n = d.n;
    if (n > this.instCap) {
      this.instCap = Math.max(1024, n * 2);
      this.inst = new Float32Array(this.instCap * 4);
      this.cols = new Uint8Array(this.instCap * 2);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.cols.byteLength, gl.DYNAMIC_DRAW);
    }
    for (let i = 0; i < n; i++) {
      this.inst[i * 4] = d.x[i];
      this.inst[i * 4 + 1] = d.z[i];
      this.inst[i * 4 + 2] = d.yaw[i];
      this.inst[i * 4 + 3] = d.theta[i];
      this.cols[i * 2] = d.front[i];
      this.cols[i * 2 + 1] = d.back[i];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst, 0, n * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.cols, 0, n * 2);
  }

  private uploadGhost(g: Ghost) {
    const gl = this.gl;
    if (g.n > this.ghostCap) {
      this.ghostCap = Math.max(512, g.n * 2);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostInst);
      gl.bufferData(gl.ARRAY_BUFFER, this.ghostCap * 16, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostCol);
      gl.bufferData(gl.ARRAY_BUFFER, this.ghostCap * 2, gl.DYNAMIC_DRAW);
    }
    const inst = new Float32Array(g.n * 4);
    const cols = new Uint8Array(g.n * 2);
    for (let i = 0; i < g.n; i++) {
      inst[i * 4] = g.x[i];
      inst[i * 4 + 1] = g.z[i];
      inst[i * 4 + 2] = g.yaw[i];
      cols[i * 2] = 10;
      cols[i * 2 + 1] = g.back[i];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostInst);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostCol);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, cols);
  }

  /** A light-space box round the dominoes near the camera's target. */
  private shadowMatrix(d: Dominoes, cam: Camera): M4 | null {
    if (d.n === 0) return null;
    const lim = Math.max(1.5, cam.dist * 3);
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < d.n; i++) {
      const x = d.x[i];
      const z = d.z[i];
      if (Math.abs(x - cam.target[0]) > lim || Math.abs(z - cam.target[2]) > lim) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    if (x0 === Infinity) return null;
    const m = 0.08;
    x0 -= m;
    x1 += m;
    z0 -= m;
    z1 += m;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const eye: V3 = [cx + SUN[0] * 5, SUN[1] * 5, cz + SUN[2] * 5];
    const view = lookAt(eye, [cx, 0, cz], [0, 1, 0]);
    // Bound the box's corners (at floor and domino height) in light space.
    let l = Infinity;
    let r = -Infinity;
    let b = Infinity;
    let t = -Infinity;
    let n = Infinity;
    let f = -Infinity;
    for (const x of [x0, x1]) {
      for (const z of [z0, z1]) {
        for (const y of [0, H * 1.1]) {
          const p = transform(view, [x, y, z]);
          l = Math.min(l, p[0]);
          r = Math.max(r, p[0]);
          b = Math.min(b, p[1]);
          t = Math.max(t, p[1]);
          n = Math.min(n, -p[2]);
          f = Math.max(f, -p[2]);
        }
      }
    }
    return mul(ortho(l, r, b, t, n - 0.05, f + 0.05), view);
  }

  render(d: Dominoes, cam: Camera, ov: Overlay, ghost: Ghost | null, time: number) {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    this.resize();
    const w = this.width;
    const h = this.height;
    const eye = Renderer.eye(cam);
    this.camPos = eye;
    this.near = Math.max(0.004, Math.min(0.2, cam.dist * 0.03));
    this.far = 90;
    const proj = perspective(38 * DEG, w / h, this.near, this.far);
    const view = lookAt(eye, cam.target, [0, 1, 0]);
    this.viewProj = mul(proj, view);
    this.invViewProj = invert(this.viewProj);

    this.upload(d);
    if (ghost && ghost.n > 0) this.uploadGhost(ghost);

    // Shadow pass.
    const shadowMat = this.shadowMatrix(d, cam);
    if (shadowMat) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.6, 2.0);
      gl.colorMask(false, false, false, false);
      gl.useProgram(this.progShadow);
      gl.uniformMatrix4fv(this.u(this.progShadow, 'uViewProj'), false, shadowMat);
      gl.bindVertexArray(this.vaoShadow);
      gl.drawElementsInstanced(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0, d.n);
      gl.colorMask(true, true, true, true);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    // Main pass into the multisampled buffer.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msFbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.72, 0.62, 0.5, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    const common = (prog: WebGLProgram) => {
      gl.useProgram(prog);
      gl.uniformMatrix4fv(this.u(prog, 'uViewProj'), false, this.viewProj);
      gl.uniform3fv(this.u(prog, 'uSun'), SUN);
      gl.uniform3fv(this.u(prog, 'uCam'), eye);
      gl.uniform1f(this.u(prog, 'uShadowOn'), shadowMat ? 1 : 0);
      if (shadowMat) gl.uniformMatrix4fv(this.u(prog, 'uShadowMat'), false, shadowMat);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.uniform1i(this.u(prog, 'uShadow'), 0);
    };

    common(this.progFloor);
    gl.uniform4fv(this.u(this.progFloor, 'uMarker'), ov.marker);
    gl.uniform4fv(this.u(this.progFloor, 'uBrush'), ov.brush);
    gl.uniform1f(this.u(this.progFloor, 'uTime'), time);
    gl.bindVertexArray(this.vaoFloor);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    common(this.progWall);
    gl.bindVertexArray(this.vaoWall);
    gl.drawArrays(gl.TRIANGLES, 0, 30);

    if (d.n > 0) {
      // Contact shadows, multiplied into the floor.
      gl.useProgram(this.progAo);
      gl.uniformMatrix4fv(this.u(this.progAo, 'uViewProj'), false, this.viewProj);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      gl.depthMask(false);
      gl.bindVertexArray(this.vaoAo);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, d.n);
      gl.depthMask(true);
      gl.disable(gl.BLEND);

      common(this.progDomino);
      gl.uniform3fv(this.u(this.progDomino, 'uPal'), this.palette);
      gl.uniform1i(this.u(this.progDomino, 'uHover'), ov.hover);
      gl.uniform1f(this.u(this.progDomino, 'uGhost'), 0);
      gl.bindVertexArray(this.vaoDomino);
      gl.drawElementsInstanced(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0, d.n);
    }

    if (ghost && ghost.n > 0) {
      common(this.progDomino);
      gl.uniform3fv(this.u(this.progDomino, 'uPal'), this.palette);
      gl.uniform1i(this.u(this.progDomino, 'uHover'), -1);
      gl.uniform1f(this.u(this.progDomino, 'uGhost'), 0.55);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.bindVertexArray(this.vaoGhost);
      gl.drawElementsInstanced(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0, ghost.n);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // Resolve, then depth of field to the screen.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.rsFbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.progPost);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rsColor);
    gl.uniform1i(this.u(this.progPost, 'uColor'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.rsDepth);
    gl.uniform1i(this.u(this.progPost, 'uDepth'), 1);
    gl.uniform2f(this.u(this.progPost, 'uTexel'), 1 / w, 1 / h);
    gl.uniform1f(this.u(this.progPost, 'uNear'), this.near);
    gl.uniform1f(this.u(this.progPost, 'uFar'), this.far);
    gl.uniform1f(this.u(this.progPost, 'uFocus'), cam.dist);
    gl.uniform1f(this.u(this.progPost, 'uAperture'), h * 0.0062);
    gl.uniform1f(this.u(this.progPost, 'uMaxCoc'), Math.round(h * 0.012));
    gl.uniform1f(this.u(this.progPost, 'uDof'), this.dof ? 1 : 0);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }
}
