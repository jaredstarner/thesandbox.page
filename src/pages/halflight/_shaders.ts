// The four scenes as signed distance fields, ray-marched one fragment at a
// time, plus the post chain: bloom, light shafts, tone mapping, and grain.
// Each scene writes linear HDR colour, and alpha marks open sky for the shafts.

import type { Program } from './_song';

export const VERTEX = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const PRELUDE = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform float uT;
uniform float uL;
uniform float uMode;
uniform float uKick;
uniform float uClap;
uniform float uHat;
uniform float uClaps;
uniform float uBeat;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform float uRoll;
uniform float uFocal;
uniform vec3 uSun;
uniform float uLift;
out vec4 fragColor;

#define ZERO min(int(uRes.x), 0)
const float PI = 3.14159265;

float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 h33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = h21(i), b = h21(i + vec2(1.0, 0.0)), c = h21(i + vec2(0.0, 1.0)), d = h21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float sdBox(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

void cameraRay(vec2 frag, out vec3 ro, out vec3 rd) {
  vec2 uv = (2.0 * frag - uRes) / uRes.y;
  vec3 f = normalize(uCamTarget - uCamPos);
  vec3 r0 = normalize(cross(vec3(0.0, 1.0, 0.0), f));
  vec3 u0 = cross(f, r0);
  float c = cos(uRoll), s = sin(uRoll);
  vec3 r = c * r0 + s * u0;
  vec3 u = -s * r0 + c * u0;
  ro = uCamPos;
  rd = normalize(uv.x * r + uv.y * u + uFocal * f);
}

// In-scattering from a point light along a ray through thin uniform haze:
// the integral of 1 / distance^2 from 0 to tmax, in closed form.
float scatter(vec3 ro, vec3 rd, vec3 L, float tmax) {
  vec3 q = ro - L;
  float b = dot(rd, q);
  float h = sqrt(max(dot(q, q) - b * b, 1e-5));
  return (atan((tmax + b) / h) - atan(b / h)) / h;
}

float sphere(vec3 ro, vec3 rd, vec3 c, float r) {
  vec3 oc = ro - c;
  float b = dot(oc, rd);
  float h = b * b - dot(oc, oc) + r * r;
  if (h < 0.0) return -1.0;
  return -b - sqrt(h);
}

vec3 concrete(vec2 p, float tile) {
  float n = fbm(p * 1.3);
  float fine = vnoise(p * 23.0);
  float speck = step(0.93, h21(floor(p * 61.0)));
  vec3 c = vec3(0.4, 0.385, 0.36) * (0.84 + 0.26 * n) * (0.88 + 0.16 * fine) * (1.0 - 0.3 * speck);
  vec2 g = abs(fract(p / tile + 0.5) - 0.5) * tile;
  float grout = smoothstep(0.0, 0.012, min(g.x, g.y));
  return c * mix(0.5, 1.0, grout);
}
`;

const MARCH = /* glsl */ `
vec3 calcNormal(vec3 p) {
  vec3 n = vec3(0.0);
  for (int i = ZERO; i < 4; i++) {
    vec3 e = 0.5773 * (2.0 * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.0);
    n += e * map(p + e * 0.0015).x;
  }
  return normalize(n);
}

vec2 march(vec3 ro, vec3 rd, float tmax) {
  float t = 0.02;
  float m = -1.0;
  for (int i = ZERO; i < STEPS; i++) {
    vec2 h = map(ro + rd * t);
    if (abs(h.x) < 0.0005 * t) { m = h.y; break; }
    t += h.x * STEPSCALE;
    if (t > tmax) break;
  }
  return vec2(t, m);
}

// Soft shadows with the previous-step correction, which keeps the penumbra
// from banding where a shadow ray skims a surface.
float softShadow(vec3 ro, vec3 rd, float tmax, float k) {
  float res = 1.0;
  float ph = 1e10;
  float t = 0.04;
  for (int i = ZERO; i < SHADOWSTEPS; i++) {
    float h = map(ro + rd * t).x;
    float y = h * h / (2.0 * ph);
    float d = sqrt(max(h * h - y * y, 0.0));
    res = min(res, k * d / max(0.0001, t - y));
    ph = h;
    t += clamp(h * SHADOWSCALE, 0.02, 0.5);
    if (res < 0.002 || t > tmax) break;
  }
  res = clamp(res, 0.0, 1.0);
  return res * res * (3.0 - 2.0 * res);
}

float calcAO(vec3 p, vec3 n) {
  float occ = 0.0, sca = 1.0;
  for (int i = ZERO; i < 5; i++) {
    float h = 0.02 + 0.16 * float(i) / 4.0;
    float d = map(p + h * n).x;
    occ += (h - d) * sca;
    sca *= 0.9;
  }
  return clamp(1.0 - 2.5 * occ, 0.0, 1.0);
}
`;

const MAIN = /* glsl */ `
void main() { fragColor = render(gl_FragCoord.xy); }
`;

// ---------------------------------------------------------------------------
// i / vi: the orb. A single warm light on a dais in the dark, a ring of
// pillars at the edge of its reach, and dust turning in the air.

const ORB = /* glsl */ `
#define STEPS 120
#define STEPSCALE 1.0
#define SHADOWSTEPS 40
#define SHADOWSCALE 1.0

vec3 orbPos() { return vec3(0.0, 1.32 + 0.05 * sin(uT * 0.8), 0.0); }
float orbPower() {
  if (uMode < 0.5) return 0.02 + 8.0 * pow(smoothstep(0.4, 14.5, uL), 1.6);
  return (8.0 + 2.5 * uKick) * (1.0 - smoothstep(2.0, 17.5, uL)) + 0.015;
}
float orbRadius() {
  if (uMode < 0.5) return mix(0.025, 0.15, smoothstep(0.4, 9.0, uL));
  return mix(0.15, 0.04, smoothstep(4.0, 18.0, uL));
}

vec2 map(vec3 p) {
  float d = p.y;
  float m = 1.0;
  float r = length(p.xz);
  float dais = max(r - 1.8, abs(p.y - 0.11) - 0.11);
  dais = min(dais, max(r - 1.25, abs(p.y - 0.28) - 0.06));
  if (dais < d) { d = dais; m = 2.0; }
  const float N = 9.0;
  float a = atan(p.z, p.x);
  float sec = floor(a / (2.0 * PI / N) + 0.5);
  vec2 q = rot(sec * 2.0 * PI / N) * p.xz;
  q.x -= 9.5;
  float hh = 2.4 + 4.8 * h11(sec * 7.13 + 3.0);
  float pil = sdBox(vec3(q.x, p.y - hh * 0.5, q.y), vec3(0.75, hh * 0.5, 0.75));
  if (pil < d) { d = pil; m = 3.0; }
  return vec2(d, m);
}
${MARCH}

vec3 motes(vec3 ro, vec3 rd, float tmax, vec3 L, float I, vec3 lc) {
  vec3 acc = vec3(0.0);
  const float cs = 0.55;
  for (int k = ZERO; k < 18; k++) {
    float t = 0.5 + float(k) * 0.42;
    if (t > tmax) break;
    vec3 drift = vec3(0.04 * uT, 0.07 * uT, 0.02 * uT);
    vec3 q = ro + rd * t - drift;
    vec3 c = floor(q / cs);
    vec3 h = h33(c + 7.0);
    if (h.z > 0.2) continue;
    vec3 mp = (c + 0.15 + 0.7 * h) * cs + drift;
    mp += 0.06 * vec3(sin(uT * 0.7 + h.x * 6.0), sin(uT * 0.5 + h.y * 6.0), cos(uT * 0.6 + h.z * 6.0));
    vec3 w = mp - ro;
    float tt = dot(w, rd);
    if (tt < 0.2 || tt > tmax) continue;
    float dd = length(w - rd * tt);
    float size = (0.0045 + 0.004 * h.x) * (1.0 + tt * 0.02);
    float b = smoothstep(size * 3.0, size * 0.3, dd);
    vec3 dl = mp - L;
    float lit = I / (dot(dl, dl) + 0.25);
    acc += lc * b * lit * (0.5 + 0.5 * sin(uT * 2.0 + h.y * 40.0)) * smoothstep(0.3, 1.6, tt);
  }
  return acc * 0.8;
}

vec4 render(vec2 frag) {
  vec3 ro, rd;
  cameraRay(frag, ro, rd);
  vec3 L = orbPos();
  float I = orbPower();
  float R = orbRadius();
  vec3 lc = vec3(1.0, 0.6, 0.3);
  vec2 hit = march(ro, rd, 70.0);
  float t = hit.x;
  vec3 col = vec3(0.0);
  if (hit.y > 0.0) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    vec3 alb;
    float spec, shin;
    if (hit.y < 1.5) {
      alb = concrete(p.xz, 1.6);
      spec = 0.35; shin = 60.0;
    } else if (hit.y < 2.5) {
      alb = vec3(0.16, 0.155, 0.15) * (0.85 + 0.3 * fbm(p.xz * 4.0));
      spec = 0.9; shin = 140.0;
    } else {
      vec2 sp = vec2(p.x * 0.7 + p.z * 0.7, p.y);
      alb = concrete(sp + vec2(p.z * 0.3, 0.0), 100.0) * 0.8;
      alb *= 0.9 + 0.1 * step(0.5, fract(p.y * 1.25));
      spec = 0.15; shin = 20.0;
    }
    vec3 ld = L - p;
    float d2 = dot(ld, ld);
    float dist = sqrt(d2);
    ld /= dist;
    float dif = max(dot(n, ld), 0.0);
    float sh = dif > 0.0 ? softShadow(p + n * 0.004, ld, dist - R * 1.5, 14.0) : 0.0;
    float ao = calcAO(p, n);
    vec3 hv = normalize(ld - rd);
    float sp = pow(max(dot(n, hv), 0.0), shin) * spec * (shin + 2.0) / 8.0;
    float fall = I / (d2 + 0.2);
    col = (alb * dif + sp * dif) * lc * fall * sh;
    col += alb * vec3(0.010, 0.013, 0.02) * ao;
    col *= exp(-0.015 * t);
  }
  float ts = sphere(ro, rd, L, R);
  if (ts > 0.0 && ts < t) {
    vec3 n = normalize(ro + rd * ts - L);
    float limb = pow(max(dot(n, -rd), 0.0), 0.6);
    col = (lc * 3.0 + vec3(1.0, 0.92, 0.82) * 6.0 * limb) * (0.4 + I);
    t = ts;
  }
  col += lc * I * 0.011 * scatter(ro, rd, L, min(t, 90.0));
  col += motes(ro, rd, t, L, I, lc);
  return vec4(col, 0.0);
}
`;

// ---------------------------------------------------------------------------
// ii: the colonnade. Sodium lamps hang down a pillared hall; moonlight falls
// through tall windows on one side, and a strip in the floor runs with the beat.

const COLONNADE = /* glsl */ `
#define STEPS 110
#define STEPSCALE 1.0
#define SHADOWSTEPS 40
#define SHADOWSCALE 1.0

