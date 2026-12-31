// Thin-film interference for a free-standing soap film: air, a sheet of soapy water, air. The reflections
// from the front face and the back face interfere; which wavelengths survive depends on the thickness and
// the angle. Everything here is worked out per wavelength and folded into colour with the CIE 1931
// observer, so the film's colours on the page are the ones the physics gives.

/** Thickest film in the lookup table, in nanometres. Thicker films wash out to white anyway. */
export const H_MAX = 2400;
/** Samples along thickness and along the cosine of the incidence angle. */
export const LUT_H = 600;
export const LUT_C = 16;

const L0 = 380;
const L1 = 780;
const DL = 4;

/** Refractive index of the soap solution, a Cauchy fit for water. */
export function nFilm(lamNm: number): number {
  return 1.324 + 3046 / (lamNm * lamNm);
}

/**
 * Reflectance of a free-standing film of thickness h (nm) at one wavelength, for unpolarised light arriving
 * at cosI to the normal. Airy's sum over every internal bounce, averaged over s and p polarisation.
 */
export function filmReflectance(h: number, cosI: number, lamNm: number): number {
  const n = nFilm(lamNm);
  const sinI2 = 1 - cosI * cosI;
  const cosT = Math.sqrt(Math.max(0, 1 - sinI2 / (n * n)));
  const rs = (cosI - n * cosT) / (cosI + n * cosT);
  const rp = (n * cosI - cosT) / (n * cosI + cosT);
  const cd = Math.cos((4 * Math.PI * n * h * cosT) / lamNm);
  const airy = (r: number) => {
    const r2 = r * r;
    return (2 * r2 * (1 - cd)) / (1 + r2 * r2 - 2 * r2 * cd);
  };
  return 0.5 * (airy(rs) + airy(rp));
}

/** CIE 1931 colour matching functions, Wyman, Sloan and Shirley's multi-lobe fit (2013). */
function cmf(l: number): [number, number, number] {
  const g = (mu: number, s1: number, s2: number) => {
    const t = (l - mu) / (l < mu ? s1 : s2);
    return Math.exp(-0.5 * t * t);
  };
  const x = 1.056 * g(599.8, 37.9, 31.0) + 0.362 * g(442.0, 16.0, 26.7) - 0.065 * g(501.1, 20.4, 26.2);
  const y = 0.821 * g(568.8, 46.9, 40.5) + 0.286 * g(530.9, 16.3, 31.1);
  const z = 1.217 * g(437.0, 11.8, 36.0) + 0.681 * g(459.0, 26.0, 13.8);
  return [x, y, z];
}

/** Planck's law, unscaled: the studio's softbox as a 5600 K source. */
function planck(l: number, T: number): number {
  return 1 / (Math.pow(l, 5) * (Math.exp(1.4388e7 / (l * T)) - 1));
}

const XYZ_TO_SRGB = [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057];

interface Weights {
  lams: number[];
  /** Linear sRGB contribution of each wavelength slice, scaled so a perfect mirror reads (1, 1, 1). */
  rgb: Float64Array;
}

let weights: Weights | null = null;

function spectralWeights(): Weights {
  if (weights) return weights;
  const lams: number[] = [];
  for (let l = L0; l <= L1; l += DL) lams.push(l);
  const xyz = lams.map((l) => {
    const p = planck(l, 5600);
    const [x, y, z] = cmf(l);
    return [x * p, y * p, z * p];
  });
  const white = [0, 0, 0];
  for (const v of xyz) {
    white[0] += v[0];
    white[1] += v[1];
    white[2] += v[2];
  }
  // Von Kries in XYZ: the light source is white, as a camera balanced for it would show it.
  const target = [0.95047, 1, 1.08883];
  const k = [target[0] / white[0], target[1] / white[1], target[2] / white[2]];
  const rgb = new Float64Array(lams.length * 3);
  xyz.forEach((v, i) => {
    const X = v[0] * k[0];
    const Y = v[1] * k[1];
    const Z = v[2] * k[2];
    rgb[i * 3] = XYZ_TO_SRGB[0] * X + XYZ_TO_SRGB[1] * Y + XYZ_TO_SRGB[2] * Z;
    rgb[i * 3 + 1] = XYZ_TO_SRGB[3] * X + XYZ_TO_SRGB[4] * Y + XYZ_TO_SRGB[5] * Z;
    rgb[i * 3 + 2] = XYZ_TO_SRGB[6] * X + XYZ_TO_SRGB[7] * Y + XYZ_TO_SRGB[8] * Z;
  });
  weights = { lams, rgb };
  return weights;
}

/** Pull a linear sRGB colour into gamut by mixing in grey of the same luminance. */
function intoGamut(r: number, g: number, b: number): [number, number, number] {
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const lo = Math.min(r, g, b);
  if (lo >= 0 || Y <= 0) return [Math.max(0, r), Math.max(0, g), Math.max(0, b)];
  const s = Y / (Y - lo);
  return [Y + (r - Y) * s, Y + (g - Y) * s, Y + (b - Y) * s];
}

/** The film's reflected colour as linear sRGB reflectance (a white mirror would be 1, 1, 1). */
export function filmColour(h: number, cosI: number): [number, number, number] {
  const w = spectralWeights();
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < w.lams.length; i++) {
    const R = filmReflectance(h, cosI, w.lams[i]);
    r += R * w.rgb[i * 3];
    g += R * w.rgb[i * 3 + 1];
    b += R * w.rgb[i * 3 + 2];
  }
  return intoGamut(r, g, b);
}

/**
 * The lookup table the film shader reads: LUT_H thicknesses from 0 to H_MAX across, LUT_C incidence
 * cosines from grazing to head-on down, RGBA float linear reflectance.
 */
export function buildLut(): Float32Array {
  const out = new Float32Array(LUT_H * LUT_C * 4);
  for (let j = 0; j < LUT_C; j++) {
    const c = 0.02 + (0.98 * j) / (LUT_C - 1);
    for (let i = 0; i < LUT_H; i++) {
      const h = (H_MAX * i) / (LUT_H - 1);
      const [r, g, b] = filmColour(h, c);
      const o = (j * LUT_H + i) * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 1;
    }
  }
  return out;
}

/** Linear to sRGB-encoded, 0..1. */
export function encode(v: number): number {
  const x = Math.min(1, Math.max(0, v));
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];

/**
 * A name for the colour a film of this thickness shows head-on, with its interference order: the colours
 * repeat, paler each time, every time twice the optical thickness passes another wavelength or so.
 */
export function colourName(h: number): string {
  if (h < 32) return 'black film';
  const [r, g, b] = filmColour(h, 1);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max > 0 ? (max - min) / max : 0;
  const order = Math.floor(h / 205);
  const ord = order < ORDINALS.length ? `${ORDINALS[order]}-order ` : 'high-order ';
  if (h < 75) return 'grey';
  if (h < 115) return 'silver white';
  if (sat < 0.12) return h > 600 ? 'pale, washed-out pastels' : `${ord}silver white`;
  let hue = 0;
  const d = max - min;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  const names: [number, string][] = [
    [15, 'red'],
    [38, 'orange'],
    [65, 'yellow'],
    [95, 'yellow-green'],
    [160, 'green'],
    [195, 'turquoise'],
    [250, 'blue'],
    [285, 'indigo'],
    [330, 'magenta'],
    [361, 'red'],
  ];
  const name = names.find(([lim]) => hue < lim)?.[1] ?? 'red';
  const pale = h > 900 ? 'pale ' : '';
  return `${ord}${pale}${name}`;
}
