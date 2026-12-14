// The forms and patterns the bench starts from. Each form is a set of coiling
// numbers near a living genus's; each pattern is one of Meinhardt's mechanisms
// tuned to read on the shell.

import type { PatternParams } from './_pattern';
import type { ShellParams } from './_shell';
import type { Look } from './_render';

export interface Form {
  id: string;
  name: string;
  genus: string;
  gender: 'm' | 'f' | 'n';
  shell: ShellParams;
  pattern: string;
  palette: string;
  rough: number;
  nacre: number;
}

export interface PatternKind {
  id: string;
  name: string;
  how: string;
  epithets: string[];
  p: PatternParams;
  /** What the three dials scale: spread, recovery, irregularity. */
  dials: { spread: ['Da' | 'Db', number, number]; recovery: ['bb' | 'rb' | 'ra', number, number] };
}

export interface Palette {
  id: string;
  name: string;
  ground: string;
  fill: string;
  line: string;
  inside: string;
}

const deg = Math.PI / 180;

export const FORMS: Form[] = [
  {
    id: 'cone',
    name: 'Cone',
    genus: 'Conus',
    gender: 'm',
    shell: {
      W: 1.45,
      T: 1.6,
      D: 0,
      elong: 9,
      tilt: -16 * deg,
      square: 2.6,
      whorls: 9,
      ribs: 0,
      ribHeight: 0,
      cords: 0,
      cordHeight: 0,
      size: 52,
      pose: 0,
    },
    pattern: 'tents',
    palette: 'chestnut',
    rough: 0.16,
    nacre: 0,
  },
  {
    id: 'olive',
    name: 'Olive',
    genus: 'Oliva',
    gender: 'f',
    shell: {
      W: 1.9,
      T: 3.6,
      D: 0,
      elong: 6,
      tilt: -3 * deg,
      square: 2.8,
      whorls: 7,
      ribs: 0,
      ribHeight: 0,
      cords: 0,
      cordHeight: 0,
      size: 46,
      pose: 0,
    },
    pattern: 'zigzag',
    palette: 'olive',
    rough: 0.12,
    nacre: 0,
  },
  {
    id: 'nerite',
    name: 'Nerite',
    genus: 'Neritina',
    gender: 'f',
    shell: {
      W: 22,
      T: 0.35,
      D: 0,
      elong: 1.12,
      tilt: 10 * deg,
      square: 2,
      whorls: 3,
      ribs: 0,
      ribHeight: 0,
      cords: 0,
      cordHeight: 0,
      size: 19,
      pose: 125 * deg,
    },
    pattern: 'fine',
    palette: 'ink',
    rough: 0.2,
    nacre: 0,
  },
  {
    id: 'tower',
    name: 'Tower',
    genus: 'Turritella',
    gender: 'f',
    shell: {
      W: 1.24,
      T: 4.2,
      D: 0,
      elong: 1.05,
      tilt: 0,
      square: 2.2,
      whorls: 13,
      ribs: 0,
      ribHeight: 0,
      cords: 5,
      cordHeight: 0.07,
      size: 74,
      pose: 0,
    },
    pattern: 'flames',
    palette: 'sand',
    rough: 0.48,
    nacre: 0,
  },
  {
    id: 'nautilus',
    name: 'Nautilus',
    genus: 'Nautilus',
    gender: 'm',
    shell: {
      W: 3.0,
      T: 0,
      D: 0,
      elong: 1.35,
      tilt: 0,
      square: 2,
      whorls: 3.4,
      ribs: 0,
      ribHeight: 0,
      cords: 0,
      cordHeight: 0,
      size: 170,
      pose: 90 * deg,
    },
    pattern: 'radial',
    palette: 'tiger',
    rough: 0.22,
    nacre: 1,
  },
  {
    id: 'top',
    name: 'Top',
    genus: 'Calliostoma',
    gender: 'n',
    shell: {
      W: 2.1,
      T: 1.45,
      D: 0,
      elong: 0.9,
      tilt: 28 * deg,
      square: 3.6,
      whorls: 7,
      ribs: 0,
      ribHeight: 0,
      cords: 7,
      cordHeight: 0.05,
      size: 28,
      pose: 0,
    },
    pattern: 'bands',
    palette: 'rose',
    rough: 0.3,
    nacre: 0.7,
  },
  {
    id: 'whelk',
    name: 'Whelk',
    genus: 'Babylonia',
    gender: 'f',
    shell: {
      W: 2.3,
      T: 1.5,
      D: 0.04,
      elong: 1.55,
      tilt: -12 * deg,
      square: 2.2,
      whorls: 6,
      ribs: 9,
      ribHeight: 0.07,
      cords: 11,
      cordHeight: 0.035,
      size: 58,
      pose: 0,
    },
    pattern: 'bands',
    palette: 'smoke',
    rough: 0.35,
    nacre: 0,
  },
];