const float BAY = 4.0;
const vec3 MOON = vec3(0.79, 0.52, -0.33);

float windowOpen(vec3 p) {
  float qz = mod(p.z, BAY) - BAY * 0.5;
  return sdBox(vec3(0.0, p.y - 3.5, qz), vec3(1.0, 2.4, 0.75));
}

vec2 map(vec3 p) {
  float d = p.y;
  float m = 1.0;
  float ceil = max(6.8 - p.y, abs(p.x) - 6.2);
  if (ceil < d) { d = ceil; m = 2.0; }
  float qz = mod(p.z + BAY * 0.5, BAY) - BAY * 0.5;
  vec3 pp = vec3(abs(p.x) - 2.8, p.y, qz);
  float pil = sdBox(pp - vec3(0.0, 3.3, 0.0), vec3(0.4, 3.3, 0.4));
  pil = min(pil, sdBox(pp - vec3(0.0, 0.2, 0.0), vec3(0.58, 0.2, 0.58)));
  pil = min(pil, sdBox(pp - vec3(0.0, 6.25, 0.0), vec3(0.56, 0.16, 0.56)));
  if (pil < d) { d = pil; m = 3.0; }
  float beam = sdBox(vec3(p.x, p.y - 6.55, qz), vec3(6.2, 0.26, 0.3));
  if (beam < d) { d = beam; m = 3.0; }
  float wall = abs(abs(p.x) - 5.9) - 0.3;
  vec3 wq = p; wq.x = 0.0;
  wall = max(wall, -windowOpen(wq));
  if (wall < d) { d = wall; m = 4.0; }
  vec3 lp = vec3(p.x, p.y - 4.7, mod(p.z, BAY) - BAY * 0.5);
  float lamp = length(lp) - 0.15;
  if (lamp < d) { d = lamp; m = 5.0; }
  float wire = max(length(lp.xz) - 0.008, abs(lp.y - 1.0) - 0.85);
  if (wire < d) { d = wire; m = 3.0; }
  return vec2(d, m);
}
${MARCH}

