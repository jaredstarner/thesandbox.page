// GLSL for the burning sheet (a combustion field), the air in front of it
// (stable fluids carrying heat and soot), and the final picture.
//
// Sheet state, one texel per patch of paper (y up):
//   r  temperature (0 room, about 0.55 ignition, 1.6 flaming)
//   g  fuel left in the paper's volatiles (1 fresh, 0 spent)
//   b  char (0 white, 1 black)
//   a  integrity (1 whole, below about 0.5 a hole)
// Dye in the air: r heat, g soot.

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const TUNING = {
  cond: 1.1,
  qburn: 5.2,
  qsmoulder: 1.4,
  spread: 1.35,
  flame: 0.5,
  loss: 2.9,
  blowcool: 9.0,
  burn: 1.5,
  char: 1.6,
  crumbleSm: 1.1,
  crumble: 0.13,
  emitT: 26.0,
  emitS: 2.4,
  emitSm: 0.5,
};

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 o;
`;

const NOISE = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 u = fract(p);
  u = u * u * (3.0 - 2.0 * u);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.7);
    a *= 0.5;
  }
  return s;
}
`;

const SHEET_COMMON = `
bool outside(vec2 uv) { return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))); }
float flaming(vec4 s, float ign) {
  return smoothstep(ign, ign + 0.25, s.r) * smoothstep(0.0, 0.08, s.g) * step(0.45, s.a);
}
float smouldering(vec4 s) {
  return smoothstep(0.32, 0.6, s.r) * (1.0 - smoothstep(0.1, 0.2, s.g)) * step(0.45, s.a);
}
`;

export const SHEET_INIT = `${HEAD}
void main() { o = vec4(0.0, 1.0, 0.0, 1.0); }`;

