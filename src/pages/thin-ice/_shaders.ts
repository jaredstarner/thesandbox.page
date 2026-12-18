// Shaders for the lake. Distances are metres, y is up, the ice is y = 0.
// Nothing is projected with matrices: every pass shares the same camera frame.

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec3 uCam, uR, uU, uF;
uniform vec2 uTan;
uniform float uFlip;
uniform float uPx;
uniform float uTime;
uniform float uNight;
uniform vec2 uSun;
uniform vec3 uAmb;
uniform float uLamp;
uniform vec3 uLantern;
uniform sampler2D uNoise;
uniform sampler2D uAurora;
uniform float uGlow;
`;

const PROJECT = `
vec4 project(vec3 p) {
  p.y *= uFlip;
  vec3 q = p - uCam;
  float z = dot(q, uF);
  return vec4(dot(q, uR) / uTan.x, dot(q, uU) / uTan.y, z * 1.00004 - 0.1, z);
}
`;

const SKY = `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
// Light low in the sky, without stars, hills, or moon. Also what distance fades to.
vec3 air(vec3 d) {
  float e = max(d.y, 0.0);
  float s = clamp(0.5 + 0.5 * dot(normalize(d.xz + 1e-5), uSun), 0.0, 1.0);
  float day = 1.0 - uNight;
  float late = day * day;
  vec3 c = mix(vec3(0.0011, 0.0021, 0.0062), vec3(0.0065, 0.021, 0.062), day);
  c += vec3(0.014, 0.078, 0.125) * exp(-e * 3.4) * (0.28 + 0.72 * s) * mix(0.05, 1.0, late);
  c += vec3(0.062, 0.042, 0.085) * exp(-e * 8.0) * (1.0 - s) * mix(0.03, 1.0, late);
  c += vec3(0.30, 0.215, 0.085) * exp(-e * 11.0) * pow(s, 7.0) * mix(0.02, 1.0, day);
  c += vec3(1.25, 0.34, 0.05) * exp(-e * 27.0) * pow(s, 11.0) * mix(0.035, 1.0, day);
  c += vec3(0.004, 0.007, 0.011) * exp(-e * 6.0) * uNight;
  return c;
}
float ridge(float az, float k, float o) {
  return textureLod(uNoise, vec2(az * k + o, 0.37 + o), 0.0).r * 0.62
       + textureLod(uNoise, vec2(az * k * 3.0 + o, 0.71), 0.0).g * 0.26
       + textureLod(uNoise, vec2(az * k * 11.0, 0.13 + o), 0.0).b * 0.12;
}
vec3 sky(vec3 d) {
  float e = d.y;
  float az = atan(d.z, d.x);
  vec3 c = air(d);
  // Long bars of cloud low over the sunset.
  float bar = textureLod(uNoise, vec2(az * 0.22, e * 2.6 + 0.2), 0.0).r * 0.6 + textureLod(uNoise, vec2(az * 0.8, e * 9.0), 0.0).g * 0.4;
  float cloud = smoothstep(0.53, 0.72, bar) * smoothstep(0.34, 0.06, e);
  float s = clamp(0.5 + 0.5 * dot(normalize(d.xz + 1e-5), uSun), 0.0, 1.0);
  vec3 lit = air(normalize(vec3(d.x, 0.03, d.z))) * 0.75 + vec3(0.03, 0.028, 0.05) * (1.0 - uNight);
  c = mix(c, mix(c * 0.55, lit, 0.35 + 0.4 * s), cloud * 0.62 * (1.0 - 0.8 * smoothstep(0.55, 1.0, uNight)));

  // Stars come out as the light goes.
  float dark = smoothstep(0.12, 0.85, uNight + e * 0.28 - 0.12);
  if (dark > 0.0) {
    vec3 n = normalize(vec3(0.42, 0.52, -0.74));
    float band = exp(-pow(dot(d, n) / 0.19, 2.0));
    float dust = texture(uNoise, d.xz * 0.55 + d.y * 0.3).r * 0.6 + textureLod(uNoise, d.zy * 1.4, 0.0).g * 0.4;
    c += vec3(0.0075, 0.0084, 0.0125) * band * smoothstep(0.25, 0.8, dust) * dark * smoothstep(0.0, 0.25, e);
    for (int i = 0; i < 2; i++) {
      float k = i == 0 ? 58.0 : 135.0;
      vec3 cell = floor(d * k);
      float h = hash13(cell + float(i) * 91.0);
      float want = i == 0 ? 0.972 : 0.972 - band * 0.05;
      if (h > want) {
        vec3 j = vec3(hash13(cell + 7.0), hash13(cell + 13.0), hash13(cell + 29.0));
        vec3 p = normalize(cell + 0.25 + 0.5 * j);
        float r = length(d - p) / max(uPx, 0.0005);
        float mag = pow(fract(h * 917.3), 5.0);
        float tw = 0.82 + 0.18 * sin(uTime * (2.0 + 5.0 * j.x) + h * 900.0);
        vec3 tint = mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.86, 0.68), j.y);
        float size = 0.75 + 0.75 * mag;
        c += tint * exp(-r * r / (size * size)) * (i == 0 ? 0.10 + 1.5 * mag : 0.035 + 0.2 * mag) * tw * dark * smoothstep(0.01, 0.12, e);
      }
    }
  }
  if (uGlow > 0.005) c += texture(uAurora, vec2(az / 6.2831853 + 0.5, clamp(e, 0.0, 1.0))).rgb * uGlow;

  // A young moon follows the sun down.
  vec2 side = vec2(uSun.x * 0.982 - uSun.y * 0.189, uSun.y * 0.982 + uSun.x * 0.189);
  float me = 0.205 - 0.085 * uNight;
  vec3 m = normalize(vec3(side.x, me, side.y));
  if (dot(d, m) > 0.98) {
    vec3 mr = normalize(cross(m, vec3(0.0, 1.0, 0.0)));
    vec3 mu = cross(mr, m);
    vec2 q = vec2(dot(d, mr), dot(d, mu)) / 0.0105;
    float w = uPx / 0.0105;
    float r = length(q);
    float disc = 1.0 - smoothstep(1.0 - w, 1.0 + w, r);
    vec2 toSun = normalize(vec2(-0.55, -0.83));
    float dark2 = 1.0 - smoothstep(1.02 - w, 1.02 + w, length(q + toSun * 0.36));
    c = mix(c, c + vec3(0.016, 0.019, 0.024), disc);
    c += vec3(2.3, 2.05, 1.65) * disc * (1.0 - dark2);
    c += vec3(0.05, 0.043, 0.034) * exp(-r * 0.42);
  }

  // Two ranges of wooded hills.
  for (int i = 0; i < 2; i++) {
    float far = i == 0 ? 1.0 : 0.0;
    float top = i == 0 ? 0.012 + 0.052 * ridge(az, 0.35, 0.1) : 0.004 + 0.034 * ridge(az, 0.9, 0.55);
    float cover = 1.0 - smoothstep(-uPx, uPx, e - top);
    vec3 haze = air(normalize(vec3(d.x, 0.012, d.z)));
    c = mix(c, haze * (far > 0.5 ? 0.30 : 0.12) + uAmb * 0.04, cover);
  }
  return c;
}
`;

const HOLE = `
uniform vec3 uHole;
/** 1 at the broken edge, less in the water. */
float holeAt(vec2 p) {
  vec2 q = p - uHole.xy;
  float k = atan(q.y, q.x) / 6.2831853 + 0.5;
  float r = uHole.z * (0.86 + 0.42 * abs(fract(k * 5.0 + fract(uHole.x)) - 0.5) + 0.22 * abs(fract(k * 13.0 + fract(uHole.y)) - 0.5) + 0.05 * texture(uNoise, p * 2.3).r);
  return length(q) / r;
}
`;

const LIGHT = `
// The skater's headlamp: a soft pool ahead of the toes.
float lamp(vec3 d, float dist) {
  vec3 aim = normalize(uF + vec3(0.0, -0.16, 0.0));
  float a = acos(clamp(dot(d, aim), -1.0, 1.0));
  return uLamp * (exp(-a * a / 0.085) + 0.16 * exp(-a * a / 0.6)) * 6.5 / (1.0 + dist * dist * 0.10);
}
vec3 lantern(vec3 p, vec3 n) {
  vec3 l = uLantern - p;
  float d2 = dot(l, l);
  return vec3(1.0, 0.52, 0.17) * 5.5 * (0.25 + 0.75 * max(dot(n, normalize(l)), 0.0)) / (d2 + 1.5);
}
`;

export const FULL_VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Northern lights, painted once a frame on a small panorama the sky looks up. */
export const AURORA_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform float uTime;
uniform sampler2D uNoise;
void main() {
  float az = (vUv.x - 0.5) * 6.2831853;
  float y = max(vUv.y, 0.02);
  float c = sqrt(1.0 - y * y);
  vec3 sum = vec3(0.0);
  float t = uTime * 0.035;
  for (int i = 0; i < 110; i++) {
    float f = float(i) / 109.0;
    f *= 0.35 + 0.65 * f;
    float alt = 1.0 + f * 1.7;
    vec2 q = vec2(cos(az + 0.6), sin(az + 0.6)) * c / (y + 0.06) * alt;
    float fall = exp(-f * 3.4) * smoothstep(0.0, 0.05, f) * (0.35 + 1.3 * float(i) / 109.0);
    for (int k = 0; k < 3; k++) {
      float n = float(k);
      float along = q.y * (1.0 - 0.15 * n) + q.x * 0.22 * (n - 1.0);
      float fold = 0.55 * sin(along * 0.62 + t * 1.3 + n * 2.1) + 0.24 * sin(along * 1.73 - t * 2.1 + n * 4.0) + 0.09 * sin(along * 4.9 + t * 3.7 + n);
      float off = q.x - 2.1 - 2.3 * n - fold * (1.0 + 0.5 * n);
      float sheet = exp(-off * off / (0.009 + 0.006 * n));
      float rays = 0.55 + 0.25 * sin(along * 11.0 + 3.0 * fold + t * 5.0) + 0.2 * sin(along * 27.0 - t * 8.0 + n);
      float patchy = smoothstep(-0.5, 0.8, sin(along * 0.31 - t * 0.6 + n * 1.7));
      vec3 col = mix(vec3(0.12, 0.90, 0.42), vec3(0.40, 0.15, 0.52), smoothstep(0.2, 0.9, f));
      sum += col * sheet * rays * rays * patchy * fall * (1.0 - 0.22 * n);
    }
  }
  sum += vec3(0.031, 0.185, 0.092) * exp(-pow((y - 0.16) / 0.16, 2.0)) * (0.5 + 0.5 * cos(az + 0.6));
  o = vec4(sum * 0.052 * smoothstep(0.02, 0.16, y) * smoothstep(1.0, 0.6, y), 1.0);
}`;

