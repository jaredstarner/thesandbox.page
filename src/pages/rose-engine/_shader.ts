// The dial, shaded per pixel. Every groove is an analytic curve, so the surface
// is found by asking which nearby cut lies closest: each cut is a shallow V, and
// the dial's face is whatever the deepest V leaves. Lighting is anisotropic GGX
// with the tool marks running along each groove, then optional translucent
// glass over the metal, absorbing by Beer-Lambert on the way down and back up.

import { DIAL, FLANK } from './_patterns';

const f = (n: number) => n.toFixed(5);

export const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const FRAG = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;

#define PI 3.14159265
#define TAU 6.28318531
#define R_DIAL ${f(DIAL.radius)}
#define R_HOLE ${f(DIAL.hole)}
#define F_IN ${f(DIAL.fieldIn)}
#define F_OUT ${f(DIAL.fieldOut)}
#define RING_IN ${f(DIAL.ringIn)}
#define RING_OUT ${f(DIAL.ringOut)}
#define FLANK ${f(FLANK)}
#define RHO 0.006

uniform vec2 uRes;
uniform vec2 uDial;
uniform float uMmPx;
uniform vec3 uLamp;
uniform vec4 uLoupe;
uniform float uSpin;
uniform vec4 uCutter;
uniform float uCutterOn;
uniform int uSamples;

uniform int uPasses;
uniform vec4 uA[2];
uniform vec4 uB[2];
uniform vec4 uC[2];

uniform vec3 uMetal;
uniform int uCoats;
uniform vec4 uCoat[6];
uniform float uScat[6];
uniform float uFollow;
uniform float uGlassRough;
uniform float uFrit;
uniform vec3 uFritCol;
uniform float uHeat;
uniform float uExposure;

const vec3 LAMP = vec3(1.0, 0.93, 0.84) * 3.4;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 wave(float x, float shape) {
  if (shape < 0.5) return vec2(cos(x), -sin(x));
  if (shape < 1.5) {
    float s = sin(0.5 * x);
    return vec2(1.0 - 2.0 * abs(s), -sign(s) * cos(0.5 * x));
  }
  float c = 1.6 * cos(x);
  if (abs(c) < 1.0) return vec2(c, -1.6 * sin(x));
  return vec2(sign(c), 0.0);
}

// One pass of the cutter: the nearest cut's signed distance, its in-plane normal, and the height it leaves.
vec4 cutPass(int j, vec2 p, float r, float th, vec2 er, vec2 et) {
  vec4 A = uA[j];
  vec4 B = uB[j];
  vec4 C = uC[j];
  float fam = A.x, shape = A.y, lobes = A.z, rock = A.w;
  float pitch = B.x, dphi = B.y, ang = B.z, depth = B.w;
  float start = C.x, cuts = C.y, wk = C.w;
  float done = min(C.z, cuts);
  if (done <= 0.0) return vec4(1.0, 1.0, 0.0, 1e3);
  float full = floor(done);
  float part = done - full;
  float best = 1e3;
  vec2 bn = vec2(1.0, 0.0);
  if (fam < 0.5) {
    float lo = max(floor((r - start - rock) / pitch) - 1.0, 0.0);
    float hi = min(ceil((r - start + rock) / pitch) + 1.0, full);
    float u = fract(-th / TAU);
    for (int k = 0; k < 32; k++) {
      float i = lo + float(k);
      if (i > hi) break;
      if (i == full && u >= part) continue;
      vec2 w = wave(lobes * th + i * dphi, shape);
      float e = r - (start + i * pitch + rock * w.x);
      vec2 g = er - et * (rock * lobes * w.y / max(r, 0.05));
      float gl = length(g);
      float s = e / gl;
      if (abs(s) < abs(best)) { best = s; bn = g / gl; }
    }
  } else if (fam < 1.5) {
    vec2 ex = vec2(cos(ang), sin(ang));
    vec2 ey = vec2(-ex.y, ex.x);
    float qx = dot(p, ex);
    float qy = dot(p, ey);
    float lo = max(floor((qy - start - rock) / pitch) - 1.0, 0.0);
    float hi = min(ceil((qy - start + rock) / pitch) + 1.0, full);
    float u = (qx + F_OUT) / (2.0 * F_OUT);
    for (int k = 0; k < 32; k++) {
      float i = lo + float(k);
      if (i > hi) break;
      if (i == full && u >= part) continue;
      vec2 w = wave(wk * qx + i * dphi, shape);
      float e = qy - (start + i * pitch + rock * w.x);
      vec2 g = ey - ex * (rock * wk * w.y);
      float gl = length(g);
      float s = e / gl;
      if (abs(s) < abs(best)) { best = s; bn = g / gl; }
    }
  } else {
    float da = TAU / cuts;
    float ic = floor(th / da + 0.5);
    float span = min(ceil(rock / F_OUT / da) + 1.0, 30.0);
    float u = (r - F_IN) / (F_OUT - F_IN);
    for (int k = 0; k < 62; k++) {
      float i = ic - span + float(k);
      if (i > ic + span) break;
      float im = mod(i, cuts);
      if (im > full || (im == full && u >= part)) continue;
      vec2 w = wave(wk * (r - F_IN) + im * dphi, shape);
      float d = th - (i * da + rock * w.x / F_OUT);
      d -= TAU * floor((d + PI) / TAU);
      float s = r * d;
      vec2 g = et - er * (r * rock * wk * w.y / F_OUT);
      float gl = length(g);
      s /= gl;
      if (abs(s) < abs(best)) { best = s; bn = g / gl; }
    }
  }
  float z = -depth + FLANK * (sqrt(best * best + RHO * RHO) - RHO);
  return vec4(z, bn, best);
}