export function sheetStep(t = TUNING) {
  return `${HEAD}
uniform sampler2D uState;
uniform sampler2D uGrain;
uniform sampler2D uDom;
uniform sampler2D uDye;
uniform vec2 uTexel;
uniform float uDt;
uniform float uDomLod;
uniform vec4 uRect;
uniform vec4 uMatch;
uniform vec4 uBlow;
uniform float uAspect;
${SHEET_COMMON}
const vec3 KERN[16] = vec3[16](
  vec3(0.0, -1.0, 1.0), vec3(0.0, -2.0, 0.8), vec3(0.0, -3.0, 0.55),
  vec3(-1.0, -1.0, 0.8), vec3(1.0, -1.0, 0.8), vec3(-1.0, -2.0, 0.6), vec3(1.0, -2.0, 0.6),
  vec3(-2.0, -1.0, 0.45), vec3(2.0, -1.0, 0.45),
  vec3(-1.0, 0.0, 0.5), vec3(1.0, 0.0, 0.5), vec3(-2.0, 0.0, 0.3), vec3(2.0, 0.0, 0.3),
  vec3(0.0, 1.0, 0.15), vec3(-1.0, 1.0, 0.1), vec3(1.0, 1.0, 0.1)
);
vec4 cell(vec2 uv) { return outside(uv) ? vec4(0.0, 0.0, 1.0, 0.0) : texture(uState, uv); }
void main() {
  vec4 s = texture(uState, vUv);
  vec4 g = texture(uGrain, vUv);
  float T = s.r, F = s.g, C = s.b, H = s.a;
  if (H < 0.02) {
    o = vec4(T * exp(-6.0 * uDt), 0.0, 1.0, 0.0);
    return;
  }
  vec4 n = cell(vUv + vec2(0.0, uTexel.y));
  vec4 so = cell(vUv - vec2(0.0, uTexel.y));
  vec4 e = cell(vUv + vec2(uTexel.x, 0.0));
  vec4 w = cell(vUv - vec2(uTexel.x, 0.0));
  float edge = clamp((4.0 - step(0.45, n.a) - step(0.45, so.a) - step(0.45, e.a) - step(0.45, w.a)) * 0.5, 0.0, 1.0);

  float ink = textureLod(uDom, vec2(vUv.x, 1.0 - vUv.y), uDomLod).a;
  float absorb = 0.3 + 0.65 * ink;

  vec2 scr = vec2(uRect.x + vUv.x * uRect.z, uRect.y + (1.0 - vUv.y) * uRect.w);
  float flame = texture(uDye, vec2(scr.x, 1.0 - scr.y)).r;

  // Steel jaws: the corner pinched in the clip never catches.
  float ign = 0.55 + (g.b - 0.5) * 0.14 - edge * 0.18 + g.a * 3.0;
  // Char smoulders on along thin creeping lines through the fibre, not everywhere at once.
  float vein = 1.0 - smoothstep(0.0, 0.07, abs(g.r - 0.5));
  float b = flaming(s, ign);
  float spread = 0.0;
  for (int i = 0; i < 16; i++) {
    vec3 k = KERN[i];
    spread += k.z * flaming(cell(vUv + k.xy * uTexel), ign);
  }
  float lap = n.r + so.r + e.r + w.r - 4.0 * T;

  vec2 dm = (vUv - uMatch.xy) * vec2(uAspect, 1.0);
  float match = uMatch.w * exp(-dot(dm, dm) / (uMatch.z * uMatch.z));
  vec2 db = (vUv - uBlow.xy) * vec2(uAspect, 1.0);
  float blow = uBlow.w * exp(-dot(db, db) / (uBlow.z * uBlow.z));
  float sm = smouldering(s);

  float dT = ${f(t.cond)} * lap
    + ${f(t.qburn)} * b
    + ${f(t.qsmoulder)} * sm * vein * (1.0 + 1.5 * blow)
    + ${f(t.spread)} * spread * (0.55 + absorb)
    + ${f(t.flame)} * flame * (0.35 + absorb)
    + match * (0.5 + absorb)
    - ${f(t.loss)} * T
    - ${f(t.blowcool)} * blow * b * T;
  T = max(T + dT * uDt, 0.0);
  F = max(F - ${f(t.burn)} * b * uDt, 0.0);
  C = min(1.0, C + ${f(t.char)} * smoothstep(0.22, min(ign, 0.6) + 0.05, T) * uDt + b * 4.0 * uDt);
  // The scrap in the clip browns and blackens at its torn edge.
  C = min(1.0, C + g.a * edge * 1.5 * uDt);
  H = max(0.0, H - (${f(t.crumbleSm)} * sm * vein * (0.4 + g.g) * (1.0 + blow)
    + ${f(t.crumble)} * step(F, 0.05) * (0.15 + g.g)) * uDt * (1.0 - g.a));
  o = vec4(T, F, C, H);
}`;
}

/** Low-resolution summary of the sheet for the page script: hole, flaming, char, smoulder. */
export const PROBE = `${HEAD}
uniform sampler2D uState;
uniform vec2 uTexel;
${SHEET_COMMON}
void main() {
  vec4 acc = vec4(0.0);
  for (int j = 0; j < 2; j++) {
    for (int i = 0; i < 2; i++) {
      vec4 s = texture(uState, vUv + (vec2(float(i), float(j)) - 0.5) * uTexel);
      acc += vec4(1.0 - smoothstep(0.4, 0.6, s.a), flaming(s, 0.55), s.b, smouldering(s));
    }
  }
  o = acc * 0.25;
}`;

// ---- Air: stable fluids on a coarse grid, velocity in grid texels per second.

export const ADVECT = `${HEAD}
uniform sampler2D uVel;
uniform sampler2D uSrc;
uniform vec2 uVelTexel;
uniform float uDt;
uniform vec4 uDecay;
void main() {
  vec2 coord = vUv - uDt * texture(uVel, vUv).xy * uVelTexel;
  o = texture(uSrc, coord) * uDecay;
}`;

export const CURL = `${HEAD}
uniform sampler2D uVel;
uniform vec2 uTexel;
void main() {
  float l = texture(uVel, vUv - vec2(uTexel.x, 0.0)).y;
  float r = texture(uVel, vUv + vec2(uTexel.x, 0.0)).y;
  float t = texture(uVel, vUv + vec2(0.0, uTexel.y)).x;
  float b = texture(uVel, vUv - vec2(0.0, uTexel.y)).x;
  o = vec4(0.5 * (r - l - t + b), 0.0, 0.0, 1.0);
}`;