/** Sky above, ice below, in one pass. With uFlip = -1 it draws only the sky, upside down, for the mirror. */
export const SCENE_FRAG = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uField;
uniform sampler2D uMirror;
uniform vec2 uWorld;
uniform vec2 uMirrorPx;
${HOLE}
${SKY}
${LIGHT}
vec4 tx(vec2 p) { return texture(uNoise, p); }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}

// One family of long, wandering cracks: parallel lines bent by slow waves.
// The sheet of a crack goes down through the ice, so a slanting view sees it as a
// ribbon whose width is the thickness of the ice.
void cracks(vec2 p, vec2 slide, vec2 ax, vec2 ay, vec2 n, float space, float ph, float dens, float reach, inout vec4 acc, inout float top) {
  vec2 t = vec2(-n.y, n.x);
  float a = dot(p, t), b = dot(p, n);
  vec4 w = vec4(a * 0.043 + ph, a * 0.117 + b * 0.03 + ph * 2.3, a * 0.41 + b * 0.09 + ph * 4.1, a * 1.7 + b * 0.6 + ph * 7.0);
  vec4 amp = vec4(5.0, 2.1, 0.55, 0.12);
  vec4 cw = cos(w) * amp;
  // Kinks: a zigzag whose corners fall at uneven steps along the crack.
  float za = a * 0.9 + 1.3 * sin(a * 0.37 + ph), zb = a * 3.7 + 0.8 * sin(a * 1.9 + ph * 3.0);
  float kink = (abs(fract(za) - 0.5) - 0.25) * 0.19 + (abs(fract(zb) - 0.5) - 0.25) * 0.05;
  float slant = sign(fract(za) - 0.5) * 0.19 * (0.9 + 0.48 * cos(a * 0.37 + ph)) + sign(fract(zb) - 0.5) * 0.05 * (3.7 + 1.5 * cos(a * 1.9 + ph * 3.0));
  float v = (b + dot(sin(w), amp) + kink) / space;
  vec2 g = (n * (1.0 + dot(cw, vec4(0.0, 0.03, 0.09, 0.6))) + t * (dot(cw, vec4(0.043, 0.117, 0.41, 1.7)) + slant)) / space;
  float id = floor(v);
  float h = hash11(id * 1.37 + ph * 53.0);
  if (h > dens) return;
  float line = id + 0.2 + 0.6 * fract(h * 71.7);
  float run = sin(a * reach * (0.6 + h) + h * 40.0) + 0.45 * sin(a * reach * 2.7 + h * 90.0);
  float on = smoothstep(-0.35, 0.05, run);
  if (on <= 0.0) return;
  float e = line - v;
  float dv = dot(g, slide);
  float px = abs(dot(g, ax)) + abs(dot(g, ay));
  float out1 = max(max(min(0.0, dv) - e, e - max(0.0, dv)), 0.0);
  float s = clamp(e / (abs(dv) < 1e-7 ? 1e-7 : dv), 0.0, 1.0);
  vec4 grain = tx(vec2(a * 0.55 + s * 0.05, s * 0.22 + h * 9.0));
  vec4 torn = tx(vec2(a * 3.1 - s * 0.4, s * 0.5 + h * 5.0));
  float deep = 0.62 + 0.5 * tx(vec2(a * 0.11, h)).r * on;
  float cover = abs(dv) / (abs(dv) + px) * clamp(1.0 - out1 / px, 0.0, 1.0);
  deep *= 0.72 + 0.5 * torn.g;
  float facet = 0.05 + 1.5 * pow(grain.r * 0.55 + torn.r * 0.55, 3.4) + 0.42 * exp(-s * 10.0);
  cover *= on * smoothstep(deep, deep - 0.18, s) * (0.16 + 0.84 * smoothstep(0.32, 0.62, grain.b * 0.6 + torn.b * 0.45));
  acc.rgb = mix(acc.rgb, vec3(0.80, 0.93, 1.0) * facet, cover);
  acc.a = mix(acc.a, 1.0, cover);
  float gl = length(g);
  float hair = 0.0035 * gl;
  top = max(top, on * clamp(1.0 - (abs(e) - hair) / px, 0.0, 1.0) * min(1.0, 2.0 * hair / px) * 0.8);
}

