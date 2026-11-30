// The optics of a sphere of water, from rays to colour.
//
// Angles are radians unless a name says otherwise. "Impact parameter" h is where
// a ray meets the drop, as a fraction of its radius (0 at the centre, 1 at the
// rim). theta is the angle from the antisolar point at which returning light is
// seen, which is also the angle between the returning ray and the sunlight.

const TAU = Math.PI * 2;

/** Wavelengths summed for colour, in nanometres. */
export const LAMBDAS: number[] = [];
for (let l = 380; l <= 720; l += 5) LAMBDAS.push(l);

/** Refractive index of water: a two-term Cauchy fit to its C, D, and F lines. */
export function nWater(lamNm: number): number {
  return 1.32381 + 3141 / (lamNm * lamNm);
}

/** Total deviation of a ray with k reflections inside the drop. */
export function deviation(k: number, n: number, h: number): number {
  const i = Math.asin(h);
  const r = Math.asin(h / n);
  return 2 * (i - r) + k * (Math.PI - 2 * r);
}

/** dD/dh. */
export function deviationSlope(k: number, n: number, h: number): number {
  return 2 / Math.sqrt(1 - h * h) - (2 * (k + 1)) / Math.sqrt(n * n - h * h);
}

/** d2D/dh2. */
export function deviationCurvature(k: number, n: number, h: number): number {
  return (2 * h) / Math.pow(1 - h * h, 1.5) - (2 * (k + 1) * h) / Math.pow(n * n - h * h, 1.5);
}

/** The angle from the antisolar point at which light of deviation D is seen. */
export function viewAngle(D: number): number {
  const d = ((D % TAU) + TAU) % TAU;
  return Math.abs(Math.PI - d);
}

/** Impact parameter of the rainbow ray (the turning point) for k >= 1 reflections. */
export function rainbowImpact(k: number, n: number): number {
  const p = (k + 1) * (k + 1);
  return Math.sqrt((p - n * n) / (p - 1));
}

/** Rainbow angle for k reflections at one wavelength. */
export function bowAngle(k: number, lamNm: number): number {
  const n = nWater(lamNm);
  return viewAngle(deviation(k, n, rainbowImpact(k, n)));
}

/** Fresnel reflectances [s, p] at an air-water surface for an outside angle with sine h. */
export function fresnel(h: number, n: number): [number, number] {
  const cosI = Math.sqrt(Math.max(0, 1 - h * h));
  const cosT = Math.sqrt(Math.max(0, 1 - (h * h) / (n * n)));
  const rs = (cosI - n * cosT) / (cosI + n * cosT);
  const rp = (n * cosI - cosT) / (n * cosI + cosT);
  return [rs * rs, rp * rp];
}

/** Share of the light, [s, p], that leaves after k reflections inside (k = 0: reflected off the outside). */
export function orderShare(k: number, h: number, n: number): [number, number] {
  const [rs, rp] = fresnel(h, n);
  if (k === 0) return [rs, rp];
  return [(1 - rs) * (1 - rs) * Math.pow(rs, k), (1 - rp) * (1 - rp) * Math.pow(rp, k)];
}

/** Degree of polarisation of the primary bow's light at one wavelength. */
export function polarisationAtBow(lamNm: number): number {
  const n = nWater(lamNm);
  const [s, p] = orderShare(1, rainbowImpact(1, n), n);
  return (s - p) / (s + p);
}

// ---------------------------------------------------------------------------
// A 2D ray trace through a unit circle, for drawing.

export interface TraceSegment {
  /** Start and end points. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Share of the ray's power, s and p averaged. */
  power: number;
  /** The incoming ray, a path inside, light leaving after `order` reflections inside, or the glint off the outside. */
  kind: 'in' | 'inside' | 'out' | 'glint';
  /** Reflections inside before this segment. */
  order: number;
}

/**
 * Trace a ray that arrives travelling +x at height h (y up) through a drop of
 * radius 1 at the origin, through k reflections inside. Returns every segment,
 * including the light lost at each surface. Leaving rays get length `outLen`.
 */