// Moonlight reaches a point if the line to the moon passes a window in the
// right-hand wall, tested analytically so the shafts in the air stay cheap.
float moonVis(vec3 s) {
  float tw = (5.75 - s.x) / MOON.x;
  if (tw < 0.0) return 0.0;
  vec3 w = s + MOON * tw;
  float qz = mod(w.z, BAY) - BAY * 0.5;
  float open = smoothstep(0.06, -0.06, max(abs(qz) - 0.72, abs(w.y - 3.5) - 2.35));
  float tp = (2.8 - s.x) / MOON.x;
  if (tp > 0.0) {
    vec3 c = s + MOON * tp;
    float pz = mod(c.z + BAY * 0.5, BAY) - BAY * 0.5;
    open *= smoothstep(0.38, 0.46, abs(pz));
  }
  return open;
}

vec3 lampCol() { return vec3(1.0, 0.5, 0.16); }

vec4 render(vec2 frag) {
  vec3 ro, rd;
  cameraRay(frag, ro, rd);
  vec2 hit = march(ro, rd, 90.0);
  float t = hit.x;
  vec3 lc = lampCol();
  vec3 mc = vec3(0.42, 0.56, 0.95);
  vec3 col = vec3(0.004, 0.006, 0.014);
  float alpha = 0.0;
  if (hit.y > 0.0) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    vec3 alb;
    float spec = 0.2, shin = 30.0;
    vec3 emit = vec3(0.0);
    if (hit.y < 1.5) {
      alb = concrete(p.xz, 2.0);
      spec = 0.55; shin = 90.0;
      float seg = floor(p.z / BAY);
      float inStrip = step(abs(p.x), 0.05) * step(abs(mod(p.z, BAY) - BAY * 0.5), 1.55);
      float chase = step(abs(mod(seg - floor(uBeat), 8.0)), 0.5);
      emit = lc * inStrip * (0.25 + 9.0 * chase * uKick);
      alb *= 1.0 - inStrip * 0.8;
    } else if (hit.y < 2.5) {
      alb = vec3(0.08);
    } else if (hit.y < 3.5) {
      vec2 sp = abs(n.x) > 0.5 ? p.zy : p.xy;
      alb = concrete(sp + 13.0, 100.0) * 0.9;
    } else if (hit.y < 4.5) {
      alb = concrete(p.zy * 0.7, 100.0) * 0.6;
    } else {
      emit = lc * (30.0 + 14.0 * uKick);
      alb = vec3(0.0);
    }
    float ao = calcAO(p, n);
    // Three nearest lamps; only the nearest casts a shadow.
    float z0 = BAY * floor(p.z / BAY) + BAY * 0.5;
    for (int k = ZERO; k < 3; k++) {
      vec3 L = vec3(0.0, 4.7, z0 + float(k - 1) * BAY);
      vec3 ld = L - p;
      float d2 = dot(ld, ld);
      float dist = sqrt(d2);
      ld /= dist;
      float dif = max(dot(n, ld), 0.0);
      if (dif <= 0.0) continue;
      float sh = k == 1 ? softShadow(p + n * 0.004, ld, dist - 0.45, 10.0) : 0.8 * ao;
      vec3 hv = normalize(ld - rd);
      float sp = pow(max(dot(n, hv), 0.0), shin) * spec * (shin + 2.0) / 8.0;
      col += (alb + sp) * dif * lc * (3.6 + 0.9 * uKick) / (d2 + 0.4) * sh;
    }
    // Moonlight.
    float mdif = max(dot(n, MOON), 0.0);
    if (mdif > 0.0) {
      float msh = p.x > 6.2 ? 1.0 : softShadow(p + n * 0.004, MOON, max(0.1, (6.3 - p.x) / MOON.x), 16.0);
      vec3 hv = normalize(MOON - rd);
      float sp = pow(max(dot(n, hv), 0.0), shin) * spec * (shin + 2.0) / 8.0;
      col += (alb + sp) * mdif * mc * 0.7 * msh;
    }
    col += alb * vec3(0.012, 0.014, 0.022) * ao;
    col += emit;
    col *= exp(-0.012 * t);
  } else {
    // Out through a window: a night sky.
    float m = max(dot(rd, MOON), 0.0);
    col = vec3(0.01, 0.016, 0.04) + mc * (0.4 * pow(m, 30.0) + 4.0 * smoothstep(0.9995, 0.9997, m));
    t = 120.0;
  }
  // Lamp halos down the hall.
  float zc = BAY * floor(ro.z / BAY) + BAY * 0.5;
  for (int k = ZERO; k < 12; k++) {
    vec3 L = vec3(0.0, 4.7, zc + float(k - 1) * BAY);
    col += lc * 0.016 * scatter(ro, rd, L, min(t, 100.0));
  }
  // Moon shafts: haze lit wherever a window sees the moon.
  float tm = min(t, 36.0);
  float shaft = 0.0;
  float jitter = h21(frag + fract(uT) * 71.0);
  for (int i = ZERO; i < 28; i++) {
    float s = (float(i) + jitter) / 28.0 * tm;
    vec3 q = ro + rd * s;
    shaft += moonVis(q) * step(q.y, 6.6) * step(abs(q.x), 5.6);
  }
  float phase = 0.6 + 0.8 * pow(max(dot(rd, MOON), 0.0), 3.0);
  col += mc * shaft / 28.0 * tm * 0.03 * phase;
  return vec4(col, alpha);
}
`;

// ---------------------------------------------------------------------------
// iii: the engine. A floor of steel pistons over a molten glow, rolling in
// slow waves; on every kick a scatter of them fires.

const ENGINE = /* glsl */ `
#define STEPS 150
#define STEPSCALE 0.8
#define SHADOWSTEPS 48
#define SHADOWSCALE 0.7

