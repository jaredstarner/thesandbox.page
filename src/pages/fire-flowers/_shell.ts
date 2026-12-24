// /fire-flowers/: what a shell is made of. A round shell is a paper ball
// packed with a ring of stars against its wall, up to two smaller rings of
// stars inside (the pistils), and burst charge filling every gap. Each star is
// rolled up in layers, outside first, and burns from the outside in, so the
// layers are its colours in order.

export type Size = 3 | 5 | 10;
export type Effect = 'peony' | 'chrysanthemum' | 'willow' | 'kamuro' | 'strobe' | 'glitter' | 'crackle' | 'crossette';
export type Colour = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'white' | 'gold' | 'silver' | 'dark';
export type Pattern = 'sphere' | 'ring' | 'saturn' | 'heart' | 'smile';
export type Rise = 'fuse' | 'tail' | 'whistle';

export interface Ring {
  effect: Effect;
  /** Outside first. */
  colours: Colour[];
}

export interface Shell {
  size: Size;
  pattern: Pattern;
  /** Burst charge, 0 (weak) to 9 (strong). */
  charge: number;
  rise: Rise;
  /** Outer stars, then pistils. */
  rings: Ring[];
}

export interface SizeInfo {
  name: string;
  /** Shell diameter, cm. */
  cm: number;
  /** How wide it opens, m. */
  burst: number;
  /** Where it opens, m. */
  height: number;
  /** Shell mass, kg. */
  mass: number;
  /** Outer star diameter, mm. */
  star: number;
  /** Paper wall, mm. */
  wall: number;
}

// Opening sizes and heights as Japanese makers quote them for round shells.
export const SIZES: Record<Size, SizeInfo> = {
  3: { name: 'No. 3', cm: 9, burst: 60, height: 120, mass: 0.2, star: 9, wall: 4 },
  5: { name: 'No. 5', cm: 15, burst: 170, height: 190, mass: 1.1, star: 14, wall: 7 },
  10: { name: 'No. 10', cm: 30, burst: 320, height: 330, mass: 8.5, star: 22, wall: 12 },
};

export interface EffectInfo {
  name: string;
  letter: string;
  blurb: string;
  /** Colours it can be rolled in; the first is the default. */
  palette: Colour[];
  /** Most colour layers a star of this kind can carry. */
  layers: number;
  /** Radial burn rate, mm/s: slower burns longer. */
  rate: number;
}

const COLOURED: Colour[] = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'white', 'dark'];

export const EFFECTS: Record<Effect, EffectInfo> = {
  peony: {
    name: 'Peony',
    letter: 'p',
    blurb: 'Bare coloured stars with no tail: points of colour that change all at once, layer by layer.',
    palette: COLOURED,
    layers: 3,
    rate: 3.6,
  },
  chrysanthemum: {
    name: 'Chrysanthemum',
    letter: 'c',
    blurb: 'Coloured stars mixed with charcoal, so every one draws a line of gold sparks behind it.',
    palette: COLOURED,
    layers: 3,
    rate: 3.3,
  },
  willow: {
    name: 'Willow',
    letter: 'w',
    blurb: 'Slow charcoal stars that burn for seconds and leave their sparks hanging like branches.',
    palette: ['gold'],
    layers: 1,
    rate: 1.9,
  },
  kamuro: {
    name: 'Kamuro',
    letter: 'k',
    blurb: 'A dense crown of heavy glittering stars that falls slowly almost to the water.',
    palette: ['gold', 'silver'],
    layers: 1,
    rate: 2.3,
  },
  strobe: {
    name: 'Strobe',
    letter: 's',
    blurb: 'Stars that wink on and off ten times a second, each to its own beat.',
    palette: ['white', 'red', 'green', 'yellow'],
    layers: 1,
    rate: 3.0,
  },
  glitter: {
    name: 'Glitter',
    letter: 'g',
    blurb: 'Stars that shed sparks which fly dark for a moment, then flash.',
    palette: ['gold', 'silver'],
    layers: 1,
    rate: 2.6,
  },
  crackle: {
    name: 'Crackle',
    letter: 'r',
    blurb: 'Coloured stars with a core of tiny pellets that burst into a cloud of crackling pops.',
    palette: COLOURED,
    layers: 2,
    rate: 3.6,
  },
  crossette: {
    name: 'Crossette',
    letter: 'x',
    blurb: 'Big stars with a split charge inside: each one breaks into four as it flies.',
    palette: COLOURED,
    layers: 2,
    rate: 3.2,
  },
};