export function traceRay(h: number, n: number, k: number, outLen: number): TraceSegment[] {
  const segs: TraceSegment[] = [];
  const ah = Math.min(Math.abs(h), 0.99999);
  const sign = h < 0 ? -1 : 1;
  const [rs, rp] = fresnel(ah, n);
  const R = (rs + rp) / 2;
  // Entry point and incoming ray.
  let px = -Math.sqrt(1 - ah * ah);
  let py = ah * sign;
  segs.push({ x0: px - outLen, y0: py, x1: px, y1: py, power: 1, kind: 'in', order: -1 });
  // Reflected off the outside.
  {
    const nx = px;
    const ny = py; // outward normal of a unit circle
    const dot = 1 * nx;
    const rx = 1 - 2 * dot * nx;
    const ry = -2 * dot * ny;
    segs.push({ x0: px, y0: py, x1: px + rx * outLen, y1: py + ry * outLen, power: R, kind: 'glint', order: 0 });
  }
  // Refract in.
  let [dx, dy] = refract(1, 0, px, py, 1 / n);
  let power = 1 - R;
  for (let j = 0; j <= k; j++) {
    // Travel to the far wall.
    const t = -2 * (px * dx + py * dy);
    const qx = px + dx * t;
    const qy = py + dy * t;
    segs.push({ x0: px, y0: py, x1: qx, y1: qy, power, kind: 'inside', order: j });
    // Light that leaves here.
    const [ox, oy] = refract(dx, dy, -qx, -qy, n);
    const leave = power * (1 - R);
    segs.push({ x0: qx, y0: qy, x1: qx + ox * outLen, y1: qy + oy * outLen, power: leave, kind: 'out', order: j });
    // Reflect and carry on.
    const dn = dx * qx + dy * qy;
    dx -= 2 * dn * qx;
    dy -= 2 * dn * qy;
    power *= R;
    px = qx;
    py = qy;
  }
  return segs;
}

/** Refract direction d through a surface with unit normal nrm facing against d; eta = n1 / n2. */
function refract(dx: number, dy: number, nx: number, ny: number, eta: number): [number, number] {
  // Make the normal face the incoming ray.
  let cosI = -(dx * nx + dy * ny);
  if (cosI < 0) {
    nx = -nx;
    ny = -ny;
    cosI = -cosI;
  }
  const sinT2 = eta * eta * (1 - cosI * cosI);
  const cosT = Math.sqrt(Math.max(0, 1 - sinT2));
  return [eta * dx + (eta * cosI - cosT) * nx, eta * dy + (eta * cosI - cosT) * ny];
}

// ---------------------------------------------------------------------------
// The Airy function.

const AI_C1 = 0.355028053887817;
const AI_C2 = 0.258819403792807;
const SQRT_PI = Math.sqrt(Math.PI);

export function airyAi(x: number): number {
  if (x > 5) {
    const z = (2 / 3) * x * Math.sqrt(x);
    return (Math.exp(-z) / (2 * SQRT_PI * Math.pow(x, 0.25))) * (1 - 5 / (72 * z));
  }
  if (x < -7) {
    const zx = -x;
    const z = (2 / 3) * zx * Math.sqrt(zx);
    const ph = z + Math.PI / 4;
    return (Math.sin(ph) - (5 / (72 * z)) * Math.cos(ph)) / (SQRT_PI * Math.pow(zx, 0.25));
  }
  const x3 = x * x * x;
  let f = 1;
  let g = x;
  let tf = 1;
  let tg = x;
  for (let k = 0; k < 60; k++) {
    tf *= x3 / ((3 * k + 2) * (3 * k + 3));
    tg *= x3 / ((3 * k + 3) * (3 * k + 4));
    f += tf;
    g += tg;
    if (Math.abs(tf) < 1e-17 * Math.abs(f) && Math.abs(tg) < 1e-17 * Math.abs(g) + 1e-300) break;
  }
  return AI_C1 * f - AI_C2 * g;
}

// ---------------------------------------------------------------------------
// Colour.

/** CIE 1931 colour matching functions, Wyman, Sloan and Shirley's multi-lobe fit (2013). */
export function cmf(l: number): [number, number, number] {
  const g = (mu: number, s1: number, s2: number) => {
    const t = (l - mu) / (l < mu ? s1 : s2);
    return Math.exp(-0.5 * t * t);
  };
  const x = 1.056 * g(599.8, 37.9, 31.0) + 0.362 * g(442.0, 16.0, 26.7) - 0.065 * g(501.1, 20.4, 26.2);
  const y = 0.821 * g(568.8, 46.9, 40.5) + 0.286 * g(530.9, 16.3, 31.1);
  const z = 1.217 * g(437.0, 11.8, 36.0) + 0.681 * g(459.0, 26.0, 13.8);
  return [x, y, z];
}