// Gas caught by the freezing: flat white discs, stacked where it kept rising in one place.
void bubbles(vec2 p, vec2 off, float hm, float seep, float foot, inout vec4 acc) {
  if (foot > 0.09) return;
  for (int layer = 3; layer >= 0; layer--) {
    float f = 0.22 + 0.21 * float(layer);
    vec2 q = p + off * hm * f;
    float size = 0.52;
    vec2 cell = floor(q / size);
    vec2 r = hash22(cell + 3.1);
    float many = max(seep * 0.95, smoothstep(0.66, 0.8, tx(cell * 0.013).b) * 0.5);
    if (r.x * 0.999 > many) continue;
    vec2 r2 = hash22(cell * 1.7 + float(layer) * 13.0);
    vec2 c = (cell + 0.3 + 0.4 * hash22(cell + 41.0)) * size + (r2 - 0.5) * 0.02;
    vec2 d = q - c;
    float ang = atan(d.y, d.x);
    float rad = (0.035 + 0.10 * r2.x * r2.x + 0.05 * seep) * (1.0 + 0.10 * sin(ang * 3.0 + r2.y * 9.0) + 0.05 * sin(ang * 7.0 + r2.x * 20.0));
    float l = length(d);
    float a = (1.0 - smoothstep(rad - foot, rad + foot, l));
    float rim = smoothstep(rad * 0.4, rad, l);
    float lit = 0.5 + 0.5 * dot(d / max(l, 1e-4), normalize(uCam.xz - q));
    float body = 0.62 + 0.22 * rim * lit + 0.4 * (tx(q * 2.6 + float(layer) * 0.3).r - 0.5);
    float fade = a * (0.80 + 0.14 * rim) * smoothstep(0.09, 0.02, foot) * (1.0 - 0.12 * float(layer));
    acc.rgb = mix(acc.rgb, vec3(0.78, 0.92, 1.0) * body * (1.12 - f * 0.95), fade);
    acc.a = mix(acc.a, 1.0, fade);
  }
  // Pinprick bubbles everywhere.
  vec2 q = p + off * hm * 0.5;
  vec2 cell = floor(q / 0.06);
  vec2 r = hash22(cell);
  float l = length(q / 0.06 - cell - 0.25 - 0.5 * hash22(cell + 9.0)) * 0.06;
  float a = (1.0 - smoothstep(0.0, 0.0035 + foot, l)) * step(r.x, 0.10) * smoothstep(0.0042, 0.0016, foot) * 0.45;
  acc.rgb = mix(acc.rgb, vec3(0.75, 0.9, 1.0) * 0.8, a);
  acc.a = mix(acc.a, 1.0, a);
}