export interface ColourInfo {
  name: string;
  letter: string;
  /** What gives it, in a word. */
  source: string;
  /** The cut composition as the plate draws it. */
  swatch: string;
  /** The flame, for the controls. */
  flame: string;
}

export const COLOURS: Record<Colour, ColourInfo> = {
  red: { name: 'Red', letter: 'r', source: 'strontium', swatch: '#b9473d', flame: '#ff3b30' },
  orange: { name: 'Orange', letter: 'o', source: 'calcium', swatch: '#c47a3a', flame: '#ff8a1f' },
  yellow: { name: 'Yellow', letter: 'y', source: 'sodium', swatch: '#c9a446', flame: '#ffc93a' },
  green: { name: 'Green', letter: 'g', source: 'barium', swatch: '#5d8f57', flame: '#38e06a' },
  blue: { name: 'Blue', letter: 'b', source: 'copper', swatch: '#4a68a6', flame: '#4f7bff' },
  purple: { name: 'Purple', letter: 'v', source: 'strontium and copper', swatch: '#7e5a98', flame: '#b45cff' },
  white: { name: 'White', letter: 'w', source: 'magnesium', swatch: '#cfcac0', flame: '#f4f1ea' },
  gold: { name: 'Gold', letter: 'a', source: 'charcoal', swatch: '#4a3a2c', flame: '#ffb347' },
  silver: { name: 'Silver', letter: 's', source: 'titanium', swatch: '#8d8a86', flame: '#e8ecf2' },
  dark: { name: 'Dark', letter: 'd', source: 'a blank layer', swatch: '#2b2926', flame: '#3a3633' },
};

export interface PatternInfo {
  name: string;
  letter: string;
}

export const PATTERNS: Record<Pattern, PatternInfo> = {
  sphere: { name: 'Round', letter: 's' },
  ring: { name: 'Ring', letter: 'o' },
  saturn: { name: 'Saturn', letter: 't' },
  heart: { name: 'Heart', letter: 'h' },
  smile: { name: 'Smile', letter: 'm' },
};

export const RISES: Record<Rise, { name: string; letter: string }> = {
  fuse: { name: 'Fuse only', letter: 'f' },
  tail: { name: 'Gold tail', letter: 't' },
  whistle: { name: 'Whistle', letter: 'w' },
};

export const RING_NAMES = ['Outer stars', 'Pistil', 'Inner pistil'];
/** Where each ring sits, as a share of the burst's reach. */
export const RING_REACH = [1, 0.56, 0.32];
/** Each ring's star size against the outer stars. */
export const RING_STAR = [1, 0.72, 0.56];

export function clone(s: Shell): Shell {
  return { ...s, rings: s.rings.map((r) => ({ effect: r.effect, colours: [...r.colours] })) };
}

/** Fix a ring so its colours suit its effect. */
export function fitRing(r: Ring): Ring {
  const info = EFFECTS[r.effect];
  let colours = r.colours.filter((c) => info.palette.includes(c)).slice(0, info.layers);
  if (colours.length === 0) colours = [info.palette[0]];
  return { effect: r.effect, colours };
}

// Star geometry --------------------------------------------------------------

export interface RingGeometry {
  /** Star diameter, mm. */
  star: number;
  /** Radius of the ring's star centres inside the shell, mm. */
  radius: number;
  /** Stars across the cut. */
  cut: number;
  /** Stars in the whole ring. */
  count: number;
}

/** Where the stars sit inside the shell, and how many there are. */
export function geometry(size: Size, ring: number): RingGeometry {
  const s = SIZES[size];
  const inner = (s.cm * 10) / 2 - s.wall;
  const star = s.star * RING_STAR[ring];
  const outerCentre = inner - s.star / 2;
  const radius = ring === 0 ? outerCentre : outerCentre * RING_REACH[ring] * 0.92;
  const cut = Math.max(6, Math.floor((2 * Math.PI * radius) / (star * 1.04)));
  const count = Math.round((cut * cut) / Math.PI);
  return { star, radius, cut, count };
}