export const FORCES = `${HEAD}
uniform sampler2D uVel;
uniform sampler2D uCurl;
uniform sampler2D uDye;
uniform vec2 uTexel;
uniform float uDt;
uniform float uTime;
uniform float uAspect;
uniform vec4 uBlow;
uniform vec2 uBlowDir;
${NOISE}
void main() {
  float l = texture(uCurl, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uCurl, vUv + vec2(uTexel.x, 0.0)).x;
  float t = texture(uCurl, vUv + vec2(0.0, uTexel.y)).x;
  float b = texture(uCurl, vUv - vec2(0.0, uTexel.y)).x;
  float c = texture(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(t) - abs(b), abs(r) - abs(l));
  force /= length(force) + 1e-4;
  force *= 26.0 * c;
  force.y *= -1.0;
  vec2 vel = texture(uVel, vUv).xy + force * uDt;

  vec4 d = texture(uDye, vUv);
  float heat = d.r;
  vel.y += uDt * (210.0 * heat - 18.0 * d.g);
  // Flicker: hot air wanders sideways on a field that drifts up with it.
  vec2 q = vUv * vec2(uAspect, 1.0) * 9.0 - vec2(0.0, uTime * 2.2);
  float nx = vnoise(q + vec2(uTime * 0.7, 0.0)) - 0.5;
  vel.x += uDt * 520.0 * nx * min(heat, 1.5);

  vec2 dp = (vUv - uBlow.xy) * vec2(uAspect, 1.0);
  float gb = exp(-dot(dp, dp) / (uBlow.z * uBlow.z));
  vec2 radial = dp / (length(dp) + 1e-3);
  vel += uDt * uBlow.w * gb * (radial * 0.5 + uBlowDir);

  vel *= exp(-0.6 * uDt);
  o = vec4(clamp(vel, vec2(-900.0), vec2(900.0)), 0.0, 1.0);
}`;

export function source(t = TUNING) {
  return `${HEAD}
uniform sampler2D uDye;
uniform sampler2D uState;
uniform vec2 uStateTexel;
uniform vec4 uRect;
uniform float uDt;
uniform float uAspect;
uniform vec4 uMatch;
uniform float uPuff;
${SHEET_COMMON}
void main() {
  vec4 d = texture(uDye, vUv);
  vec2 scr = vec2(vUv.x, 1.0 - vUv.y);
  vec2 su = vec2((scr.x - uRect.x) / uRect.z, 1.0 - (scr.y - uRect.y) / uRect.w);
  float b = 0.0;
  float sm = 0.0;
  if (!outside(su)) {
    for (int j = 0; j < 2; j++) {
      for (int i = 0; i < 2; i++) {
        vec4 s = texture(uState, su + (vec2(float(i), float(j)) - 0.5) * uStateTexel);
        b += flaming(s, 0.55);
        sm += smouldering(s);
      }
    }
    b *= 0.25;
    sm *= 0.25;
  }
  d.r += uDt * (${f(t.emitT)} * b + 1.2 * sm);
  d.g += uDt * (${f(t.emitS)} * b + ${f(t.emitSm)} * sm);
  vec2 dm = (vUv - uMatch.xy) * vec2(uAspect, 1.0);
  float gm = exp(-dot(dm, dm) / (uMatch.z * uMatch.z));
  d.r += uDt * uMatch.w * gm;
  d.g += uDt * (uMatch.w * 0.05 + uPuff) * gm;
  d.r = min(d.r, 4.0);
  d.g = min(d.g, 6.0);
  o = d;
}`;
}