export const PATTERNS: PatternKind[] = [
  {
    id: 'tents',
    name: 'Tents',
    how: 'Waves of pigment run along the lip and wipe each other out where they meet; the cells they pass are spent for a while, and lay a paler wash as they recover.',
    epithets: ['textil', 'tentori', 'velat', 'reticulat', 'pictur'],
    p: {
      model: 'depletion',
      Da: 0.02,
      Db: 0,
      ra: 0.1,
      rb: 0,
      ba: 0.0025,
      bb: 0.016,
      sa: 0.25,
      noise: 0.2,
      steps: 5,
      threshold: 0.5,
      soft: 0.6,
      start: 'seeds',
      a0: 0.01,
      b0: 3,
      fillLo: 0.3,
      fillHi: 0.97,
      fillRef: 1.4,
    },
    dials: { spread: ['Da', 0.006, 0.045], recovery: ['bb', 0.009, 0.024] },
  },
  {
    id: 'zigzag',
    name: 'Zigzags',
    how: 'A cell that lights up lights its neighbours and then goes dark, so activity travels along the lip; each wave leaves an oblique line, and two that meet leave a V.',
    epithets: ['fulgurat', 'undulat', 'serpentin', 'script', 'litterat'],
    p: {
      model: 'depletion',
      Da: 0.01,
      Db: 0,
      ra: 0.1,
      rb: 0,
      ba: 0.002,
      bb: 0.02,
      sa: 0.25,
      noise: 0.15,
      steps: 5,
      threshold: 0.5,
      soft: 0.6,
      start: 'seeds',
      a0: 0.01,
      b0: 3,
      fillLo: 0.35,
      fillHi: 0.97,
      fillRef: 1.4,
    },
    dials: { spread: ['Da', 0.004, 0.035], recovery: ['bb', 0.01, 0.024] },
  },
  {
    id: 'fine',
    name: 'Fine waves',
    how: 'Slow waves that recover fast: the lip is never quiet for long, and the lines crowd into a fine script.',
    epithets: ['scriptul', 'hieroglyphic', 'virgat', 'pict', 'notat'],
    p: {
      model: 'depletion',
      Da: 0.008,
      Db: 0,
      ra: 0.1,
      rb: 0,
      ba: 0.002,
      bb: 0.02,
      sa: 0.25,
      noise: 0.15,
      steps: 9,
      threshold: 0.5,
      soft: 0.6,
      start: 'seeds',
      a0: 0.01,
      b0: 3,
      fillLo: 0.5,
      fillHi: 1,
      fillRef: 1.4,
    },
    dials: { spread: ['Da', 0.003, 0.02], recovery: ['bb', 0.012, 0.024] },
  },
  {
    id: 'flames',
    name: 'Spiral bands',
    how: 'Each lit cell makes an inhibitor that spreads far faster than it does, so lit cells keep their distance and stay lit: lines that follow the growth all the way down.',
    epithets: ['lineat', 'fasciat', 'zonat', 'vittat', 'cingulat'],
    p: {
      model: 'inhibitor',
      Da: 0.012,
      Db: 0.4,
      ra: 0.02,
      rb: 0.03,
      ba: 0.002,
      bb: 0,
      sa: 0,
      noise: 0.06,
      steps: 12,
      threshold: 2,
      soft: 1.5,
      start: 'flat',
      a0: 1.5,
      b0: 75,
      fillLo: 0.6,
      fillHi: 1.02,
      fillRef: 140,
    },
    dials: { spread: ['Db', 0.15, 0.48], recovery: ['ra', 0.012, 0.03] },
  },
  {
    id: 'radial',
    name: 'Growth stripes',
    how: 'The inhibitor is slow to go, so the whole lip lights up together, falls dark, and waits: stripes across the growth, one for every flare.',
    epithets: ['radiat', 'strigat', 'flammulat', 'pompili', 'tigrin'],
    p: {
      model: 'inhibitor',
      Da: 0.3,
      Db: 0,
      ra: 0.08,
      rb: 0.015,
      ba: 0.002,
      bb: 0,
      sa: 0,
      noise: 0.06,
      steps: 6,
      threshold: 1,
      soft: 1.5,
      start: 'flat',
      a0: 0.25,
      b0: 3,
      fillLo: 0.2,
      fillHi: 4,
      fillRef: 100,
    },
    dials: { spread: ['Da', 0.02, 0.4], recovery: ['rb', 0.008, 0.03] },
  },
  {
    id: 'bands',
    name: 'Broken bands',
    how: 'Lines across the growth that break up when the cells cannot keep in step: a flare that starts in one place and spreads before it fades.',
    epithets: ['interrupt', 'maculat', 'tessellat', 'punctat', 'marmorat'],
    p: {
      model: 'inhibitor',
      Da: 0.05,
      Db: 0,
      ra: 0.08,
      rb: 0.01,
      ba: 0.002,
      bb: 0,
      sa: 0,
      noise: 0.12,
      steps: 6,
      threshold: 1,
      soft: 1,
      start: 'seeds',
      a0: 0.1,
      b0: 2,
      fillLo: 0.3,
      fillHi: 3,
      fillRef: 50,
    },
    dials: { spread: ['Da', 0.015, 0.2], recovery: ['rb', 0.006, 0.02] },
  },
  {
    id: 'plain',
    name: 'Plain',
    how: 'No pattern: the pigment cells along the lip never light.',
    epithets: ['eburne', 'nitid', 'alb', 'candid', 'pur'],
    p: {
      model: 'inhibitor',
      Da: 0.01,
      Db: 0.3,
      ra: 0.1,
      rb: 0.03,
      ba: 0,
      bb: 0,
      sa: 0,
      noise: 0,
      steps: 1,
      threshold: 50,
      soft: 1,
      start: 'flat',
      a0: 0,
      b0: 1,
      fillRef: 1000,
    },
    dials: { spread: ['Da', 0.01, 0.01], recovery: ['rb', 0.03, 0.03] },
  },
];