/** Seconds a star of this ring burns for. */
export function burnTime(size: Size, ring: number, effect: Effect): number {
  const d = SIZES[size].star * RING_STAR[ring];
  return d / (2 * EFFECTS[effect].rate);
}

// Flight ---------------------------------------------------------------------

export const G = 9.81;
const AIR = 1.2;

/** Drag constant k (1/m) of a sphere: a = -k |v| v. */
export function dragK(diameter: number, density: number): number {
  return (3 * AIR * 0.47) / (4 * density * diameter);
}

/** Launch speed and fuse time that carry a shell to its opening height. */
export function flight(size: Size): { speed: number; fuse: number; k: number } {
  const s = SIZES[size];
  const d = s.cm / 100;
  const k = (0.5 * AIR * 0.47 * Math.PI * (d / 2) ** 2) / s.mass;
  // Apex of a rise under quadratic drag: h = ln(1 + k v^2 / g) / (2k).
  const speed = Math.sqrt(((Math.exp(2 * k * s.height) - 1) * G) / k);
  const fuse = Math.atan(speed * Math.sqrt(k / G)) / Math.sqrt(G * k);
  return { speed, fuse, k };
}

// Codes ----------------------------------------------------------------------

const byLetter = <T extends string>(table: Record<T, { letter: string }>): Map<string, T> =>
  new Map(Object.entries(table).map(([k, v]) => [(v as { letter: string }).letter, k as T]));

const EFFECT_OF = byLetter(EFFECTS);
const COLOUR_OF = byLetter(COLOURS);
const PATTERN_OF = byLetter(PATTERNS);
const RISE_OF = byLetter(RISES);

/** A shell as a short code: size, pattern, charge, rise, then each ring. */
export function encode(s: Shell): string {
  const head = `${s.size}${PATTERNS[s.pattern].letter}${s.charge}${RISES[s.rise].letter}`;
  const rings = s.rings.map((r) => EFFECTS[r.effect].letter + r.colours.map((c) => COLOURS[c].letter).join(''));
  return [head, ...rings].join('-');
}

export function decode(code: string): Shell | null {
  const parts = code.trim().split('-');
  const m = /^(3|5|10)([a-z])(\d)([a-z])$/.exec(parts[0] ?? '');
  if (!m) return null;
  const pattern = PATTERN_OF.get(m[2]);
  const rise = RISE_OF.get(m[4]);
  if (!pattern || !rise) return null;
  const rings: Ring[] = [];
  for (const p of parts.slice(1, 4)) {
    const effect = EFFECT_OF.get(p[0]);
    if (!effect) return null;
    const colours: Colour[] = [];
    for (const ch of p.slice(1)) {
      const c = COLOUR_OF.get(ch);
      if (c) colours.push(c);
    }
    rings.push(fitRing({ effect, colours }));
  }
  if (rings.length === 0) return null;
  return { size: Number(m[1]) as Size, pattern, charge: Number(m[3]), rise, rings };
}

// Presets --------------------------------------------------------------------

export interface Preset {
  id: string;
  name: string;
  code: string;
}

export const PRESETS: Preset[] = [
  { id: 'kiku', name: 'Red to green, white heart', code: '10s8f-crg-pw' },
  { id: 'botan', name: 'Blue peony, gold heart', code: '5s8f-pb-cy' },
  { id: 'willow', name: 'Willow', code: '10s7t-wa' },
  { id: 'kamuro', name: 'Gold kamuro', code: '10s8f-ka-pr' },
  { id: 'henka', name: 'Vanishing change', code: '10s9f-pvdy-pgdr-pw' },
  { id: 'strobe', name: 'Strobe with a red heart', code: '5s7f-sw-pr' },
  { id: 'crackle', name: 'Green crackle', code: '5s7t-rgw' },
  { id: 'crossette', name: 'Crossette', code: '5s8w-xoy' },
  { id: 'glitter', name: 'Silver glitter', code: '5s6f-gs-pb' },
  { id: 'ring', name: 'Ring', code: '5o9f-pgy' },
  { id: 'saturn', name: 'Saturn', code: '5t9f-pyb' },
  { id: 'heart', name: 'Heart', code: '5h9f-pr' },
  { id: 'smile', name: 'Smile', code: '5m9f-py' },
];

export const DEFAULT_CODE = PRESETS[0].code;
