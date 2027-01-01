// The Moon's edge is not a circle: mountains and valleys along the limb stand a
// second or two of arc proud of the mean. In the last seconds before totality
// the Sun shows through the valleys only, as Baily's beads. This module makes a
// limb profile and integrates how much of the photosphere shows past it.

/** Samples around the limb, by position angle from north through east. */
export const LIMB_N = 2048;

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Limb heights as a fraction of the Moon's radius. A red spectrum of ridges,
 * plus a scatter of sharper valleys, scaled so the relief runs to about ±2.4
 * arcseconds on a Moon 1,020 arcseconds across.
 */
export function makeLimb(seed = 20270802): Float32Array {
  const rnd = mulberry(seed);
  const out = new Float32Array(LIMB_N);
  const harmonics: [number, number, number][] = [];
  for (let n = 4; n <= 640; n++) harmonics.push([n, Math.pow(n, -1.05) * (0.6 + rnd()), rnd() * Math.PI * 2]);
  for (let i = 0; i < LIMB_N; i++) {
    const th = (i / LIMB_N) * Math.PI * 2;
    let v = 0;
    for (const [n, a, p] of harmonics) v += a * Math.sin(n * th + p);
    out[i] = v;
  }
  // Valleys: narrow dips, where beads will shine longest.
  for (let j = 0; j < 64; j++) {
    const c = rnd() * LIMB_N;
    const w = 1.5 + rnd() * 4;
    const depth = 0.25 + rnd() * 0.55;
    for (let i = 0; i < LIMB_N; i++) {
      let d = Math.abs(i - c);
      d = Math.min(d, LIMB_N - d);
      out[i] -= depth * Math.exp(-(d * d) / (w * w));
    }
  }
  let mean = 0;
  for (const v of out) mean += v;
  mean /= LIMB_N;
  let rms = 0;
  for (let i = 0; i < LIMB_N; i++) {
    out[i] -= mean;
    rms += out[i] * out[i];
  }
  rms = Math.sqrt(rms / LIMB_N);
  const scale = 0.00085 / rms;
  for (let i = 0; i < LIMB_N; i++) out[i] *= scale;
  return out;
}

export function limbAt(limb: Float32Array, pa: number): number {
  const f = (((pa / (Math.PI * 2)) % 1) + 1) % 1;
  const x = f * LIMB_N;
  const i = Math.floor(x);
  const a = limb[i % LIMB_N];
  const b = limb[(i + 1) % LIMB_N];
  return a + (b - a) * (x - i);
}

export interface Bead {
  /** Offset from the Sun's centre, in solar radii: east, north. */
  e: number;
  n: number;
  /** Share of the whole Sun's light. */
  flux: number;
}

export interface Sunlight {
  /** Fraction of the uneclipsed Sun's light still arriving. */
  flux: number;
  /** The brightest separate pieces of photosphere, brightest first. */
  beads: Bead[];
}

const U = 0.6; // linear limb darkening
const NORM = Math.PI * (1 - U / 3);
const RAYS = 2880;
const GL = [
  [-0.861136, 0.347855],
  [-0.339981, 0.652145],
  [0.339981, 0.652145],
  [0.861136, 0.347855],
];

/**
 * Light from the photosphere past the Moon. The Sun is a unit disc at the
 * origin; the Moon's centre sits `sep` solar radii away at position angle `pa`,
 * radius `k` solar radii, with the limb profile on top.
 */
export function sunlight(sep: number, pa: number, k: number, limb: Float32Array, maxBeads = 8): Sunlight {
  const mx = sep * Math.sin(pa);
  const my = sep * Math.cos(pa);
  const c = mx * mx + my * my - 1;
  // Outside the Sun altogether (well clear of the highest peak): full light.
  if (sep >= 1 + k * 1.004) return { flux: 1, beads: [{ e: 0, n: 0, flux: 1 }] };
  let total = 0;
  const bins: { f: number; e: number; n: number }[] = [];
  for (let j = 0; j < RAYS; j++) {
    const th = ((j + 0.5) / RAYS) * Math.PI * 2;
    const wx = Math.sin(th);
    const wy = Math.cos(th);
    const b = mx * wx + my * wy;
    const disc = b * b - c;
    let f = 0;
    let ce = 0;
    let cn = 0;
    if (disc > 0) {
      const s = Math.sqrt(disc);
      const out = -b + s;
      const inn = Math.max(0, -b - s);
      const r = k * (1 + limbAt(limb, th));
      const lo = Math.max(inn, r);
      if (out > lo) {
        const half = (out - lo) / 2;
        const mid = (out + lo) / 2;
        for (const [x, w] of GL) {
          const rho = mid + half * x;
          const px = mx + rho * wx;
          const py = my + rho * wy;
          const mu = Math.sqrt(Math.max(0, 1 - px * px - py * py));
          const val = w * half * rho * (1 - U * (1 - mu));
          f += val;
          ce += val * px;
          cn += val * py;
        }
        f *= (Math.PI * 2) / RAYS;
        ce *= (Math.PI * 2) / RAYS;
        cn *= (Math.PI * 2) / RAYS;
      }
    }
    total += f;
    bins.push({ f, e: ce, n: cn });
  }
  const flux = Math.min(1, total / NORM);
  if (flux <= 0) return { flux: 0, beads: [] };
  // Group neighbouring lit rays into pieces of photosphere.
  let start = bins.findIndex((x) => x.f <= 0);
  if (start < 0) start = 0;
  const beads: Bead[] = [];
  let cur: { f: number; e: number; n: number } | null = null;
  for (let i = 0; i <= RAYS; i++) {
    const x = bins[(start + i) % RAYS];
    if (x.f > 0 && i < RAYS) {
      if (!cur) cur = { f: 0, e: 0, n: 0 };
      cur.f += x.f;
      cur.e += x.e;
      cur.n += x.n;
    } else if (cur) {
      beads.push({ e: cur.e / cur.f, n: cur.n / cur.f, flux: cur.f / NORM });
      cur = null;
    }
  }
  beads.sort((a, b) => b.flux - a.flux);
  return { flux, beads: beads.slice(0, maxBeads) };
}

/** Limb darkening's share of the disc, for callers that want the same normalization. */
export const SUN_DISC_FLUX = NORM;