struct Surf {
  float z;
  vec3 n;
  vec3 t;
  vec2 rough;
  vec2 gradz;
  float glassy;
  float grain;
};

Surf turned(vec2 et, vec2 er) {
  Surf s;
  s.z = 0.0;
  s.n = vec3(0.0, 0.0, 1.0);
  s.t = vec3(et, 0.0);
  s.rough = vec2(0.035, 0.3);
  s.gradz = vec2(0.0);
  s.glassy = 1.0;
  s.grain = 0.0;
  return s;
}

// A fine V groove ringing the dial at radius rf, as an engraver's filet line.
void filet(inout Surf s, float r, vec2 er, float rf) {
  float d = r - rf;
  float z = -0.018 + 0.5 * abs(d);
  if (z < s.z) {
    s.z = z;
    vec2 g = er * sign(d) * 0.5;
    s.gradz = g;
    s.n = normalize(vec3(-g, 1.0));
    s.rough = vec2(0.03, 0.06);
  }
}

Surf surface(vec2 p) {
  float r = length(p);
  float th = atan(p.y, p.x);
  vec2 er = r > 1e-5 ? p / r : vec2(1.0, 0.0);
  vec2 et = vec2(-er.y, er.x);
  Surf s = turned(et, er);
  if (r < R_HOLE + 0.22) {
    s.n = normalize(vec3(-er * 0.7, 1.0));
    s.rough = vec2(0.05, 0.05);
    s.z = -0.1;
  } else if (r < F_IN) {
    // turned boss
  } else if (r <= F_OUT) {
    float zb = 0.0;
    vec4 best = vec4(1.0, 1.0, 0.0, 1e3);
    for (int j = 0; j < 2; j++) {
      if (j >= uPasses) break;
      vec4 c = cutPass(j, p, r, th, er, et);
      if (c.x < best.x) best = c;
    }
    if (best.x < 0.0) {
      float slope = FLANK * best.w / sqrt(best.w * best.w + RHO * RHO);
      vec2 g = best.yz * slope;
      s.z = best.x;
      s.gradz = g;
      s.n = normalize(vec3(-g, 1.0));
      vec3 t = vec3(-best.z, best.y, 0.0);
      s.t = normalize(t - s.n * dot(s.n, t));
      s.rough = vec2(0.03, 0.11);
    }
  } else if (r < RING_IN) {
    filet(s, r, er, F_OUT + 0.14);
    filet(s, r, er, RING_IN - 0.14);
  } else if (r < RING_OUT) {
    // grained silver for the chapter ring
    s.rough = vec2(0.24, 0.24);
    s.grain = 1.0;
    s.glassy = 0.0;
  } else {
    s.n = normalize(vec3(er * 0.42, 1.0));
    s.t = vec3(et, 0.0);
    s.rough = vec2(0.04, 0.12);
    s.glassy = 0.0;
  }
  if (r > RING_IN - 0.05) s.glassy = 0.0;
  return s;
}