export const DIVERGENCE = `${HEAD}
uniform sampler2D uVel;
uniform vec2 uTexel;
void main() {
  float l = texture(uVel, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uVel, vUv + vec2(uTexel.x, 0.0)).x;
  float t = texture(uVel, vUv + vec2(0.0, uTexel.y)).y;
  float b = texture(uVel, vUv - vec2(0.0, uTexel.y)).y;
  o = vec4(0.5 * (r - l + t - b), 0.0, 0.0, 1.0);
}`;

export const SCALE = `${HEAD}
uniform sampler2D uSrc;
uniform float uK;
void main() { o = texture(uSrc, vUv) * uK; }`;

export const JACOBI = `${HEAD}
uniform sampler2D uP;
uniform sampler2D uDiv;
uniform vec2 uTexel;
void main() {
  float l = texture(uP, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uP, vUv + vec2(uTexel.x, 0.0)).x;
  float t = texture(uP, vUv + vec2(0.0, uTexel.y)).x;
  float b = texture(uP, vUv - vec2(0.0, uTexel.y)).x;
  float div = texture(uDiv, vUv).x;
  o = vec4((l + r + t + b - div) * 0.25, 0.0, 0.0, 1.0);
}`;

export const GRADIENT = `${HEAD}
uniform sampler2D uP;
uniform sampler2D uVel;
uniform vec2 uTexel;
void main() {
  float l = texture(uP, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uP, vUv + vec2(uTexel.x, 0.0)).x;
  float t = texture(uP, vUv + vec2(0.0, uTexel.y)).x;
  float b = texture(uP, vUv - vec2(0.0, uTexel.y)).x;
  vec2 vel = texture(uVel, vUv).xy - 0.5 * vec2(r - l, t - b);
  o = vec4(vel, 0.0, 1.0);
}`;

// ---- Light: flames, embers, and the glow they throw.

const EMIT = `
vec3 flameRamp(float t) {
  vec3 c = mix(vec3(0.0), vec3(0.55, 0.05, 0.0), smoothstep(0.12, 0.45, t));
  c = mix(c, vec3(1.6, 0.42, 0.04), smoothstep(0.4, 0.9, t));
  c = mix(c, vec3(2.4, 1.2, 0.28), smoothstep(0.85, 1.6, t));
  c = mix(c, vec3(3.0, 2.3, 1.1), smoothstep(1.6, 3.0, t));
  return c;
}
vec3 emberRamp(float t) {
  vec3 c = mix(vec3(0.0), vec3(0.32, 0.02, 0.0), smoothstep(0.4, 0.56, t));
  c = mix(c, vec3(1.4, 0.3, 0.02), smoothstep(0.56, 0.9, t));
  c = mix(c, vec3(1.8, 0.8, 0.18), smoothstep(0.85, 1.6, t));
  return c;
}
vec3 sheetEmission(vec4 s) {
  return emberRamp(s.r) * step(0.4, s.a) * smoothstep(0.15, 0.8, s.b);
}
`;