const vec3 KEY = vec3(-0.5, 0.72, 0.48);

float pistonFire(vec2 c) {
  float r = h21(c * 1.37 + floor(uBeat) * vec2(17.13, 9.71));
  return step(0.965, r);
}
float H(vec2 c) {
  float w = 0.45 * sin(c.x * 0.31 + uL * 0.8) * cos(c.y * 0.23 - uL * 0.55);
  w += 0.25 * sin((c.x + c.y) * 0.17 - uL * 1.3);
  return w + pistonFire(c) * uKick * 1.5;
}
float pillar(vec3 p, vec2 c) {
  float h = H(c);
  vec3 q = vec3(p.x - c.x - 0.5, p.y, p.z - c.y - 0.5);
  return sdRoundBox(q - vec3(0.0, (h - 7.0) * 0.5, 0.0), vec3(0.44, (h + 7.0) * 0.5, 0.44), 0.035);
}
vec2 map(vec3 p) {
  float floorD = p.y + 6.0;
  if (p.y > 2.4) return vec2(min(p.y - 2.3, floorD), 3.0);
  // Every pillar's height differs, so check the whole neighbourhood and never
  // step further than the next ring of cells.
  vec2 c = floor(p.xz);
  float d = 1.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) d = min(d, pillar(p, c + vec2(float(i), float(j))));
  if (floorD < d) return vec2(floorD, 2.0);
  return vec2(d, 1.0);
}
${MARCH}