float dAniso(float NoH, float ToH, float BoH, float at, float ab) {
  float d = ToH * ToH / (at * at) + BoH * BoH / (ab * ab) + NoH * NoH;
  return 1.0 / (PI * at * ab * d * d);
}

float visAniso(float at, float ab, float ToV, float BoV, float NoV, float ToL, float BoL, float NoL) {
  float lv = NoL * length(vec3(at * ToV, ab * BoV, NoV));
  float ll = NoV * length(vec3(at * ToL, ab * BoL, NoL));
  return 0.5 / max(lv + ll, 1e-5);
}

vec3 schlick(vec3 f0, float c) {
  return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0);
}

vec3 env(vec3 R, float blur) {
  vec3 c = vec3(0.008, 0.0072, 0.0064) + vec3(0.045, 0.042, 0.038) * smoothstep(-0.1, 1.0, R.z);
  vec3 S1 = normalize(vec3(-0.55, 0.62, 0.56));
  float d1 = acos(clamp(dot(R, S1), -1.0, 1.0));
  // A rough surface spreads the softbox over a wider cone, so each direction sees less of it.
  float spread = mix(1.0, 0.38, smoothstep(0.1, 0.4, blur));
  c += vec3(0.36, 0.37, 0.4) * spread * (1.0 - smoothstep(0.3, 0.42 + blur * 1.4, d1));
  vec3 S2 = normalize(vec3(0.75, -0.45, 0.48));
  float d2 = acos(clamp(dot(R, S2), -1.0, 1.0));
  c += vec3(0.07, 0.06, 0.05) * (1.0 - smoothstep(0.18, 0.32 + blur * 1.4, d2));
  return c;
}

// Metal lit by the lamp and the room: specular only, as polished silver and gold are.
vec3 metal(Surf s, vec3 L, vec3 V, vec3 f0, float extra) {
  vec3 n = s.n;
  vec3 t = s.t;
  vec3 b = normalize(cross(n, t));
  float at = sqrt(s.rough.x * s.rough.x + 0.0009 + extra);
  float ab = sqrt(s.rough.y * s.rough.y + 0.0009 + extra);
  vec3 H = normalize(L + V);
  float NoL = dot(n, L);
  float NoV = max(dot(n, V), 1e-3);
  vec3 c = vec3(0.0);
  if (NoL > 0.0) {
    float D = dAniso(max(dot(n, H), 0.0), dot(t, H), dot(b, H), at, ab);
    float Vis = visAniso(at, ab, dot(t, V), dot(b, V), NoV, dot(t, L), dot(b, L), NoL);
    c += D * Vis * schlick(f0, dot(V, H)) * NoL * LAMP;
  }
  c += env(reflect(-V, n), 0.5 * (at + ab)) * schlick(f0, NoV);
  return c;
}

// About 800 C: a cherry-to-orange glow, not white heat.
vec3 glow(float h) {
  vec3 c = mix(vec3(0.5, 0.02, 0.0), vec3(1.0, 0.17, 0.02), smoothstep(0.35, 1.0, h));
  return c * h * h * 1.15;
}