export const PALETTES: Palette[] = [
  { id: 'chestnut', name: 'Cream and chestnut', ground: '#efe6d2', fill: '#c98a3a', line: '#4a2412', inside: '#f3ece0' },
  { id: 'olive', name: 'Olive and ink', ground: '#c9b98a', fill: '#7d6a3e', line: '#2a2116', inside: '#e8dcc8' },
  { id: 'ink', name: 'Straw and ink', ground: '#e6d58f', fill: '#a8955a', line: '#14110d', inside: '#dce6dc' },
  { id: 'sand', name: 'Sand and umber', ground: '#d8c3a0', fill: '#a8794d', line: '#6b4128', inside: '#efe2cf' },
  { id: 'tiger', name: 'Ivory and tiger', ground: '#f2ece0', fill: '#c47a3c', line: '#8a3f1c', inside: '#efe8f0' },
  { id: 'rose', name: 'Rose and carmine', ground: '#e8c4b4', fill: '#c97b6e', line: '#8c2e2e', inside: '#f0e6ea' },
  { id: 'smoke', name: 'Chalk and smoke', ground: '#e7e1d6', fill: '#a69b8c', line: '#4d4540', inside: '#f4ddd4' },
  { id: 'gold', name: 'Gold and black', ground: '#f0c75e', fill: '#c7862b', line: '#1d150f', inside: '#f8ecd2' },
];

export function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  // Linear light, for the shader.
  const f = (v: number) => Math.pow(v / 255, 2.2);
  return [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)];
}

export function lookFor(form: Form, palette: Palette, fillAmount: number): Look {
  return {
    ground: hex(palette.ground),
    fill: hex(palette.fill),
    line: hex(palette.line),
    inside: hex(palette.inside),
    fillAmount,
    rough: form.rough,
    nacre: form.nacre,
  };
}

const ENDINGS = { m: 'us', f: 'a', n: 'um' } as const;
const INVARIANT = new Set(['hieroglyphic', 'pompili', 'tigrin']);

/** A binomial for a specimen: the form's genus and an epithet for its pattern. */
export function binomial(form: Form, kind: PatternKind, seed: number): string {
  const stem = kind.epithets[seed % kind.epithets.length];
  let ep: string;
  if (stem === 'pompili') ep = 'pompilii';
  else if (stem === 'hieroglyphic') ep = form.gender === 'm' ? 'hieroglyphicus' : form.gender === 'f' ? 'hieroglyphica' : 'hieroglyphicum';
  else if (stem === 'tigrin') ep = form.gender === 'm' ? 'tigrinus' : form.gender === 'f' ? 'tigrina' : 'tigrinum';
  else ep = INVARIANT.has(stem) ? stem : stem + ENDINGS[form.gender];
  return `${form.genus} ${ep}`;
}