// Shared by the composite and the snapshot of a falling piece.
const SHADE = `
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 scorch(float c) {
  vec3 m = mix(vec3(1.0), vec3(0.66, 0.46, 0.24), smoothstep(0.0, 0.35, c));
  m = mix(m, vec3(0.24, 0.13, 0.055), smoothstep(0.3, 0.65, c));
  m = mix(m, vec3(0.035, 0.026, 0.022), smoothstep(0.6, 0.95, c));
  return m;
}
vec4 shadeSheet(vec2 su, vec3 glowA, vec3 glowB, vec3 lampCol) {
  vec2 sp = vec2(su.x, 1.0 - su.y) * vec2(600.0, 848.0);
  vec4 s = texture(uState, su);
  float rough = fbm(sp * 0.35) - 0.5;
  float alpha = smoothstep(0.42, 0.58, s.a + rough * 0.18);
  if (alpha > 0.0) {
    // Paper: laid fibres, a little cockle, and the lamp across it.
    float fib = fbm(sp * vec2(0.9, 0.25)) * 0.5 + fbm(sp * 1.7) * 0.5;
    vec3 paper = lin(vec3(0.94, 0.905, 0.84)) * (0.95 + 0.07 * fib);
    vec2 cg = vec2(fbm(sp * 0.008 + 3.1), fbm(sp * 0.008 + 7.7)) - 0.5;
    float cockle = 1.0 + 0.09 * (cg.x - cg.y);
    vec3 base = paper;
    vec4 ink = uHasDom > 0.5 ? texture(uDom, vec2(su.x, 1.0 - su.y), -0.6) : vec4(0.0);
    float inkA = ink.a * (0.86 + 0.18 * vnoise(sp * 0.6));
    base = mix(base, lin(ink.rgb), clamp(inkA, 0.0, 1.0));
    base *= scorch(s.b);
    // Charred ink keeps a faint sheen, the way burnt pages stay legible.
    base += ink.a * smoothstep(0.75, 1.0, s.b) * vec3(0.016, 0.016, 0.019);
    // Char is glossy and crazed; the lamp and the fire pick out its ridges.
    float craze = fbm(sp * 0.16 + 5.0);
    float sheen = pow(clamp((craze - 0.42) * 2.2, 0.0, 1.0), 3.0) * smoothstep(0.7, 1.0, s.b);
    base += sheen * vec3(0.026, 0.025, 0.024);
    // Spent paper turns to grey ash before it falls away.
    float ash = (1.0 - smoothstep(0.0, 0.06, s.g)) * smoothstep(0.64, 0.5, s.a + rough * 0.12);
    base = mix(base, lin(vec3(0.24, 0.235, 0.225)) * (0.6 + 0.7 * fbm(sp * 0.18)), ash * 0.55);
    float lampK = 0.78 + 0.16 * (1.0 - su.x) + 0.1 * su.y;
    vec3 lit = base * (lampCol * lampK * cockle * 0.95 + glowA * 0.42 + glowB * 0.3);
    lit += sheetEmission(s) * (0.55 + 0.8 * vnoise(sp * vec2(0.09, 0.05) + vec2(0.0, uTime * 2.4)));
    return vec4(lit, alpha);
  }
  return vec4(0.0);
}
vec3 grade(vec3 col) {
  vec3 k = vec3(0.75);
  col = mix(col, k + (1.0 - k) * (1.0 - exp(-(col - k) / (1.0 - k))), step(k, col));
  return pow(max(col, 0.0), vec3(1.0 / 2.2));
}
`;

export const EMISSION = `${HEAD}
uniform sampler2D uDye;
uniform sampler2D uState;
uniform vec4 uRect;
${EMIT}
void main() {
  vec3 c = flameRamp(texture(uDye, vUv).r);
  vec2 scr = vec2(vUv.x, 1.0 - vUv.y);
  vec2 su = vec2((scr.x - uRect.x) / uRect.z, 1.0 - (scr.y - uRect.y) / uRect.w);
  if (all(greaterThanEqual(su, vec2(0.0))) && all(lessThanEqual(su, vec2(1.0)))) {
    c += sheetEmission(texture(uState, su));
  }
  o = vec4(c, 1.0);
}`;

export const BLUR = `${HEAD}
uniform sampler2D uSrc;
uniform vec2 uDir;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 0.2270;
  c += texture(uSrc, vUv + uDir * 1.3846).rgb * 0.3162;
  c += texture(uSrc, vUv - uDir * 1.3846).rgb * 0.3162;
  c += texture(uSrc, vUv + uDir * 3.2308).rgb * 0.0703;
  c += texture(uSrc, vUv - uDir * 3.2308).rgb * 0.0703;
  o = vec4(c, 1.0);
}`;

export const COPY = `${HEAD}
uniform sampler2D uSrc;
void main() { o = texture(uSrc, vUv); }`;

