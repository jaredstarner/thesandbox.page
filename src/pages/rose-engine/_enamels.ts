// Translucent enamels, as absorbance per millimetre of glass (natural log, per
// red, green, blue). Light crosses the glass twice, down to the metal and back,
// so a groove under deeper glass reads darker and richer than the ridge beside it.

export interface Enamel {
  id: string;
  name: string;
  /** Absorbance per mm, per channel. */
  absorb: [number, number, number];
  /** Milkiness per mm: opalescent glass scatters some light back before it reaches the metal. */
  scatter: number;
  /** Swatch colour for the jar. */
  swatch: string;
}

// Colour after a path of `mm` through the glass: absorb = -ln(T) / mm.
const tint = (t: [number, number, number], mm = 0.25): [number, number, number] =>
  t.map((v) => -Math.log(v) / mm) as [number, number, number];

export const ENAMELS: Enamel[] = [
  { id: 'cobalt', name: 'Cobalt', absorb: tint([0.06, 0.2, 0.86]), scatter: 0, swatch: '#1f47b8' },
  { id: 'emerald', name: 'Emerald', absorb: tint([0.1, 0.6, 0.3]), scatter: 0, swatch: '#16835a' },
  { id: 'ruby', name: 'Gold ruby', absorb: tint([0.88, 0.1, 0.24]), scatter: 0, swatch: '#c01b46' },
  { id: 'amethyst', name: 'Amethyst', absorb: tint([0.52, 0.22, 0.74]), scatter: 0, swatch: '#7d3fa6' },
  { id: 'sky', name: 'Sky', absorb: tint([0.42, 0.74, 0.95]), scatter: 0, swatch: '#6eaee6' },
  { id: 'salmon', name: 'Salmon', absorb: tint([0.95, 0.52, 0.42]), scatter: 0, swatch: '#ef8a72' },
  { id: 'citrine', name: 'Citrine', absorb: tint([0.95, 0.76, 0.18]), scatter: 0, swatch: '#e9b52c' },
  { id: 'smoke', name: 'Smoke', absorb: tint([0.42, 0.37, 0.33]), scatter: 0, swatch: '#6e6158' },
  { id: 'oyster', name: 'Oyster', absorb: tint([0.93, 0.87, 0.83]), scatter: 5, swatch: '#ead9d2' },
  { id: 'flux', name: 'Clear flux', absorb: tint([0.97, 0.955, 0.9]), scatter: 0, swatch: '#efe6cf' },
];

export const enamelById = (id: string): Enamel => ENAMELS.find((e) => e.id === id) ?? ENAMELS[0];

/** Glass laid down by one firing, mm. */
export const COAT = 0.035;
export const MAX_COATS = 6;