vec4 render(vec2 frag) {
  vec3 ro, rd;
  cameraRay(frag, ro, rd);
  // Start the march at the top of the field.
  float t0 = 0.0;
  if (ro.y > 2.4 && rd.y < 0.0) t0 = (ro.y - 2.4) / -rd.y;
  vec2 hit = march(ro + rd * t0, rd, 80.0);
  float t = hit.x + t0;
  vec3 glow = vec3(1.0, 0.42, 0.1);
  vec3 kc = vec3(0.72, 0.82, 1.0);
  vec3 fogc = vec3(0.018, 0.022, 0.03);
  vec3 col = fogc;
  if (hit.y > 0.0 && t < 80.0) {
    vec3 p = ro + rd * t;
    if (hit.y < 1.5) {
      vec3 n = calcNormal(p);
      vec2 c = floor(p.xz - n.xz * 0.02);
      float fire = pistonFire(c) * uKick;
      float rust = fbm(p.xz * 3.0 + p.y * 2.0);
      vec3 alb = vec3(0.15, 0.16, 0.18) * (0.8 + 0.3 * rust);
      float dif = max(dot(n, KEY), 0.0);
      float sh = dif > 0.0 ? softShadow(p + n * 0.01, KEY, 12.0, 24.0) : 0.0;
      float ao = calcAO(p, n);
      vec3 hv = normalize(KEY - rd);
      float sp = pow(max(dot(n, hv), 0.0), 80.0) * 2.4;
      col = (alb * dif + sp * dif) * kc * 0.65 * sh;
      // Glow from the furnace below, stronger the deeper the face.
      float depth = exp(-max(p.y + 6.0, 0.0) * 0.42);
      float side = clamp(1.0 - abs(n.y), 0.0, 1.0) + max(-n.y, 0.0);
      col += alb * glow * 2.6 * depth * side;
      col += alb * vec3(0.02, 0.024, 0.03) * ao;
      // Fired pistons light up across the top.
      float top = smoothstep(0.7, 0.95, n.y);
      vec2 q = abs(p.xz - c - 0.5);
      float edge = 0.44 - max(q.x, q.y);
      float ring = smoothstep(0.075, 0.045, edge) * smoothstep(0.0, 0.02, edge);
      col += glow * top * fire * (ring * 9.0 + 0.5);
      col += glow * 0.35 * fire * (1.0 - top) * smoothstep(-0.4, 0.0, p.y - H(c) + 0.4);
    } else {
      float molten = fbm(p.xz * 0.45 + vec2(uL * 0.05, -uL * 0.03));
      col = glow * (0.6 + 1.2 * molten * molten) * 2.0;
    }
    col = mix(fogc, col, exp(-0.035 * t));
  }
  return vec4(col, 0.0);
}
`;

// ---------------------------------------------------------------------------
// iv / v: the monolith. A black slab on a salt plain at dawn; in the climax
// it parts into slices that twist into a spiral on every clap.

const MONOLITH = /* glsl */ `
#define STEPS 140
#define STEPSCALE 0.9
#define SHADOWSTEPS 64
#define SHADOWSCALE 1.0

