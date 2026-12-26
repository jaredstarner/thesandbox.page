// /topple/: the colours toppling dominoes come in, and the order a rainbow
// line steps through them.

export interface Colour {
  id: string;
  name: string;
  hex: string;
}

export const PALETTE: Colour[] = [
  { id: 'red', name: 'Red', hex: '#d3242c' },
  { id: 'orange', name: 'Orange', hex: '#f06a1d' },
  { id: 'yellow', name: 'Yellow', hex: '#f6c418' },
  { id: 'lime', name: 'Lime', hex: '#8cc63e' },
  { id: 'green', name: 'Green', hex: '#17924a' },
  { id: 'teal', name: 'Teal', hex: '#11a19c' },
  { id: 'sky', name: 'Sky', hex: '#2ea3df' },
  { id: 'blue', name: 'Blue', hex: '#1f48b0' },
  { id: 'purple', name: 'Purple', hex: '#6a3b9f' },
  { id: 'pink', name: 'Pink', hex: '#ee5ca4' },
  { id: 'white', name: 'White', hex: '#f3f0e8' },
  { id: 'black', name: 'Black', hex: '#1c1c20' },
];

export const WHITE = 10;
export const BLACK = 11;

/** Palette indices a rainbow line runs through, a band at a time. */
export const RAINBOW = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export const hexToRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** The palette as linear RGB, flat, for a shader uniform. */
export function paletteLinear(): Float32Array {
  const out = new Float32Array(PALETTE.length * 3);
  PALETTE.forEach((c, i) => {
    const [r, g, b] = hexToRgb(c.hex);
    out[i * 3] = toLinear(r);
    out[i * 3 + 1] = toLinear(g);
    out[i * 3 + 2] = toLinear(b);
  });
  return out;
}

/** CIE Lab for an sRGB colour, for matching picture pixels to a domino colour. */
export function toLab(r: number, g: number, b: number): [number, number, number] {
  const R = toLinear(r);
  const G = toLinear(g);
  const B = toLinear(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  const fx = f(X);
  const fy = f(Y);
  const fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const LABS = PALETTE.map((c) => toLab(...hexToRgb(c.hex)));

/** The nearest domino colour to an sRGB colour (0 to 1 channels). */
export function nearestColour(r: number, g: number, b: number): number {
  const [L, A, B] = toLab(r, g, b);
  let best = 0;
  let bestD = Infinity;
  LABS.forEach(([l, a, bb], i) => {
    const d = (l - L) ** 2 + (a - A) ** 2 + (bb - B) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