vec3 snowLight(vec3 p, vec3 d, float dist) {
  float s = 0.5 + 0.5 * dot(normalize(d.xz), uSun);
  vec3 glow = vec3(0.20, 0.085, 0.045) * (1.0 - uNight) * (0.3 + 0.7 * s);
  return uAmb * 1.9 + glow * 0.5 + vec3(0.93, 0.97, 1.0) * min(lamp(d, dist), 1.9) * 0.27 * (0.22 - d.y) + lantern(p, vec3(0.0, 1.0, 0.0));
}

vec3 ground(vec3 d) {
  float t = uCam.y / max(-d.y, 1e-4);
  vec2 p = uCam.xz + d.xz * t;
  vec2 fw = normalize(d.xz);
  float foot = uPx * t;
  vec2 ax = vec2(-fw.y, fw.x) * foot;
  vec2 ay = fw * foot / max(-d.y, 0.004);
  vec4 f = texture(uField, p / uWorld);
  vec3 p3 = vec3(p.x, 0.0, p.y);
  vec4 n0 = tx(p * 0.045), n1 = tx(p * 0.31), n2 = tx(p * 2.3);
  float E = lamp(d, t);

  // Snow on land, and where it has blown across the ice.
  float grain = n1.r * 0.5 + n2.g * 0.5;
  float ripple = tx(vec2(dot(p, vec2(0.9, 0.44)) * 0.9, dot(p, vec2(-0.44, 0.9)) * 0.16) + n1.rg * 0.12).r;
  vec3 snow = snowLight(p3, d, t) * (0.46 + 0.34 * grain + 0.5 * ripple * ripple);
  float glint = step(0.9965, hash22(floor(p * 170.0)).x) * smoothstep(0.006, 0.0015, foot);
  snow += glint * E * 0.55;
  float shoreline = f.g + (n1.g - 0.5) * 2.4 + (n0.r - 0.5) * 2.0;
  float land = 1.0 - smoothstep(-0.35, 0.35 + foot, shoreline);
  if (land > 0.995) return snow * mix(0.42, 1.0, smoothstep(-7.0, -0.6, shoreline));

  float h = f.r;
  float hm = h * 0.01;
  float edge = h + (n1.r - 0.5) * 0.7 + (n2.r - 0.5) * 0.25;
  float wet = 1.0 - smoothstep(0.75, 0.98, edge);
  float hd = 9.0;
  if (uHole.z > 0.0) {
    hd = holeAt(p);
    wet = max(wet, 1.0 - smoothstep(0.96, 1.0 + foot / uHole.z, hd));
  }

  // The surface: almost flat, and open water never quite still.
  vec2 tilt = (n0.gb - 0.5) * 0.006 + (n1.ba - 0.5) * 0.0032 + (n2.rb - 0.5) * 0.0012;
  if (wet > 0.0) {
    vec2 wv = tx(p * 0.23 + uTime * vec2(0.021, 0.013)).rg + tx(p * 0.51 - uTime * vec2(0.017, 0.029)).ba - 1.0;
    tilt = mix(tilt, wv * 0.055, wet);
  }
  vec3 n = normalize(vec3(-tilt.x, 1.0, -tilt.y));
  float cosv = clamp(dot(-d, n), 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
  float along = dot(tilt, fw), side = dot(tilt, vec2(-fw.y, fw.x));
  vec2 bend = vec2(-side * -d.y, along) / uTan;
  float rough = mix(0.0016, 0.006, smoothstep(0.35, 0.8, n0.a)) + 0.004 * wet;
  vec3 mirror = vec3(0.0);
  float ws = 0.0;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  for (int i = -3; i <= 3; i++) {
    float k = (float(i) + jitter) * 0.66;
    float wg = exp(-k * k * 0.5);
    mirror += texture(uMirror, clamp(vUv + bend + vec2(0.0, k * rough), uMirrorPx, 1.0 - uMirrorPx)).rgb * wg;
    ws += wg;
  }
  mirror /= ws;

  // What lies in the ice.
  vec3 r = refract(d, vec3(0.0, 1.0, 0.0), 1.0 / 1.31);
  vec2 off = r.xz / max(-r.y, 0.2);
  vec3 lightIn = uAmb * 2.1 + vec3(0.92, 0.97, 1.0) * E * 0.55 + lantern(p3, vec3(0.0, 1.0, 0.0));
  vec3 under = uAmb * vec3(0.035, 0.085, 0.095) + vec3(0.010, 0.026, 0.029) * (E * 0.22 + 0.1 * dot(uAmb, vec3(1.0))) * (0.2 + hm * 10.0);
  float bed = max(shoreline, 0.0) * 0.15 + 0.08;
  if (bed < 1.6) {
    vec2 q = p + off * (hm + bed);
    vec2 cell = floor(q * 2.6);
    float best = 9.0, tone = 0.5;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = cell + vec2(x, y);
      vec2 j = hash22(c);
      float l = length((q * 2.6 - c - 0.2 - 0.6 * j) * vec2(1.0, 1.0 + 0.5 * j.x));
      if (l < best) { best = l; tone = j.y; }
    }
    vec3 stone = mix(vec3(0.13, 0.12, 0.09), vec3(0.30, 0.29, 0.25), tone) * smoothstep(0.75, 0.25, best) * (0.7 + 0.6 * tx(q * 1.9).r);
    under += stone * (lightIn * 0.8) * exp(-vec3(2.6, 1.7, 1.9) * bed * 1.7);
  }
  vec4 ice = vec4(0.0);
  float top = 0.0;
  // New ice has no cracks yet: a bare black mirror is a warning.
  float age = smoothstep(2.6, 7.2, h);
  if (wet < 0.99 && t < 260.0) {
    vec2 slide = off * hm;
    bubbles(p, off, hm, f.a, foot / max(-d.y, 0.1) * 0.5, ice);
    cracks(p, slide, ax, ay, vec2(0.966, 0.259), 8.0, 1.7, 0.72 * age, 0.021, ice, top);
    cracks(p, slide, ax, ay, vec2(0.259, 0.966), 10.0, 4.9, 0.70 * age, 0.018, ice, top);
    cracks(p, slide, ax, ay, vec2(-0.643, 0.766), 11.0, 8.2, 0.62 * age, 0.027, ice, top);
    cracks(p, slide, ax, ay, vec2(0.80, 0.60), 2.7, 12.6, 0.42 * age, 0.11, ice, top);
    cracks(p, slide, ax, ay, vec2(-0.30, 0.954), 2.1, 17.1, 0.40 * age, 0.15, ice, top);
  }
  vec3 inside = mix(under, ice.rgb * lightIn, ice.a * (1.0 - wet));
  inside = mix(inside, lightIn * 0.55, top * (1.0 - wet));
  // Hairline scratches and a bloom of frost catch the lamp.
  float rime = smoothstep(0.62, 0.9, n0.a * 0.62 + n1.a * 0.38) * (0.3 + 0.7 * tx(p * 11.0 + n1.rg * 0.3).a) * smoothstep(0.02, 0.004, foot);
  inside += lightIn * 0.030 * rime * (1.0 - wet) * smoothstep(3.0, 6.0, h);
  vec3 c = mix(inside, mirror, fres);

  // A pale lip of thin shelf ice around open water.
  float lip = smoothstep(0.80, 1.05, edge) * smoothstep(1.9, 1.1, edge);
  c = mix(c, lightIn * 0.30 + mirror * 0.2, lip * 0.55 * (0.4 + 0.6 * n2.g));
  if (uHole.z > 0.0) {
    float ring = smoothstep(0.995, 1.0, hd) * smoothstep(1.035, 1.01, hd);
    c = mix(c, lightIn * (0.12 + 0.5 * n2.r * n2.r), ring);
    // Water thrown out over the ice round it.
    float slop = smoothstep(2.4, 1.1, hd + (n1.b - 0.5) * 1.6) * step(1.0, hd);
    c = mix(c, mirror * 0.75 + under * 0.6, slop * 0.55);
  }
  float drift = smoothstep(0.40, 0.62, f.b + (grain - 0.5) * 0.62 + (n0.r - 0.5) * 0.2);
  c = mix(c, snow, drift * (0.75 + 0.25 * n2.g) * (1.0 - wet));
  c = mix(c, snow * 0.8, land);
  return mix(c, air(vec3(d.x, 0.01, d.z)), (1.0 - exp(-t / 5200.0)));
}