const float SLICES = 12.0;
const float SLICE_H = 0.75;

float sliceGap() { return uMode < 0.5 ? 0.0 : 0.36 * min(uClaps, 8.0) / 8.0; }
float twist() { return uMode < 0.5 ? 0.0 : 0.17 * max(uClaps - 8.0, 0.0); }

float sliceD(vec3 p, float i) {
  float g = sliceGap();
  float y0 = uLift + i * (SLICE_H + g) + SLICE_H * 0.5;
  float open = min(uClaps, 8.0) / 8.0;
  float a = twist() * (i / (SLICES - 1.0)) + 0.12 * (h11(i * 1.7) - 0.5) * open + uL * 0.05 * open;
  vec2 off = (vec2(h11(i * 3.1), h11(i * 5.7)) - 0.5) * 0.45 * open;
  vec3 q = p - vec3(off.x, y0, off.y);
  q.xz = rot(a) * q.xz;
  return sdBox(q, vec3(1.0, SLICE_H * 0.5, 0.28)) - 0.006;
}

vec2 map(vec3 p) {
  float d = p.y;
  float m = 1.0;
  float mono;
  if (uMode < 0.5) {
    mono = sdBox(p - vec3(0.0, 4.5, 0.0), vec3(1.0, 4.5, 0.28)) - 0.006;
  } else {
    float top = uLift + SLICES * (SLICE_H + sliceGap());
    float bound = max(length(p.xz) - 1.6, max(uLift - 0.2 - p.y, p.y - top - 0.2));
    if (bound > 0.4) mono = bound;
    else {
      float stepH = SLICE_H + sliceGap();
      float i = clamp(floor((p.y - uLift) / stepH), 0.0, SLICES - 1.0);
      mono = sliceD(p, i);
      mono = min(mono, sliceD(p, max(i - 1.0, 0.0)));
      mono = min(mono, sliceD(p, min(i + 1.0, SLICES - 1.0)));
    }
  }
  if (mono < d) { d = mono; m = 2.0; }
  return vec2(d, m);
}
${MARCH}

vec3 sunLight() {
  float e = uSun.y;
  return vec3(1.0, 0.58, 0.32) * 3.4 * smoothstep(-0.015, 0.05, e) * mix(0.7, 1.0, smoothstep(0.05, 0.2, e));
}

vec3 skyCol(vec3 rd, float disk) {
  float e = uSun.y;
  float day = smoothstep(-0.06, 0.25, e);
  vec3 zen = mix(vec3(0.018, 0.04, 0.13), vec3(0.08, 0.17, 0.4), day);
  vec3 hor = mix(vec3(0.42, 0.15, 0.08), vec3(0.85, 0.45, 0.24), smoothstep(0.0, 0.18, e));
  float y = max(rd.y, 0.0);
  vec3 col = mix(hor, zen, pow(y, 0.3));
  float sd = max(dot(rd, uSun), 0.0);
  col += vec3(1.0, 0.5, 0.22) * pow(sd, 5.0) * 0.7 * (1.0 - y);
  col += vec3(1.0, 0.68, 0.4) * pow(sd, 90.0) * 2.0;
  col += vec3(1.0, 0.86, 0.62) * smoothstep(0.99955, 0.99975, sd) * 60.0 * smoothstep(-0.002, 0.004, rd.y) * disk;
  if (rd.y > 0.0) {
    vec2 cp = rd.xz / (rd.y + 0.06) * 0.55 + vec2(uT * 0.006, 0.0);
    float c = smoothstep(0.58, 0.86, fbm(cp * vec2(0.5, 2.4)));
    vec3 cc = hor * 0.75 + vec3(1.0, 0.55, 0.3) * pow(sd, 3.0) * 1.6;
    col = mix(col, cc, c * 0.55 * smoothstep(0.0, 0.12, rd.y));
  }
  return col;
}