export const COMPOSITE = `${HEAD}
uniform sampler2D uState;
uniform sampler2D uDom;
uniform sampler2D uDye;
uniform sampler2D uGlowA;
uniform sampler2D uGlowB;
uniform sampler2D uShadow;
uniform vec4 uRect;
uniform vec2 uRes;
uniform float uScale;
uniform float uTime;
uniform float uHasDom;
uniform float uDpr;
${NOISE}
${EMIT}
${SHADE}
float sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
// The clip and the nail, in sheet pixels from the top centre of the sheet.
vec4 clip(vec2 q) {
  float px = 1.0 / uScale;
  float body = sdBox(q - vec2(0.0, 6.0), vec2(44.0, 13.0), 4.0);
  float wire = min(sdSeg(q, vec2(-28.0, -6.0), vec2(-3.0, -44.0)), sdSeg(q, vec2(28.0, -6.0), vec2(3.0, -44.0))) - 1.4;
  float nail = length(q - vec2(0.0, -46.0)) - 4.2;
  vec4 c = vec4(0.0);
  float aw = 1.0 - smoothstep(-px, px, wire);
  c = mix(c, vec4(vec3(0.16, 0.155, 0.15) * (0.7 + 0.6 * smoothstep(-1.4, 1.4, (q.y + 44.0) * 0.02)), 1.0), aw);
  float an = 1.0 - smoothstep(-px, px, nail);
  float nh = smoothstep(4.0, 0.0, length(q - vec2(-1.5, -47.5)));
  c = mix(c, vec4(vec3(0.05) + nh * 0.1, 1.0), an);
  float ab = 1.0 - smoothstep(-px, px, body);
  float shade = 0.012 + 0.05 * smoothstep(6.0, -8.0, q.y) + 0.08 * smoothstep(1.6, 0.0, abs(q.y + 3.5));
  c = mix(c, vec4(vec3(shade) * vec3(1.0, 0.98, 1.03), 1.0), ab);
  return c;
}
void main() {
  vec2 px = vUv * uRes;
  vec2 cpx = px / uDpr;
  vec2 scr = vec2(vUv.x, 1.0 - vUv.y);
  vec3 glowA = texture(uGlowA, vUv).rgb;
  vec3 glowB = texture(uGlowB, vUv).rgb;

  // Wall: rough dark plaster, a lamp off to the upper left, and the fire's light.
  float plaster = fbm(cpx * 0.012) * 0.6 + fbm(cpx * 0.09) * 0.4;
  vec3 wall = lin(vec3(0.105, 0.088, 0.078)) * (0.75 + 0.5 * plaster);
  float lamp = 0.35 + 0.9 * exp(-pow(length((scr - vec2(0.12, -0.15)) * vec2(uRes.x / uRes.y, 1.0)) * 0.9, 2.0));
  vec3 lampCol = vec3(1.0, 0.92, 0.8);
  vec3 fireOnWall = glowB * 2.0 + glowA * 0.35;

  // Shadow of the sheet on the wall, cast by the lamp.
  vec2 off = vec2(14.0, 18.0) * uScale / uRes;
  vec2 ssu = vec2((scr.x - off.x - uRect.x) / uRect.z, 1.0 - (scr.y - off.y - uRect.y) / uRect.w);
  float shadow = 0.0;
  vec2 shu = (ssu + 0.1) / 1.2;
  if (all(greaterThanEqual(shu, vec2(0.0))) && all(lessThanEqual(shu, vec2(1.0)))) {
    shadow = mix(textureLod(uShadow, shu, 2.5).r, textureLod(uShadow, shu, 4.0).r, 0.5);
  }
  vec3 col = wall * (lampCol * lamp * (1.0 - 0.6 * shadow) + fireOnWall);

  vec2 su = vec2((scr.x - uRect.x) / uRect.z, 1.0 - (scr.y - uRect.y) / uRect.w);
  if (all(greaterThanEqual(su, vec2(0.0))) && all(lessThanEqual(su, vec2(1.0)))) {
    vec4 sh = shadeSheet(su, glowA, glowB, lampCol);
    col = mix(col, sh.rgb, sh.a);
  }

  // The clip, its shadow, and the nail it hangs from.
  vec2 cq = (px - vec2((uRect.x + uRect.z * 0.5) * uRes.x, (1.0 - uRect.y) * uRes.y)) / uScale * vec2(1.0, -1.0);
  vec2 sq = cq - vec2(9.0, 13.0);
  float cshadow = 1.0 - smoothstep(-3.0, 7.0, sdBox(sq - vec2(0.0, 6.0), vec2(44.0, 13.0), 4.0));
  cshadow = max(cshadow, 0.6 * (1.0 - smoothstep(-1.0, 4.0, min(sdSeg(sq, vec2(-28.0, -6.0), vec2(-3.0, -44.0)), sdSeg(sq, vec2(28.0, -6.0), vec2(3.0, -44.0))))));
  col *= 1.0 - cshadow * 0.5;
  vec4 cl = clip(cq);
  col = mix(col, cl.rgb * (lampCol * 0.9 + glowA * 1.2), cl.a);

  // Air: soot first, then the flames through it.
  vec4 d = texture(uDye, vUv);
  float smoke = 1.0 - exp(-d.g * 0.9);
  vec3 smokeCol = lin(vec3(0.085, 0.078, 0.072)) * (0.6 + 0.6 * lamp) + glowA * 0.35;
  col = mix(col, smokeCol, smoke * 0.8);
  col += flameRamp(d.r);
  col += glowA * 0.2;

  // Grade: a soft knee for the fire, a vignette, film grain.
  float v = smoothstep(1.25, 0.35, length((scr - 0.5) * vec2(uRes.x / uRes.y, 1.0) * 0.9));
  col *= 0.55 + 0.45 * v;
  col = grade(col);
  col += (hash12(cpx + fract(uTime) * 91.7) - 0.5) * 0.018;
  o = vec4(col, 1.0);
}`;