/** Planck's law, unscaled. */
function planck(l: number, T: number): number {
  return 1 / (Math.pow(l, 5) * (Math.exp(1.4388e7 / (l * T)) - 1));
}

type Mat3 = [number, number, number, number, number, number, number, number, number];

function mul(a: Mat3, b: Mat3): Mat3 {
  const o = new Array(9).fill(0) as Mat3;
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[r * 3 + k] * b[k * 3 + c];
      o[r * 3 + c] = s;
    }
  return o;
}

function apply(m: Mat3, v: [number, number, number]): [number, number, number] {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

const XYZ_TO_SRGB: Mat3 = [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057];
const BRADFORD: Mat3 = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];
const BRADFORD_INV: Mat3 = [
  0.9869929, -0.1470543, 0.1599627, 0.4323053, 0.5183603, 0.0492912, -0.0085287, 0.0400428, 0.9684867,
];

/** Sunlight at each of LAMBDAS, weighted by the colour matching functions and converted to linear sRGB. */
interface Spectrum {
  /** Per wavelength: linear sRGB of that slice of sunlight, adapted so the whole sun is white (1, 1, 1). */
  rgb: Float64Array;
}

let spectrum: Spectrum | null = null;

/** Sunlight as a 5778 K black body, split into LAMBDAS and adapted so the whole sun reads as white. */
export function sunSpectrum(): Spectrum {
  if (spectrum) return spectrum;
  const xyz: [number, number, number][] = [];
  const white: [number, number, number] = [0, 0, 0];
  for (const l of LAMBDAS) {
    const p = planck(l, 5778);
    const [x, y, z] = cmf(l);
    const v: [number, number, number] = [x * p, y * p, z * p];
    xyz.push(v);
    white[0] += v[0];
    white[1] += v[1];
    white[2] += v[2];
  }
  // Bradford adaptation from the sun's white to D65.
  const src = apply(BRADFORD, white);
  const dst = apply(BRADFORD, [0.95047, 1, 1.08883]);
  const scale: Mat3 = [dst[0] / src[0], 0, 0, 0, dst[1] / src[1], 0, 0, 0, dst[2] / src[2]];
  const m = mul(XYZ_TO_SRGB, mul(BRADFORD_INV, mul(scale, BRADFORD)));
  const rgb = new Float64Array(LAMBDAS.length * 3);
  xyz.forEach((v, i) => {
    const c = apply(m, v);
    rgb[i * 3] = c[0];
    rgb[i * 3 + 1] = c[1];
    rgb[i * 3 + 2] = c[2];
  });
  spectrum = { rgb };
  return spectrum;
}

/** The linear sRGB colour of a single wavelength at unit luminance, pulled into gamut, for drawing curves. */
export function wavelengthColour(l: number): [number, number, number] {
  const [x, y, z] = cmf(l);
  const c = apply(XYZ_TO_SRGB, [x / y, 1, z / y]);
  return intoGamut(c[0], c[1], c[2]);
}

/** Pull a linear sRGB colour into gamut by mixing in grey of the same luminance. */
export function intoGamut(r: number, g: number, b: number): [number, number, number] {
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const lo = Math.min(r, g, b);
  if (lo >= 0 || Y <= 0) return [Math.max(0, r), Math.max(0, g), Math.max(0, b)];
  const s = Y / (Y - lo);
  return [Y + (r - Y) * s, Y + (g - Y) * s, Y + (b - Y) * s];
}

// ---------------------------------------------------------------------------
// Geometric optics: the light returned by one order, by brute force.

/**
 * Radiance per unit solid angle returned by order k at one wavelength, binned
 * by theta. Bins are `binDeg` wide from `fromDeg`. Rays are sampled evenly
 * across the drop's face; each bin holds the average over its width.
 */
