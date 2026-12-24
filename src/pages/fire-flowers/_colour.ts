// /fire-flowers/: the colour of each star worked out from what it emits. A
// coloured star glows in the molecular bands of its metal chloride (strontium
// monochloride's reds, barium monochloride's greens, copper(I) chloride's
// blues), over a little incandescence from hot particles; sparks are plain
// incandescence. Spectra go through the CIE 1931 observer to linear sRGB.

import type { Colour } from './_shell';

export type RGB = [number, number, number];

// Wyman, Sloan and Shirley's multi-lobe fit to the CIE 1931 2-degree observer.
const lobe = (l: number, mu: number, s1: number, s2: number): number => {
  const t = (l - mu) / (l < mu ? s1 : s2);
  return Math.exp(-0.5 * t * t);
};
const xBar = (l: number) =>
  1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2);
const yBar = (l: number) => 0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1);
const zBar = (l: number) => 1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8);

/** Planck's law, unnormalized, at wavelength l (nm). */
const planck = (l: number, t: number): number => 1 / (l ** 5 * (Math.exp(1.4388e7 / (l * t)) - 1));

type Spectrum = (l: number) => number;

/** Bands as [from nm, to nm, weight], plus a little incandescence. */
function bands(list: [number, number, number][], glowT = 0, glow = 0): Spectrum {
  const at560 = glowT ? planck(560, glowT) : 1;
  return (l) => {
    let e = 0;
    for (const [a, b, w] of list) {
      // Soft-edged band, so it reads as a band rather than a box.
      const mid = (a + b) / 2;
      const half = (b - a) / 2 + 0.8;
      const d = Math.abs(l - mid) - half;
      e += w * (d <= 0 ? 1 : Math.exp(-(d * d) / 3));
    }
    if (glow) e += (glow * planck(l, glowT)) / at560;
    return e;
  };
}

function toRgb(s: Spectrum): RGB {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let l = 380; l <= 780; l += 1) {
    const e = s(l);
    x += e * xBar(l);
    y += e * yBar(l);
    z += e * zBar(l);
  }
  if (y <= 0) return [0, 0, 0];
  x /= y;
  z /= y;
  y = 1;
  let r = 3.2406 * x - 1.5372 * y - 0.4986 * z;
  let g = -0.9689 * x + 1.8758 * y + 0.0415 * z;
  let b = 0.0557 * x - 0.204 * y + 1.057 * z;
  // Out of gamut: blend toward grey of the same luminance until nothing is negative.
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const lo = Math.min(r, g, b);
  if (lo < 0) {
    const t = -lo / (lum - lo);
    r += (lum - r) * t;
    g += (lum - g) * t;
    b += (lum - b) * t;
  }
  const n = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / n, g / n, b / n];
}

const SRCL: [number, number, number][] = [
  [617, 623, 1],
  [627, 635, 1.2],
  [640, 646, 0.8],
  [600, 613, 0.55],
];
const CUCL: [number, number, number][] = [
  [420, 427, 0.8],
  [428, 436, 1],
  [440, 446, 0.9],
  [449, 456, 0.7],
  [460, 475, 0.4],
  [476, 489, 0.3],
  [490, 530, 0.12],
];

const SPECTRA: Record<Colour, Spectrum | null> = {
  red: bands(SRCL, 2000, 0.04),
  orange: bands(
    [
      [591, 599, 1],
      [603, 608, 0.8],
      [618, 624, 0.25],
    ],
    2000,
    0.05,
  ),
  yellow: bands([[588.6, 589.6, 3]], 2800, 0.55),
  green: bands(
    [
      [511, 515, 1],
      [524, 528, 1],
      [530, 533, 0.7],
      [487, 489, 0.15],
    ],
    2000,
    0.03,
  ),
  blue: bands(CUCL, 3000, 0.05),
  purple: bands([...SRCL.map(([a, b, w]) => [a, b, w * 0.5] as [number, number, number]), ...CUCL], 2000, 0.03),
  white: (l) => planck(l, 5200) / planck(560, 5200),
  gold: (l) => planck(l, 1950) / planck(560, 1950),
  silver: (l) => planck(l, 4300) / planck(560, 4300),
  dark: null,
};

/** How bright each burns, against red. Blue is famously dim. */
const POWER: Record<Colour, number> = {
  red: 1,
  orange: 1.25,
  yellow: 1.25,
  green: 1.3,
  blue: 0.62,
  purple: 0.7,
  white: 2.4,
  gold: 0.9,
  silver: 1.6,
  dark: 0,
};

/** Linear sRGB light of each star colour, luminance scaled by its power. */
export const LIGHT: Record<Colour, RGB> = Object.fromEntries(
  (Object.keys(SPECTRA) as Colour[]).map((c) => {
    const s = SPECTRA[c];
    if (!s) return [c, [0, 0, 0]];
    const [r, g, b] = toRgb(s);
    const p = POWER[c];
    return [c, [r * p, g * p, b * p]];
  }),
) as Record<Colour, RGB>;

/** Incandescence from 1000 K to 5600 K, luminance 1, in 64 steps. */
const BODY_LO = 1000;
const BODY_HI = 5600;
const BODY = Array.from({ length: 64 }, (_, i) => {
  const t = BODY_LO + ((BODY_HI - BODY_LO) * i) / 63;
  return toRgb((l) => planck(l, t) / planck(560, t));
});

export function body(t: number): RGB {
  const f = Math.min(63, Math.max(0, ((t - BODY_LO) / (BODY_HI - BODY_LO)) * 63));
  const i = Math.min(62, Math.floor(f));
  const u = f - i;
  const a = BODY[i];
  const b = BODY[i + 1];
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

/** Packed incandescence table for fast lookups in the particle loop: 64 x RGB. */
export const BODY_TABLE = new Float32Array(BODY.flat());
export const BODY_RANGE = [BODY_LO, BODY_HI] as const;