// The sheet's silhouette with a clear margin around it, so its blurred mips fade out past the edge.
export const SHADOW = `${HEAD}
uniform sampler2D uState;
void main() {
  vec2 uv = vUv * 1.2 - 0.1;
  float a = 0.0;
  if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)))) a = smoothstep(0.4, 0.6, texture(uState, uv).a);
  o = vec4(a, 0.0, 0.0, 1.0);
}`;

/** A loose piece of the sheet, drawn once into its own texture as it falls away. */
export const SNAPSHOT = `${HEAD}
uniform sampler2D uState;
uniform sampler2D uDom;
uniform sampler2D uGlowA;
uniform sampler2D uGlowB;
uniform sampler2D uMask;
uniform vec4 uRect;
uniform vec4 uBox;
uniform float uTime;
uniform float uHasDom;
${NOISE}
${EMIT}
${SHADE}
void main() {
  vec2 su = uBox.xy + vUv * uBox.zw;
  float m = texture(uMask, su).r;
  vec2 scr = vec2(uRect.x + su.x * uRect.z, uRect.y + (1.0 - su.y) * uRect.w);
  vec2 g = vec2(scr.x, 1.0 - scr.y);
  vec4 c = shadeSheet(su, texture(uGlowA, g).rgb, texture(uGlowB, g).rgb, vec3(1.0, 0.92, 0.8));
  float a = c.a * step(0.25, m);
  o = vec4(grade(c.rgb * 0.8) * a, a);
}`;

/** Lift a loose piece out of the sheet: where the mask is set, the paper is gone. */
export const CUT = `${HEAD}
uniform sampler2D uState;
uniform sampler2D uMask;
void main() {
  vec4 s = texture(uState, vUv);
  o = texture(uMask, vUv).r >= 0.25 ? vec4(s.r, 0.0, 1.0, 0.0) : s;
}`;

export const PIECE_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uCss;
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform float uAngle;
out vec2 vUv;
void main() {
  vec2 corner = aPos;
  vUv = corner * 0.5 + 0.5;
  vec2 p = corner * uHalf;
  float c = cos(uAngle), s = sin(uAngle);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + uCenter;
  vec2 clip = p / uCss * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const PIECE_FS = `${HEAD}
uniform sampler2D uSrc;
uniform float uFade;
void main() {
  // The snapshot's rows run bottom to top in sheet space; flip to screen.
  o = texture(uSrc, vec2(vUv.x, 1.0 - vUv.y)) * uFade;
}`;