export function geometricBins(
  k: number,
  lamNm: number,
  fromDeg: number,
  binDeg: number,
  bins: number,
  samples = 40000,
): Float64Array {
  const n = nWater(lamNm);
  const out = new Float64Array(bins);
  const from = (fromDeg * Math.PI) / 180;
  const bw = (binDeg * Math.PI) / 180;
  for (let j = 0; j < samples; j++) {
    const h = (j + 0.5) / samples;
    const th = viewAngle(deviation(k, n, h));
    const b = Math.floor((th - from) / bw);
    if (b < 0 || b >= bins) continue;
    const [s, p] = orderShare(k, h, n);
    out[b] += ((s + p) / 2) * h;
  }
  for (let b = 0; b < bins; b++) {
    const th = from + (b + 0.5) * bw;
    out[b] /= samples * bw * Math.max(Math.sin(th), 1e-4);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The full colour profile of rain, from the antisolar point outward.

export interface ProfileOptions {
  /** Drop diameter in millimetres. */
  diameterMm: number;
  /** Blur by the sun's half-degree disc. */
  sunDisc?: boolean;
  /** Which orders to include: reflected off the outside, one reflection, two. */
  orders?: [boolean, boolean, boolean];
  /** Extent and resolution, in degrees. */
  maxDeg?: number;
  stepDeg?: number;
}

export interface Profile {
  step: number;
  count: number;
  /** Linear sRGB, three per sample: light polarised along the bow (perpendicular to the scattering plane). */
  s: Float32Array;
  /** Linear sRGB, three per sample: light polarised across the bow. */
  p: Float32Array;
  /** Where the primary bow is brightest, in radians (NaN when it is left out). */
  peak: number;
}

const SUN_RADIUS = ((0.533 / 2) * Math.PI) / 180;
/** Fringe spacings (radians) below which the sun's disc washes the supernumeraries out. */
const FRINGE_LO = (0.09 * Math.PI) / 180;
const FRINGE_HI = (0.18 * Math.PI) / 180;

/** Overall scale, so a one-millimetre bow peaks near 1. */
const EXPOSURE = 1;

interface OrderConst {
  thetaR: number;
  A: number;
  Cs: number;
  Cp: number;
}

/** Envelope correction: true geometric radiance over the near-bow approximation, by angle from the bow. */
const envelopeCache = new Map<number, { step: number; g: Float64Array }>();

function envelope(k: number): { step: number; g: Float64Array } {
  const hit = envelopeCache.get(k);
  if (hit) return hit;
  const n = nWater(550);
  const h0 = rainbowImpact(k, n);
  const D0 = deviation(k, n, h0);
  const Dpp = deviationCurvature(k, n, h0);
  const thetaR = viewAngle(D0);
  const [s0, p0] = orderShare(k, h0, n);
  const F0 = (s0 + p0) / 2;
  const step = (0.05 * Math.PI) / 180;
  const count = Math.ceil(Math.PI / step) + 1;
  const g = new Float64Array(count);
  const solve = (lo: number, hi: number, target: number): number => {
    // theta(h) - target changes sign on [lo, hi].
    let flo = viewAngle(deviation(k, n, lo)) - target;
    for (let it = 0; it < 50; it++) {
      const mid = (lo + hi) / 2;
      const fm = viewAngle(deviation(k, n, mid)) - target;
      if (fm * flo <= 0) hi = mid;
      else {
        lo = mid;
        flo = fm;
      }
    }
    return (lo + hi) / 2;
  };
  const thA = viewAngle(deviation(k, n, 1e-6));
  const thB = viewAngle(deviation(k, n, 0.999999));
  for (let j = 0; j < count; j++) {
    const delta = j * step;
    if (j === 0) {
      g[j] = 1;
      continue;
    }
    // The lit side is inside the bow for k = 1 and outside it for k = 2.
    const theta = k === 1 ? thetaR - delta : thetaR + delta;
    if (theta <= 1e-4 || theta >= Math.PI) {
      g[j] = g[j - 1];
      continue;
    }
    let geo = 0;
    const inRange = (a: number, b: number) => (theta - a) * (theta - b) <= 0;
    if (inRange(thA, thetaR)) {
      const h = solve(1e-6, h0, theta);
      const [s, p] = orderShare(k, h, n);
      geo += (((s + p) / 2) * h) / (Math.sin(theta) * Math.abs(deviationSlope(k, n, h)));
    }
    if (inRange(thetaR, thB)) {
      const h = solve(h0, 0.999999, theta);
      const [s, p] = orderShare(k, h, n);
      geo += (((s + p) / 2) * h) / (Math.sin(theta) * Math.abs(deviationSlope(k, n, h)));
    }
    const near = (2 * F0 * h0) / (Math.sin(thetaR) * Math.sqrt(2 * Dpp * delta));
    g[j] = geo / near;
  }
  const e = { step, g };
  envelopeCache.set(k, e);
  return e;
}

/**
 * The radiance of sunlit rain at each angle from the antisolar point, as linear
 * sRGB for each polarisation. Orders 1 and 2 follow Airy's theory near the bow,
 * matched to geometric optics away from it; order 0 is the glare off the outside
 * of the drops.
 */
export function rainProfile(opts: ProfileOptions): Profile {
  const maxDeg = opts.maxDeg ?? 65;
  const stepDeg = opts.stepDeg ?? 0.01;
  const orders = opts.orders ?? [true, true, true];
  const step = (stepDeg * Math.PI) / 180;
  const count = Math.round(maxDeg / stepDeg) + 1;
  const a = (opts.diameterMm / 2) * 1e6; // radius in nanometres
  const spec = sunSpectrum();
  const accS = new Float64Array(count * 3);
  const accP = new Float64Array(count * 3);
  const dl = LAMBDAS.length;
  const smear = opts.sunDisc !== false;

  for (let li = 0; li < dl; li++) {
    const lam = LAMBDAS[li];
    const n = nWater(lam);
    // Real drops vary in size. Neighbouring wavelengths take sizes spread 15 per
    // cent either side, so each patch of colour averages over the spread at no
    // extra cost; it softens the higher supernumeraries as a spread of sizes does.
    const spread = 1 + 0.075 * (((li * 3) % 5) - 2);
    const ka = (TAU / lam) * a * spread;
    const cr = spec.rgb[li * 3];
    const cg = spec.rgb[li * 3 + 1];
    const cb = spec.rgb[li * 3 + 2];
    const consts: (OrderConst | null)[] = [null, null, null];
    for (const k of [1, 2]) {
      if (!orders[k]) continue;
      const h0 = rainbowImpact(k, n);
      const Dpp = deviationCurvature(k, n, h0);
      const thetaR = viewAngle(deviation(k, n, h0));
      const [Fs, Fp] = orderShare(k, h0, n);
      const A = Math.cbrt(ka * ka) * Math.cbrt(2 / Dpp);
      const base =
        (4 * Math.PI * h0 * Math.cbrt(ka)) / (Math.sin(thetaR) * Math.sqrt(2 * Dpp) * Math.pow(Dpp / 2, 1 / 6));
      consts[k] = { thetaR, A, Cs: base * Fs, Cp: base * Fp };
    }
    for (let j = 0; j < count; j++) {
      const theta = j * step;
      let ls = 0;
      let lp = 0;
      for (const k of [1, 2]) {
        const c = consts[k];
        if (!c) continue;
        const delta = k === 1 ? c.thetaR - theta : theta - c.thetaR;
        const z = delta * c.A;
        const ai = airyAi(-z);
        let ai2 = ai * ai;
        // Far inside, the fringes come closer than the sun's disc can resolve and
        // closer than the samples: use their average there, so they can't alias.
        if (smear && z > 4) {
          const period = Math.PI / Math.sqrt(z) / c.A;
          const t = (period - FRINGE_LO) / (FRINGE_HI - FRINGE_LO);
          if (t < 1) {
            const avg = 1 / (2 * Math.PI * Math.sqrt(z));
            const u = t <= 0 ? 0 : t * t * (3 - 2 * t);
            ai2 = avg + (ai2 - avg) * u;
          }
        }
        let g = 1;
        if (delta > 0) {
          const env = envelope(k);
          const x = delta / env.step;
          const i0 = Math.floor(x);
          if (i0 + 1 < env.g.length) g = env.g[i0] + (env.g[i0 + 1] - env.g[i0]) * (x - i0);
          else g = env.g[env.g.length - 1];
        }
        const w = ai2 * g;
        ls += c.Cs * w;
        lp += c.Cp * w;
      }
      if (ls === 0 && lp === 0) continue;
      const o = j * 3;
      accS[o] += ls * cr;
      accS[o + 1] += ls * cg;
      accS[o + 2] += ls * cb;
      accP[o] += lp * cr;
      accP[o + 1] += lp * cg;
      accP[o + 2] += lp * cb;
    }
  }
  // The spectrum's slices sum to white, so this is the only scale.
  const norm = EXPOSURE;
  // Order 0: sunlight glancing off the outside, the same at every wavelength.
  if (orders[0]) {
    const n = nWater(550);
    for (let j = 0; j < count; j++) {
      const theta = j * step;
      const [rs, rp] = fresnel(Math.sin(theta / 2), n);
      const o = j * 3;
      for (let c = 0; c < 3; c++) {
        accS[o + c] += rs / 4;
        accP[o + c] += rp / 4;
      }
    }
  }
  for (let i = 0; i < accS.length; i++) {
    accS[i] *= norm;
    accP[i] *= norm;
  }
  let s: Float64Array = accS;
  let p: Float64Array = accP;
  if (opts.sunDisc !== false) {
    s = blur(accS, count, step);
    p = blur(accP, count, step);
  }
  const outS = new Float32Array(count * 3);
  const outP = new Float32Array(count * 3);
  for (let j = 0; j < count; j++) {
    const o = j * 3;
    const cs = intoGamut(s[o], s[o + 1], s[o + 2]);
    const cp = intoGamut(p[o], p[o + 1], p[o + 2]);
    outS[o] = cs[0];
    outS[o + 1] = cs[1];
    outS[o + 2] = cs[2];
    outP[o] = cp[0];
    outP[o + 1] = cp[1];
    outP[o + 2] = cp[2];
  }
  // Locate the primary's peak.
  let peak = NaN;
  if (orders[1]) {
    let best = -1;
    const lo = Math.round((30 * Math.PI) / 180 / step);
    const hi = Math.min(count - 1, Math.round((44 * Math.PI) / 180 / step));
    for (let j = lo; j <= hi; j++) {
      const o = j * 3;
      const Y =
        0.2126 * (outS[o] + outP[o]) + 0.7152 * (outS[o + 1] + outP[o + 1]) + 0.0722 * (outS[o + 2] + outP[o + 2]);
      if (Y > best) {
        best = Y;
        peak = j * step;
      }
    }
  }
  return { step, count, s: outS, p: outP, peak };
}

/** Convolve three interleaved channels with the sun's disc. */
function blur(src: Float64Array, count: number, step: number): Float64Array {
  const half = Math.ceil(SUN_RADIUS / step);
  const w: number[] = [];
  let sum = 0;
  for (let i = -half; i <= half; i++) {
    const u = (i * step) / SUN_RADIUS;
    const v = u * u < 1 ? Math.sqrt(1 - u * u) : 0;
    w.push(v);
    sum += v;
  }
  for (let i = 0; i < w.length; i++) w[i] /= sum;
  const out = new Float64Array(src.length);
  for (let j = 0; j < count; j++) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = -half; i <= half; i++) {
      const q = Math.min(count - 1, Math.abs(j + i));
      const wt = w[i + half];
      r += src[q * 3] * wt;
      g += src[q * 3 + 1] * wt;
      b += src[q * 3 + 2] * wt;
    }
    out[j * 3] = r;
    out[j * 3 + 1] = g;
    out[j * 3 + 2] = b;
  }
  return out;
}