vec4 render(vec2 frag) {
  vec3 ro, rd;
  cameraRay(frag, ro, rd);
  vec2 hit = march(ro, rd, 260.0);
  float t = hit.x;
  vec3 sl = sunLight();
  vec3 col;
  float alpha = 0.0;
  vec3 sky = skyCol(rd, 1.0);
  if (hit.y > 0.0) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    float dif = max(dot(n, uSun), 0.0);
    float sh = dif > 0.0 ? softShadow(p + n * 0.006, uSun, 80.0, 18.0) : 0.0;
    vec3 amb = skyCol(normalize(n + vec3(0.0, 0.6, 0.0)), 0.0);
    if (hit.y < 1.5) {
      float ripple = 0.5 + 0.5 * sin(p.x * 3.1 + fbm(p.xz * 0.4) * 6.0);
      vec3 alb = vec3(0.46, 0.4, 0.34) * (0.8 + 0.3 * fbm(p.xz * 0.6)) * (0.94 + 0.06 * ripple);
      alb *= 0.9 + 0.1 * vnoise(p.xz * 30.0);
      float ao = calcAO(p, n);
      col = alb * (sl * dif * sh + amb * 0.22 * ao);
    } else {
      vec3 alb = vec3(0.035, 0.034, 0.036);
      float ao = calcAO(p, n);
      vec3 r = reflect(rd, n);
      float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
      vec3 refl = r.y > 0.0 ? skyCol(r, 0.0) : vec3(0.46, 0.4, 0.34) * 0.3 * (sl * max(uSun.y, 0.0) + amb * 0.3);
      float rsh = softShadow(p + n * 0.006, r, 20.0, 8.0);
      vec3 hv = normalize(uSun - rd);
      float sp = pow(max(dot(n, hv), 0.0), 220.0) * 4.0;
      col = alb * (sl * dif * sh + amb * 0.3 * ao) + refl * fres * mix(0.35, 1.0, rsh) * 0.45 + sl * sp * dif * sh;
    }
    float fog = 1.0 - exp(-t * 0.0055);
    vec3 haze = mix(skyCol(normalize(vec3(rd.x, 0.02, rd.z)), 0.0), sky, 0.3);
    col = mix(col, haze, fog);
  } else {
    col = sky;
    float sd = max(dot(rd, uSun), 0.0);
    alpha = pow(sd, 40.0) * 2.4;
  }
  return vec4(col, alpha);
}
`;

export const SCENES: Record<Program, string> = {
  orb: PRELUDE + ORB + MAIN,
  colonnade: PRELUDE + COLONNADE + MAIN,
  engine: PRELUDE + ENGINE + MAIN,
  monolith: PRELUDE + MONOLITH + MAIN,
};

// ---------------------------------------------------------------------------
// Post: bloom by a down-and-up mip chain, then the composite.

const POST_HEAD = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexel;
out vec4 fragColor;
`;

export const PREFILTER = /* glsl */ `${POST_HEAD}
uniform vec2 uOut;
uniform float uThreshold;
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec3 c = texture(uTex, uv + uTexel * vec2(-0.5, -0.5)).rgb;
  c += texture(uTex, uv + uTexel * vec2(0.5, -0.5)).rgb;
  c += texture(uTex, uv + uTexel * vec2(-0.5, 0.5)).rgb;
  c += texture(uTex, uv + uTexel * vec2(0.5, 0.5)).rgb;
  c *= 0.25;
  float b = max(c.r, max(c.g, c.b));
  float soft = clamp(b - uThreshold + 0.5, 0.0, 1.0);
  soft = soft * soft * 0.5;
  float contrib = max(soft, b - uThreshold) / max(b, 1e-4);
  fragColor = vec4(min(c * contrib, vec3(60.0)), 1.0);
}
`;