void main() {
  vec2 q = vUv * 2.0 - 1.0;
  vec3 d = normalize(uF + q.x * uTan.x * uR + q.y * uTan.y * uU);
  if (uFlip < 0.0) {
    o = vec4(sky(normalize(vec3(d.x, abs(d.y), d.z))), 1.0);
    return;
  }
  o = vec4(d.y > -0.0006 ? sky(d) : ground(d), 1.0);
}`;

/** Cracks that happen while you watch, and the lines your own blades leave. */
export const RIBBON_VERT = `${HEAD}${PROJECT}
layout(location = 0) in vec4 aEnds;
layout(location = 1) in vec4 aTimes;
layout(location = 2) in vec4 aLook;
out vec2 vP;
flat out vec4 vEnds;
flat out vec4 vTimes;
flat out vec4 vLook;
void main() {
  vec2 c = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1);
  vec2 a = aEnds.xy, b = aEnds.zw;
  vec2 t = b - a;
  float l = max(length(t), 1e-4);
  t /= l;
  vec2 n = vec2(-t.y, t.x);
  vec2 mid = mix(a, b, c.x);
  float dist = length(vec3(mid.x, 0.0, mid.y) - uCam);
  float w = aLook.x * 1.3 + 0.012 + (aLook.x > 0.0 ? 0.075 : 0.0) + min(uPx * dist * (1.5 + dist / uCam.y), 1.5);
  vec2 p = mid + n * (c.y * 2.0 - 1.0) * w + t * (c.x * 2.0 - 1.0) * 0.004;
  vP = p;
  vEnds = aEnds;
  vTimes = aTimes;
  vLook = aLook;
  gl_Position = project(vec3(p.x, 0.0, p.y));
}`;

export const RIBBON_FRAG = `${HEAD}
in vec2 vP;
flat in vec4 vEnds;
flat in vec4 vTimes; // u at start, u at end, born, speed
flat in vec4 vLook;  // depth, brightness, flash, width
out vec4 o;
${HOLE}
${LIGHT}
void main() {
  if (uHole.z > 0.0 && holeAt(vP) < 1.0) discard;
  vec2 t = vEnds.zw - vEnds.xy;
  float len = max(length(t), 1e-4);
  t /= len;
  vec2 n = vec2(-t.y, t.x);
  vec3 p = vec3(vP.x, 0.0, vP.y);
  vec3 d = p - uCam;
  float dist = length(d);
  d /= dist;
  vec3 r = refract(d, vec3(0.0, 1.0, 0.0), 1.0 / 1.31);
  vec2 off = r.xz / max(-r.y, 0.2) * vLook.x;
  float v = dot(vP - vEnds.xy, n);
  float u = mix(vTimes.x, vTimes.y, clamp(dot(vP - vEnds.xy, t) / len, 0.0, 1.0));
  float age = uTime - vTimes.z - u / vTimes.w;
  if (age < 0.0) discard;
  float seed = fract(vTimes.z * 7.31 + vLook.y);
  if (vLook.x > 0.0) {
    float ends = min(u * 4.0, 1.0);
    v += ends * ((texture(uNoise, vec2(u * 0.16, seed)).r - 0.5) * 0.11 + (texture(uNoise, vec2(u * 0.9, seed + 0.4)).g - 0.5) * 0.045);
  }
  float dv = dot(n, off);
  float px = max(length(vec2(dFdx(dot(vP, n)), dFdy(dot(vP, n)))) * 1.2, 1e-5);
  float e = -v;
  float half1 = vLook.w;
  float lo = min(0.0, dv) - half1, hi = max(0.0, dv) + half1;
  float cover = (hi - lo) / (hi - lo + px) * clamp(1.0 - max(max(lo - e, e - hi), 0.0) / px, 0.0, 1.0);
  float s = clamp(e / (abs(dv) < 1e-6 ? 1e-6 : dv), 0.0, 1.0);
  vec4 g = texture(uNoise, vec2(u * 0.55 + s * 0.05, s * 0.22 + seed));
  vec4 torn = texture(uNoise, vec2(u * 3.1 - s * 0.4, s * 0.5 + seed * 3.0));
  float facet = 0.5 + 0.4 * g.r;
  if (vLook.x > 0.0) {
    facet = 0.06 + 1.5 * pow(g.r * 0.55 + torn.r * 0.55, 3.2) + 0.45 * exp(-s * 9.0);
    cover *= (0.2 + 0.8 * smoothstep(0.3, 0.6, g.b * 0.6 + torn.b * 0.45)) * smoothstep(1.02, 0.6 + 0.4 * torn.g, s);
  }
  vec3 light = uAmb * 2.1 + vec3(0.92, 0.97, 1.0) * lamp(d, dist) * 0.55 + lantern(p, vec3(0.0, 1.0, 0.0));
  float flash = vLook.z * exp(-age * 5.0);
  float fres = 0.02 + 0.98 * pow(1.0 - clamp(-d.y, 0.0, 1.0), 5.0);
  float a = cover * vLook.y * (1.0 - fres);
  o = vec4((light * vec3(0.85, 0.95, 1.0) * facet + vec3(0.30, 0.42, 0.5) * flash) * a, a);
}`;

/** The forest: one flat tree a piece, always facing you. */
export const TREE_VERT = `${HEAD}${PROJECT}
layout(location = 0) in vec4 aTree; // x, z, height, kind
out vec2 vUv;
out vec3 vP;
flat out float vKind;
void main() {
  vec2 c = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1);
  vec2 to = aTree.xy - uCam.xz;
  float dist = max(length(to), 0.5);
  vec2 right = vec2(-to.y, to.x) / dist;
  float flip = fract(aTree.x * 7.13) < 0.5 ? -1.0 : 1.0;
  float wide = aTree.w > 6.5 ? 1.5 : 0.5;
  vec3 p = vec3(aTree.x, -0.15, aTree.y);
  p.xz += right * (c.x - 0.5) * aTree.z * wide;
  p.y += c.y * aTree.z;
  vP = p;
  vKind = aTree.w;
  vUv = vec2((aTree.w + 0.004 + 0.992 * (flip > 0.0 ? c.x : 1.0 - c.x)) / 8.0, c.y);
  gl_Position = project(p);
}`;

export const TREE_FRAG = `${HEAD}
in vec2 vUv;
in vec3 vP;
flat in float vKind;
out vec4 o;
uniform sampler2D uTrees;
uniform float uSolid;
${SKY}
${LIGHT}
void main() {
  vec4 t = texture(uTrees, vUv, -0.5);
  if (t.a < mix(0.02, 0.45, uSolid)) discard;
  vec3 d = vP - uCam;
  float dist = length(d);
  d /= dist;
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 bark = vKind > 6.5 ? vec3(0.085, 0.062, 0.038) : vec3(0.016, 0.023, 0.020) + vec3(0.085) * t.g;
  vec3 light = uAmb * 0.9 + vec3(0.92, 0.97, 1.0) * lamp(d, dist) * 0.8 + lantern(vP, normalize(uLantern - vP));
  vec3 c = mix(bark, vec3(0.50, 0.57, 0.66), t.r * 0.55) * light;
  c = mix(c, air(vec3(d.x, 0.02, d.z)), 1.0 - exp(-dist / 5200.0));
  o = vec4(c * t.a, t.a);
}`;

/** Jetties and the cottage. */
export const SOLID_VERT = `${HEAD}${PROJECT}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aColor; // w: light it gives off
out vec3 vP;
out vec3 vN;
out vec4 vC;
void main() {
  vP = aPos;
  vN = aNormal;
  vC = aColor;
  gl_Position = project(aPos);
}`;

export const SOLID_FRAG = `${HEAD}
in vec3 vP;
in vec3 vN;
in vec4 vC;
out vec4 o;
${LIGHT}
void main() {
  vec3 d = vP - uCam;
  float dist = length(d);
  d /= dist;
  vec3 n = normalize(vN);
  float grain = texture(uNoise, vP.xz * 1.3 + vP.y * 2.1).r;
  float fine = texture(uNoise, vec2(dot(vP, vec3(3.0, 0.0, 2.0)), vP.y * 9.0)).g;
  float board = 0.0;
  float glowing = max(vC.w, 0.0);
  vec3 base = vC.rgb * (0.65 + 0.6 * fine);
  if (vC.w < 0.0) {
    float b = -vC.w / 0.24;
    float fw = max(fwidth(b), 1e-4);
    board = clamp(0.5 + (0.055 - abs(fract(b) - 0.5)) / fw, 0.0, 1.0) * min(1.0, 0.11 / fw);
    base *= 0.8 + 0.4 * fract(floor(b) * 0.37);
  }
  float snow = smoothstep(0.5, 0.8, n.y) * smoothstep(0.18, 0.5, grain + 0.12) * 0.92;
  base = mix(base, vec3(0.75, 0.80, 0.88), snow);
  vec3 light = uAmb * (0.9 + 0.9 * n.y) + vec3(0.92, 0.97, 1.0) * min(lamp(d, dist), 1.6) * (0.2 + 0.8 * max(dot(n, -d), 0.0)) + lantern(vP, n);
  o = vec4(base * light * (1.0 - 0.85 * board) + vC.rgb * glowing, 1.0);
}`;

/** Glows, mist, sparks, and stones on the ice. */
export const SPRITE_VERT = `${HEAD}${PROJECT}
layout(location = 0) in vec4 aPos; // xyz, size
layout(location = 1) in vec4 aColor; // w: 0 adds light, 1 covers
out vec2 vQ;
out vec4 vC;
void main() {
  vec2 c = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1) * 2.0 - 1.0;
  vec4 p = project(aPos.xyz);
  float size = max(aPos.w, uPx * p.w * 1.2);
  p.xy += c * size * (aColor.w < 0.0 ? vec2(2.6, 0.62) : vec2(1.0)) / uTan;
  vQ = c;
  vC = aColor;
  gl_Position = p;
}`;

export const SPRITE_FRAG = `#version 300 es
precision highp float;
in vec2 vQ;
in vec4 vC;
out vec4 o;
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float k = 1.0 - r * r;
  float f = vC.w > 1.5 ? smoothstep(1.0, 0.75, r) : vC.w == 0.0 ? k * k * k / (1.0 + 26.0 * r * r) : k * k;
  float a = vC.w > 1.5 ? f : f * abs(vC.w);
  o = vec4(vC.rgb * f, a);
}`;

export const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uCut;
void main() {
  vec3 c = vec3(0.0);
  float w = 0.0;
  for (int i = -5; i <= 5; i++) {
    float k = float(i);
    float g = exp(-k * k * 0.09);
    vec3 s = min(texture(uTex, vUv + uStep * k).rgb, vec3(6.0));
    c += max(s - uCut, 0.0) * g;
    w += g;
  }
  o = vec4(c / w, 1.0);
}`;

export const POST_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform sampler2D uBloom;
uniform float uExposure;
uniform float uWet;
uniform float uTime;
uniform vec2 uSize;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec2 uv = vUv;
  if (uWet > 0.0) uv += uWet * 0.012 * vec2(sin(uv.y * 23.0 + uTime * 3.0), cos(uv.x * 19.0 + uTime * 2.3));
  vec3 c = texture(uTex, uv).rgb;
  c = mix(c, texture(uBloom, uv).rgb, uWet * 0.8) + texture(uBloom, uv).rgb * 0.42;
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * 0.62;
  c *= mix(vec3(1.0), vec3(0.12, 0.30, 0.32), uWet);
  c *= uExposure;
  // A film-like shoulder that keeps hue, with a little of each channel's own.
  float m = max(c.r, max(c.g, c.b)) + 1e-5;
  vec3 hue = c / m * (1.0 - exp(-m));
  c = mix(hue, 1.0 - exp(-c), 0.45);
  c = pow(c, vec3(1.0 / 2.2));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 160.0;
  o = vec4(c, 1.0);
}`;