/** Look up a profile at an angle; writes linear sRGB for s and p into out[0..5]. */
export function sampleProfile(pr: Profile, theta: number, out: Float32Array): void {
  let x = theta / pr.step;
  if (x < 0) x = 0;
  const max = pr.count - 1;
  if (x >= max) x = max - 1e-6;
  const i = Math.floor(x);
  const f = x - i;
  const o = i * 3;
  for (let c = 0; c < 3; c++) {
    out[c] = pr.s[o + c] + (pr.s[o + 3 + c] - pr.s[o + c]) * f;
    out[3 + c] = pr.p[o + c] + (pr.p[o + 3 + c] - pr.p[o + c]) * f;
  }
}

// ---------------------------------------------------------------------------
// Display.

/** Soft shoulder above 0.8, then the sRGB transfer curve, to 0..255. */
const ENCODE_SIZE = 4096;
const ENCODE_MAX = 3;
const encodeTable = new Uint8ClampedArray(ENCODE_SIZE + 1);
for (let i = 0; i <= ENCODE_SIZE; i++) {
  let x = (i / ENCODE_SIZE) * ENCODE_MAX;
  if (x > 0.8) x = 0.8 + 0.2 * (1 - Math.exp(-(x - 0.8) / 0.2));
  const v = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  encodeTable[i] = Math.round(v * 255);
}

export function encode(x: number): number {
  if (x <= 0) return 0;
  if (x >= ENCODE_MAX) return encodeTable[ENCODE_SIZE];
  return encodeTable[Math.round((x / ENCODE_MAX) * ENCODE_SIZE)];
}

/** sRGB 0..255 to linear. */
export function decode(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