export const DOWNSAMPLE = /* glsl */ `${POST_HEAD}
uniform vec2 uOut;
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 t = uTexel;
  vec3 a = texture(uTex, uv + t * vec2(-2.0, 2.0)).rgb;
  vec3 b = texture(uTex, uv + t * vec2(0.0, 2.0)).rgb;
  vec3 c = texture(uTex, uv + t * vec2(2.0, 2.0)).rgb;
  vec3 d = texture(uTex, uv + t * vec2(-2.0, 0.0)).rgb;
  vec3 e = texture(uTex, uv).rgb;
  vec3 f = texture(uTex, uv + t * vec2(2.0, 0.0)).rgb;
  vec3 g = texture(uTex, uv + t * vec2(-2.0, -2.0)).rgb;
  vec3 h = texture(uTex, uv + t * vec2(0.0, -2.0)).rgb;
  vec3 i = texture(uTex, uv + t * vec2(2.0, -2.0)).rgb;
  vec3 j = texture(uTex, uv + t * vec2(-1.0, 1.0)).rgb;
  vec3 k = texture(uTex, uv + t * vec2(1.0, 1.0)).rgb;
  vec3 l = texture(uTex, uv + t * vec2(-1.0, -1.0)).rgb;
  vec3 m = texture(uTex, uv + t * vec2(1.0, -1.0)).rgb;
  vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  fragColor = vec4(col, 1.0);
}
`;

export const UPSAMPLE = /* glsl */ `${POST_HEAD}
uniform vec2 uOut;
uniform float uRadius;
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 t = uTexel * uRadius;
  vec3 c = texture(uTex, uv + t * vec2(-1.0, -1.0)).rgb;
  c += texture(uTex, uv + t * vec2(0.0, -1.0)).rgb * 2.0;
  c += texture(uTex, uv + t * vec2(1.0, -1.0)).rgb;
  c += texture(uTex, uv + t * vec2(-1.0, 0.0)).rgb * 2.0;
  c += texture(uTex, uv).rgb * 4.0;
  c += texture(uTex, uv + t * vec2(1.0, 0.0)).rgb * 2.0;
  c += texture(uTex, uv + t * vec2(-1.0, 1.0)).rgb;
  c += texture(uTex, uv + t * vec2(0.0, 1.0)).rgb * 2.0;
  c += texture(uTex, uv + t * vec2(1.0, 1.0)).rgb;
  fragColor = vec4(c / 16.0, 1.0);
}
`;

export const COMPOSITE = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uOut;
uniform float uTime;
uniform float uExposure;
uniform float uBloomAmt;
uniform float uFade;
uniform float uFlash;
uniform vec2 uSunUV;
uniform float uRays;
uniform vec3 uRayCol;
uniform float uPacked;
out vec4 fragColor;

vec3 unpack(vec3 c) { return uPacked > 0.5 ? c / max(1.0 - c, 1e-3) : c; }

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec3 c = unpack(texture(uScene, uv).rgb);
  c += unpack(texture(uBloom, uv).rgb) * uBloomAmt;
  if (uRays > 0.0) {
    vec2 delta = (uv - uSunUV) * (0.92 / 56.0);
    vec2 sp = uv;
    float illum = 1.0;
    float acc = 0.0;
    float j = hash(gl_FragCoord.xy + uTime);
    sp -= delta * j;
    for (int i = 0; i < 56; i++) {
      sp -= delta;
      acc += texture(uScene, sp).a * illum;
      illum *= 0.962;
    }
    c += uRayCol * (acc / 56.0) * uRays;
  }
  c *= uExposure;
  c = aces(c);
  // A cool lift in the shadows and a warm push in the highlights.
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += vec3(-0.004, 0.002, 0.012) * (1.0 - lum) - vec3(-0.01, 0.0, 0.015) * lum * lum;
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  vec2 v = uv - 0.5;
  v.x *= uOut.x / uOut.y;
  c *= 1.0 - 0.32 * pow(clamp(length(v) * 1.05, 0.0, 1.0), 2.4);
  float g = hash(gl_FragCoord.xy + fract(uTime * 13.7) * 1000.0) - 0.5;
  c += g * 0.045 * (0.35 + 0.65 * (1.0 - lum));
  c = mix(c, vec3(0.0), uFade);
  c = mix(c, vec3(1.0, 0.97, 0.92), uFlash);
  fragColor = vec4(c, 1.0);
}
`;
