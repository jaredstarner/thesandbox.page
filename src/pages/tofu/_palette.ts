// Map colours. Scripts are tinted by the part of the world they come from, the
// way a political map tints countries; age runs from deep blue for 1993 to
// orange for this year's additions.

export type RGB = [number, number, number];

const hexRgb = (h: string): RGB => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];

export const SHEET: RGB = hexRgb('#f8f5ee');
export const INK: RGB = hexRgb('#1f1d1a');
export const TOFU: RGB = hexRgb('#dd4327');
export const CREAM: RGB = hexRgb('#fbf3e9');
export const QUIET: RGB = hexRgb('#cfd3d1');
export const PRIVATE: RGB = hexRgb('#dcd6c9');
export const SURROGATE: RGB = hexRgb('#c9c2b3');
const DRAWN: RGB = hexRgb('#e7e1d3');

export const REGIONS: { id: string; label: string; color: string }[] = [
  { id: 'europe', label: 'Europe', color: '#86acd6' },
  { id: 'westasia', label: 'West Asia', color: '#83c39b' },
  { id: 'southasia', label: 'South Asia', color: '#efad5f' },
  { id: 'seasia', label: 'Southeast Asia', color: '#e6cd5c' },
  { id: 'eastasia', label: 'East Asia', color: '#e98b96' },
  { id: 'centralasia', label: 'Central & North Asia', color: '#b29cd6' },
  { id: 'africa', label: 'Africa', color: '#d9896a' },
  { id: 'americas', label: 'The Americas', color: '#63bfbb' },
  { id: 'ancient', label: 'Ancient scripts', color: '#c7b184' },
  { id: 'notation', label: 'Braille, shorthand, sign', color: '#a5b765' },
  { id: 'symbols', label: 'Symbols, digits, emoji', color: '#bab5aa' },
  { id: 'marks', label: 'Shared accents', color: '#d3cdc1' },
  { id: 'other', label: 'Other', color: '#cccccc' },
];

const regionRgb = new Map(REGIONS.map((r) => [r.id, hexRgb(r.color)]));

const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];
export { mixRgb };

/** Each script gets its region's colour, nudged lighter or darker so neighbours part. */
export function scriptTints(scripts: { name: string; region: string }[]): RGB[] {
  const seen = new Map<string, number>();
  return scripts.map((s) => {
    const base = regionRgb.get(s.region) ?? regionRgb.get('other')!;
    const n = seen.get(s.region) ?? 0;
    seen.set(s.region, n + 1);
    // Cycle through five shades in ship order of the region's scripts.
    const shade = [0, 0.16, -0.1, 0.28, -0.18][n % 5];
    return shade >= 0 ? mixRgb(base, [255, 255, 255], shade) : mixRgb(base, [40, 36, 30], -shade);
  });
}

/** On the Your fonts view a drawn character keeps a faint trace of its script's colour. */
export const drawnTint = (script: RGB): RGB => mixRgb(DRAWN, script, 0.1);

const RAMP = ['#24375e', '#2b6688', '#2f9488', '#7fb46a', '#d7c255', '#f29a3f', '#e8562a'].map(hexRgb);

/** Colour for the a-th of n releases. */
export function ageTint(a: number, n: number): RGB {
  const t = n <= 1 ? 1 : (a - 1) / (n - 1);
  const x = t * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  return mixRgb(RAMP[i], RAMP[i + 1], x - i);
}

export const rampCss = (): string =>
  `linear-gradient(90deg, ${RAMP.map((c, i) => `rgb(${c.join(' ')}) ${((i / (RAMP.length - 1)) * 100).toFixed(1)}%`).join(', ')})`;