vec3 velvet(vec2 w) {
  vec2 pool = uLamp.xy / max(uLamp.z, 0.3) * 6.0;
  vec2 q = w - pool;
  float lit = exp(-dot(q, q) / (2.0 * 34.0 * 34.0));
  vec3 c = vec3(0.022, 0.017, 0.014) * (0.25 + 1.1 * lit);
  float fib = hash(floor(w * 14.0)) * 0.5 + hash(floor(w * 5.0 + 7.0)) * 0.5;
  c *= 0.82 + 0.36 * fib;
  vec2 sh = -uLamp.xy / max(uLamp.z, 0.22) * 1.3;
  float ds = length(w - sh) - R_DIAL;
  c *= mix(0.12, 1.0, smoothstep(-0.6, 4.0, ds));
  // Inside the kiln there is no lamp, only the glow of the chamber.
  c *= 1.0 - 0.85 * uHeat;
  c += vec3(0.3, 0.06, 0.008) * uHeat * uHeat * 0.32;
  return c;
}

vec3 shade(vec2 w) {
  float rw = length(w);
  if (rw > R_DIAL) return velvet(w);
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 L = uLamp;
  float cs = cos(uSpin), sn = sin(uSpin);
  // world to dial: rotate by -spin
  vec2 p = vec2(cs * w.x + sn * w.y, -sn * w.x + cs * w.y);
  Surf s = surface(p);
  // dial to world: rotate by +spin
  s.n = vec3(cs * s.n.x - sn * s.n.y, sn * s.n.x + cs * s.n.y, s.n.z);
  s.t = vec3(cs * s.t.x - sn * s.t.y, sn * s.t.x + cs * s.t.y, s.t.z);
  s.gradz = vec2(cs * s.gradz.x - sn * s.gradz.y, sn * s.gradz.x + cs * s.gradz.y);
  vec3 col;
  if (rw < R_HOLE) {
    col = vec3(0.003);
  } else {
    float grain = s.grain * (hash(floor(p * 60.0)) - 0.5);
    vec3 f0 = uMetal * (1.0 + grain * 0.18);
    if (uCoats > 0 && s.glassy > 0.5) {
      // glass over metal
      vec3 od = vec3(0.0);
      float sc = 0.0;
      float prev = -1e3;
      for (int j = 0; j < 6; j++) {
        if (j >= uCoats) break;
        float top = uCoat[j].w;
        float th = max(0.0, top - max(s.z, prev));
        od += uCoat[j].rgb * th;
        sc += uScat[j] * th;
        prev = top;
      }
      vec3 nt = normalize(vec3(-uFollow * s.gradz, 1.0));
      float FV = schlick(vec3(0.04), dot(nt, V)).x;
      float FL = schlick(vec3(0.04), max(dot(nt, L), 0.0)).x;
      vec3 Vi = -refract(-V, nt, 1.0 / 1.5);
      vec3 Li = -refract(-L, nt, 1.0 / 1.5);
      float blur = uGlassRough * uGlassRough * 0.5;
      Surf m = s;
      vec3 lit = vec3(0.0);
      {
        vec3 n = m.n;
        vec3 t = m.t;
        vec3 b = normalize(cross(n, t));
        float at = sqrt(m.rough.x * m.rough.x + 0.0009 + blur);
        float ab = sqrt(m.rough.y * m.rough.y + 0.0009 + blur);
        vec3 H = normalize(Li + Vi);
        float NoL = dot(n, Li);
        float NoV = max(dot(n, Vi), 1e-3);
        if (NoL > 0.0 && L.z > 0.0) {
          float D = dAniso(max(dot(n, H), 0.0), dot(t, H), dot(b, H), at, ab);
          float Vis = visAniso(at, ab, dot(t, Vi), dot(b, Vi), NoV, dot(t, Li), dot(b, Li), NoL);
          vec3 tr = exp(-od * (1.0 / max(Vi.z, 0.2) + 1.0 / max(Li.z, 0.2)));
          lit += D * Vis * schlick(f0, dot(Vi, H)) * NoL * LAMP * tr * (1.0 - FL);
        }
        vec3 tr2 = exp(-od * 2.0 / max(Vi.z, 0.2));
        lit += env(reflect(-Vi, n), 0.5 * (at + ab)) * schlick(f0, NoV) * tr2;
      }
      lit *= 1.0 - FV;
      float milk = 1.0 - exp(-sc);
      vec3 milkCol = vec3(0.86, 0.87, 0.92) * (0.3 * max(dot(nt, L), 0.0) * LAMP + 0.05);
      col = mix(lit, milkCol, milk);
      // the glass's own surface
      float gr = max(uGlassRough, 0.015);
      vec3 Hg = normalize(L + V);
      float NoLg = dot(nt, L);
      if (NoLg > 0.0) {
        float a2 = gr * gr;
        float NoH = max(dot(nt, Hg), 0.0);
        float dd = NoH * NoH * (a2 - 1.0) + 1.0;
        float D = a2 / (PI * dd * dd);
        col += D * 0.25 * schlick(vec3(0.04), dot(V, Hg)) * NoLg * LAMP;
      }
      col += env(reflect(-V, nt), gr) * FV;
    } else {
      col = metal(s, L, V, f0, 0.0);
    }
    if (uFrit > 0.0 && s.glassy > 0.5) {
      float g = hash(floor(p * 40.0));
      vec3 gn = normalize(vec3(-s.gradz * 0.4 + (vec2(hash(floor(p * 40.0) + 3.1), g) - 0.5) * 0.9, 1.0));
      float diff = max(dot(gn, L), 0.0);
      vec3 powder = uFritCol * (0.84 + 0.3 * g) * (diff * 0.3 * LAMP + 0.05);
      powder += vec3(1.0) * pow(hash(floor(p * 40.0) + 9.7), 60.0) * diff * 2.0;
      col = mix(col, powder, uFrit);
    }
  }
  // the dial's edge, softened; in the kiln only the heat lights it
  col *= smoothstep(R_DIAL, R_DIAL - 0.05, rw) * (1.0 - 0.88 * uHeat);
  col += glow(uHeat) * smoothstep(R_DIAL, R_DIAL - 0.4, rw);
  // the cutter, fixed in the world
  if (uCutterOn > 0.5) {
    vec2 dir = uCutter.zw;
    vec2 nrm = vec2(-dir.y, dir.x);
    vec2 sh = -L.xy / max(L.z, 0.25) * 0.5;
    for (int pass = 0; pass < 2; pass++) {
      vec2 q = w - uCutter.xy - (pass == 0 ? sh : vec2(0.0));
      float a = dot(q, dir);
      float c = dot(q, nrm);
      float hw = min(0.05 + a * 0.22, 0.85);
      if (a > -0.02 && a < 14.0 && abs(c) < hw) {
        if (pass == 0) {
          col *= 0.35;
        } else {
          float edge = 1.0 - abs(c) / hw;
          vec3 steel = vec3(0.09, 0.095, 0.1) + vec3(0.55, 0.57, 0.6) * pow(edge, 6.0) * max(dot(normalize(vec3(nrm * sign(c) * 0.6, 1.0)), L), 0.0);
          col = steel;
        }
      }
    }
  }
  return col;
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  bool loupe = false;
  vec2 dl = frag - uLoupe.xy;
  if (uLoupe.z > 0.0 && dot(dl, dl) < uLoupe.z * uLoupe.z) loupe = true;
  vec3 col = vec3(0.0);
  vec2 offs[4] = vec2[4](vec2(-0.125, -0.375), vec2(0.375, -0.125), vec2(0.125, 0.375), vec2(-0.375, 0.125));
  int n = uSamples;
  for (int k = 0; k < 4; k++) {
    if (k >= n) break;
    vec2 fpx = frag + (n == 1 ? vec2(0.0) : offs[k]);
    vec2 mm;
    if (loupe) {
      vec2 lc = (uLoupe.xy - uDial) * uMmPx;
      mm = lc + (fpx - uLoupe.xy) * uMmPx / uLoupe.w;
    } else {
      mm = (fpx - uDial) * uMmPx;
    }
    col += shade(mm);
  }
  col /= float(n);
  if (loupe) {
    float q = length(dl) / uLoupe.z;
    col *= mix(1.0, 0.5, smoothstep(0.72, 1.0, q));
  }
  col = aces(col * uExposure);
  col = pow(col, vec3(1.0 / 2.2));
  col += (hash(frag + fract(uSpin)) - 0.5) / 255.0;
  outColor = vec4(col, 1.0);
}`;
