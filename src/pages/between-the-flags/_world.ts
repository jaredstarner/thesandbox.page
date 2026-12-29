// The beach for one day: its shoreline, landmarks, and everybody on it.
// Units are metres. x runs along the promenade, y runs down the beach to the sea.

import { Rng, hashString, noise1, clamp } from './_rng';

export const WORLD_W = 200;
export const WORLD_H = 128;
/** Top of the sea wall, where the promenade ends. */
export const PROM_Y = 11;
/** Foot of the sea wall, where the sand starts (the wall's face shows between the two). */
export const SAND_Y = 12.2;
/** How far up the screen one metre of height reaches (a camera looking down at about 65 degrees). */
export const KV = 0.42;
/** Where a metre of height throws its shadow on the ground: a late-afternoon sun over the promenade. */
export const SUN_DX = 0.78;
export const SUN_DY = 0.98;

export type ColorName =
  'red' | 'orange' | 'yellow' | 'green' | 'turquoise' | 'blue' | 'navy' | 'purple' | 'pink' | 'white' | 'black';

export const PALETTE: Record<ColorName, string> = {
  red: '#d7302b',
  orange: '#f07a1f',
  yellow: '#f5c51c',
  green: '#2f9447',
  turquoise: '#18b3b0',
  blue: '#2c6ad6',
  navy: '#1d2a57',
  purple: '#7b45bd',
  pink: '#f27ab0',
  white: '#f6f3ec',
  black: '#26252a',
};

export const CLOTH_COLORS: ColorName[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'turquoise',
  'blue',
  'navy',
  'purple',
  'pink',
  'white',
  'black',
];
const CLOTH_WEIGHTS = [10, 5, 6, 6, 5, 11, 10, 5, 7, 8, 11];

export const SKIN = ['#f3d2bd', '#e9b998', '#d59a72', '#b97a52', '#8d5a3a', '#5e3b26'];
export const BURN = '#e5675a';

export type HairColor = 'black' | 'dark' | 'brown' | 'auburn' | 'blonde' | 'grey' | 'white';
export const HAIR: Record<HairColor, string> = {
  black: '#1d1816',
  dark: '#3a271c',
  brown: '#6e4527',
  auburn: '#9c4a22',
  blonde: '#dcb468',
  grey: '#a4a19b',
  white: '#e8e5df',
};
export type HairStyle = 'short' | 'long' | 'ponytail' | 'bun' | 'curly' | 'bald';

export type Pattern = 'plain' | 'striped' | 'spotted';
export type TopStyle = 'onepiece' | 'bikini' | 'trunks' | 'tshirt' | 'rashvest' | 'sundress' | 'shirt';
export type Hat = 'none' | 'sunhat' | 'cap' | 'bucket';
export type Held =
  | 'none'
  | 'book'
  | 'phone'
  | 'surfboard'
  | 'bucket'
  | 'spade'
  | 'ball'
  | 'icecream'
  | 'kite'
  | 'bodyboard'
  | 'ring'
  | 'flamingo'
  | 'newspaper'
  | 'tube';
export type Pose =
  | 'lying'
  | 'prone'
  | 'sitting'
  | 'deckchair'
  | 'standing'
  | 'walking'
  | 'running'
  | 'kneeling'
  | 'swimming'
  | 'wading'
  | 'boarding';
export type Age = 'adult' | 'child' | 'older';
export type Zone = 'promenade' | 'sand' | 'edge' | 'sea';

export interface Pt {
  x: number;
  y: number;
}

export interface Path {
  pts: Pt[];
  cum: number[];
  len: number;
  /** Walk back and forth (true) or loop round (false). */
  pingpong: boolean;
}

export interface Person {
  kind: 'person';
  id: number;
  x: number;
  y: number;
  /** Body direction on the ground for lying and sitting; walking direction for walkers. */
  heading: number;
  age: Age;
  sex: 'f' | 'm';
  years: number;
  skin: number;
  hairColor: HairColor;
  hairStyle: HairStyle;
  top: TopStyle;
  topColor: ColorName;
  pattern: Pattern;
  bottom: ColorName;
  hat: Hat;
  hatColor: ColorName;
  held: Held;
  heldColor: ColorName;
  pose: Pose;
  group: number;
  phase: number;
  speed: number;
  path: Path | null;
  pathAt: number;
  /** For bobbing and drifting swimmers: where they hover. */
  home: Pt;
  burn: number;
  /** How deep the water is where they stand, in metres; 0 on dry land. */
  wet: number;
  asleep: boolean;
  /** Seconds left of a wave, set when somebody is found. */
  waving: number;
  /** A task's script can take over: walk somewhere, then do something. */
  goal: Pt | null;
  goalPose: Pose | null;
  dynamic: boolean;
  role: 'beach' | 'lifeguard';
  facing: 1 | -1;
}

export interface Umbrella {
  kind: 'umbrella';
  id: number;
  x: number;
  y: number;
  r: number;
  colors: [ColorName, ColorName];
  style: 'solid' | 'alternate' | 'rings';
  tilt: number;
  group: number;
}

export interface Towel {
  kind: 'towel';
  id: number;
  x: number;
  y: number;
  heading: number;
  w: number;
  l: number;
  color: ColorName;
  color2: ColorName;
  pattern: Pattern;
  group: number;
}

export interface Windbreak {
  kind: 'windbreak';
  id: number;
  x: number;
  y: number;
  pts: Pt[];
  colors: [ColorName, ColorName];
  group: number;
}

export interface Deckchair {
  kind: 'deckchair';
  id: number;
  x: number;
  y: number;
  heading: number;
  colors: [ColorName, ColorName];
  group: number;
}

export type PropType =
  | 'cooler'
  | 'bag'
  | 'surfboard'
  | 'bodyboard'
  | 'bucket'
  | 'spade'
  | 'ball'
  | 'flipflops'
  | 'bottle'
  | 'ring'
  | 'flamingo'
  | 'picnic'
  | 'speaker'
  | 'book'
  | 'hat';

export interface Prop {
  kind: 'prop';
  id: number;
  x: number;
  y: number;
  heading: number;
  type: PropType;
  color: ColorName;
  color2: ColorName;
  group: number;
}

export interface Castle {
  kind: 'castle';
  id: number;
  x: number;
  y: number;
  towers: { dx: number; dy: number; r: number; h: number }[];
  moat: number;
  flag: ColorName | null;
}

export interface Dog {
  kind: 'dog';
  id: number;
  x: number;
  y: number;
  heading: number;
  size: number;
  coat: string;
  coatName: string;
  patch: string | null;
  owner: number;
  lead: ColorName | null;
  loose: boolean;
  lying: boolean;
  phase: number;
  speed: number;
  path: Path | null;
  pathAt: number;
  goal: Pt | null;
  dynamic: boolean;
}

export interface Gull {
  kind: 'gull';
  id: number;
  x: number;
  y: number;
  heading: number;
  flying: boolean;
  alt: number;
  phase: number;
  vx: number;
  vy: number;
  thief: boolean;
  dynamic: boolean;
}

export interface Message {
  kind: 'message';
  id: number;
  x: number;
  y: number;
  text: string;
  size: number;
  heading: number;
  heart: boolean;
}

export interface Kite {
  kind: 'kite';
  id: number;
  flyer: number;
  color: ColorName;
  color2: ColorName;
  dx: number;
  dy: number;
  alt: number;
  phase: number;
  x: number;
  y: number;
}

export interface Boat {
  kind: 'boat';
  id: number;
  x: number;
  y: number;
  heading: number;
  type: 'sail' | 'kayak' | 'sup' | 'rib';
  color: ColorName;
  phase: number;
  speed: number;
  dynamic: boolean;
}

export type Item =
  Person | Umbrella | Towel | Windbreak | Deckchair | Prop | Castle | Dog | Gull | Message | Kite | Boat;

export interface Hut {
  x: number;
  w: number;
  color: ColorName;
  door: ColorName;
  open: boolean;
}

export interface Groyne {
  x: number;
  y0: number;
  y1: number;
  lean: number;
}

export interface Landmark {
  name: string;
  x: number;
  y: number;
  r: number;
}

export interface Group {
  id: number;
  type: 'family' | 'couple' | 'solo' | 'friends' | 'elders' | 'picnic';
  x: number;
  y: number;
  r: number;
  members: number[];
  umbrella: number | null;
}

export interface Conditions {
  air: number;
  water: number;
  windKnots: number;
  /** Direction the wind blows toward, in radians on the ground plane. */
  windTo: number;
  windFrom: string;
  tideTime: string;
  tide: number;
  crowd: number;
}

export interface World {
  day: string;
  seed: number;
  cond: Conditions;
  shore: (x: number) => number;
  shoreSeed: number;
  groynes: Groyne[];
  huts: Hut[];
  steps: number[];
  van: Pt;
  tower: Pt;
  flags: [number, number];
  net: { x: number; y: number; w: number } | null;
  surfBay: [number, number];
  landmarks: Landmark[];
  items: Item[];
  people: Person[];
  groups: Group[];
  byId: Map<number, Item>;
  lifeguards: number[];
}

let nextId = 1;

function makeShore(rng: Rng, tide: number): { fn: (x: number) => number; seed: number } {
  const base = 82 - tide * 4.5;
  const k1 = (Math.PI * 2) / rng.range(150, 260);
  const k2 = (Math.PI * 2) / rng.range(45, 75);
  const p1 = rng.range(0, Math.PI * 2);
  const p2 = rng.range(0, Math.PI * 2);
  const a1 = rng.range(2.5, 5.5);
  const a2 = rng.range(0.8, 1.8);
  const seed = rng.int(1, 1e9);
  return {
    fn: (x: number) => base + a1 * Math.sin(x * k1 + p1) + a2 * Math.sin(x * k2 + p2) + 0.6 * noise1(x / 9, seed),
    seed,
  };
}

function compass(rad: number): string {
  // rad is the direction the wind blows toward; name where it comes from. North is up the screen.
  const from = Math.atan2(-Math.sin(rad), -Math.cos(rad));
  const names = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  const i = Math.round(((from + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
  return names[i];
}

export function zoneAt(w: World, x: number, y: number): Zone {
  if (y < PROM_Y) return 'promenade';
  const s = w.shore(x);
  if (y > s + 1) return 'sea';
  if (y > s - 9) return 'edge';
  return 'sand';
}

export function makePath(pts: Pt[], pingpong: boolean): Path {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  if (!pingpong) {
    const last = pts[pts.length - 1];
    cum.push(cum[cum.length - 1] + Math.hypot(pts[0].x - last.x, pts[0].y - last.y));
  }
  return { pts, cum, len: cum[cum.length - 1], pingpong };
}

/** Position and direction along a path, distance d from its start. */
export function along(p: Path, d: number): { x: number; y: number; dir: number } {
  let s: number;
  if (p.pingpong) {
    const m = d % (p.len * 2);
    s = m < p.len ? m : p.len * 2 - m;
  } else {
    s = d % p.len;
  }
  const n = p.pts.length;
  let i = 0;
  while (i < p.cum.length - 2 && p.cum[i + 1] < s) i++;
  const a = p.pts[i % n];
  const b = p.pts[(i + 1) % n];
  const seg = p.cum[i + 1] - p.cum[i] || 1;
  const t = (s - p.cum[i]) / seg;
  let dir = Math.atan2(b.y - a.y, b.x - a.x);
  if (p.pingpong && d % (p.len * 2) >= p.len) dir += Math.PI;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dir };
}

const HAIR_BY_AGE: Record<Age, [HairColor[], number[]]> = {
  adult: [
    ['black', 'dark', 'brown', 'auburn', 'blonde', 'grey'],
    [22, 24, 20, 7, 16, 3],
  ],
  child: [
    ['black', 'dark', 'brown', 'auburn', 'blonde'],
    [20, 20, 22, 9, 26],
  ],
  older: [
    ['grey', 'white', 'dark', 'brown'],
    [45, 38, 9, 8],
  ],
};

function newPerson(rng: Rng, age: Age, sex: 'f' | 'm', x: number, y: number): Person {
  const years = age === 'child' ? rng.int(3, 11) : age === 'older' ? rng.int(65, 84) : rng.int(19, 60);
  const [hc, hw] = HAIR_BY_AGE[age];
  const hairColor = rng.weighted(hc, hw);
  let hairStyle: HairStyle;
  if (sex === 'f') {
    hairStyle = rng.weighted<HairStyle>(['long', 'ponytail', 'bun', 'curly', 'short'], [30, 24, 16, 14, 16]);
  } else {
    hairStyle = rng.weighted<HairStyle>(
      ['short', 'curly', 'bald', 'long'],
      age === 'child' ? [70, 22, 0, 8] : age === 'older' ? [45, 10, 45, 0] : [64, 16, 14, 6],
    );
  }
  let top: TopStyle;
  if (age === 'child') {
    top =
      sex === 'f'
        ? rng.weighted<TopStyle>(['onepiece', 'rashvest', 'bikini', 'tshirt'], [44, 30, 10, 16])
        : rng.weighted<TopStyle>(['trunks', 'rashvest', 'tshirt'], [46, 38, 16]);
  } else if (age === 'older') {
    top =
      sex === 'f'
        ? rng.weighted<TopStyle>(['onepiece', 'sundress', 'tshirt'], [36, 36, 28])
        : rng.weighted<TopStyle>(['tshirt', 'shirt', 'trunks'], [42, 26, 32]);
  } else {
    top =
      sex === 'f'
        ? rng.weighted<TopStyle>(['onepiece', 'bikini', 'tshirt', 'sundress', 'rashvest'], [30, 36, 14, 12, 8])
        : rng.weighted<TopStyle>(['trunks', 'tshirt', 'rashvest', 'shirt'], [56, 24, 9, 11]);
  }
  const topColor = rng.weighted(CLOTH_COLORS, CLOTH_WEIGHTS);
  const pattern = rng.weighted<Pattern>(['plain', 'striped', 'spotted'], [62, 22, 16]);
  let bottom = topColor;
  if (top === 'tshirt' || top === 'shirt' || top === 'rashvest') {
    bottom = rng.weighted<ColorName>(['navy', 'black', 'blue', 'white', 'green', 'red'], [26, 20, 18, 10, 8, 8]);
  }
  const hat =
    age === 'older'
      ? rng.weighted<Hat>(['none', 'sunhat', 'cap', 'bucket'], [30, 32, 28, 10])
      : age === 'child'
        ? rng.weighted<Hat>(['none', 'sunhat', 'cap', 'bucket'], [46, 18, 20, 16])
        : rng.weighted<Hat>(['none', 'sunhat', 'cap', 'bucket'], sex === 'f' ? [50, 30, 12, 8] : [56, 4, 28, 12]);
  const hatColor =
    hat === 'sunhat'
      ? rng.weighted<ColorName>(['white', 'yellow', 'pink', 'navy', 'black'], [10, 3, 2, 1, 1])
      : rng.weighted(CLOTH_COLORS, CLOTH_WEIGHTS);
  return {
    kind: 'person',
    id: nextId++,
    x,
    y,
    heading: rng.range(0, Math.PI * 2),
    age,
    sex,
    years,
    skin: rng.weighted([0, 1, 2, 3, 4, 5], [22, 24, 18, 14, 12, 10]),
    hairColor,
    hairStyle,
    top,
    topColor,
    pattern,
    bottom,
    hat,
    hatColor,
    held: 'none',
    heldColor: rng.weighted(CLOTH_COLORS, CLOTH_WEIGHTS),
    pose: 'standing',
    group: -1,
    phase: rng.range(0, 1000),
    speed: 0,
    path: null,
    pathAt: 0,
    home: { x, y },
    burn: 0,
    wet: 0,
    asleep: false,
    waving: 0,
    goal: null,
    goalPose: null,
    dynamic: false,
    role: 'beach',
    facing: rng.chance(0.5) ? 1 : -1,
  };
}

const DOG_COATS: [string, string][] = [
  ['black', '#1f1d1c'],
  ['golden', '#d8a656'],
  ['brown', '#7a4a2a'],
  ['white', '#efe9de'],
  ['grey', '#8f8c88'],
  ['ginger', '#c06a2c'],
];

class Placer {
  private cells = new Map<string, { x: number; y: number; r: number }[]>();
  private readonly size = 8;

  fits(x: number, y: number, r: number): boolean {
    const cx = Math.floor(x / this.size);
    const cy = Math.floor(y / this.size);
    for (let i = cx - 2; i <= cx + 2; i++) {
      for (let j = cy - 2; j <= cy + 2; j++) {
        const list = this.cells.get(i + ',' + j);
        if (!list) continue;
        for (const c of list) if (Math.hypot(c.x - x, c.y - y) < c.r + r) return false;
      }
    }
    return true;
  }

  add(x: number, y: number, r: number): void {
    const key = Math.floor(x / this.size) + ',' + Math.floor(y / this.size);
    let list = this.cells.get(key);
    if (!list) this.cells.set(key, (list = []));
    list.push({ x, y, r });
  }
}

export function generate(day: string): World {
  nextId = 1;
  const seed = hashString('between-the-flags:' + day);
  const root = new Rng(seed);
  const rngGeo = root.fork('geography');
  const rngPeople = root.fork('people');
  const rngExtras = root.fork('extras');

  // Conditions first: they decide how many people come down and which way the flags fly.
  const air = Math.round(rngGeo.range(21, 31));
  const water = Math.round(clamp(air - rngGeo.range(4, 8), 15, 24));
  const windKnots = Math.round(rngGeo.range(4, 15));
  const windTo = rngGeo.range(-Math.PI, Math.PI);
  const tide = rngGeo.range(-1, 1);
  const tideHour = 16 + Math.round(tide * 2.5);
  const tideTime = `${String(tideHour).padStart(2, '0')}:${String(rngGeo.int(0, 11) * 5).padStart(2, '0')}`;
  const crowd = clamp(0.62 + (air - 21) * 0.04 + rngGeo.range(-0.05, 0.05), 0.6, 1.05);
  const cond: Conditions = {
    air,
    water,
    windKnots,
    windTo,
    windFrom: compass(windTo),
    tideTime,
    tide,
    crowd,
  };

  const shoreInfo = makeShore(rngGeo, tide);
  const shore = shoreInfo.fn;

  // Groynes split the beach into bays; the flags go in the bay nearest the middle.
  const groyneCount = rngGeo.chance(0.5) ? 3 : 4;
  const groynes: Groyne[] = [];
  const spacing = WORLD_W / (groyneCount + 1);
  for (let i = 1; i <= groyneCount; i++) {
    const x = spacing * i + rngGeo.range(-spacing * 0.14, spacing * 0.14);
    groynes.push({ x, y0: SAND_Y, y1: shore(x) + rngGeo.range(12, 17), lean: rngGeo.range(-0.05, 0.05) });
  }
  const bayEdges = [0, ...groynes.map((g) => g.x), WORLD_W];
  const bays: [number, number][] = [];
  for (let i = 0; i < bayEdges.length - 1; i++) bays.push([bayEdges[i], bayEdges[i + 1]]);
  const middleBays = bays
    .map((b, i) => ({ b, i, d: Math.abs((b[0] + b[1]) / 2 - WORLD_W / 2) }))
    .filter((o) => o.i > 0 && o.i < bays.length - 1)
    .sort((a, b) => a.d - b.d);
  const flagBay = rngGeo.chance(0.7) ? middleBays[0] : (middleBays[1] ?? middleBays[0]);
  const fb = flagBay.b;
  const fw = Math.min(fb[1] - fb[0] - 10, rngGeo.range(34, 44));
  const fc = (fb[0] + fb[1]) / 2 + rngGeo.range(-3, 3);
  const flags: [number, number] = [fc - fw / 2, fc + fw / 2];
  const tower = { x: fc + rngGeo.range(-4, 4), y: shore(fc) - rngGeo.range(17, 21) };
  // Surfers take an end bay, well away from the flags.
  const surfIndex = flagBay.i <= bays.length / 2 ? bays.length - 1 : 0;
  const surfBay = bays[surfIndex];

  const huts: Hut[] = [];
  {
    let x = rngGeo.range(2, 8);
    while (x < WORLD_W - 6) {
      if (rngGeo.chance(0.16)) {
        x += rngGeo.range(8, 18);
        continue;
      }
      const w = 2.4;
      huts.push({
        x,
        w,
        color: rngGeo.pick<ColorName>(['blue', 'yellow', 'pink', 'turquoise', 'white', 'red', 'green', 'orange']),
        door: rngGeo.pick<ColorName>(['white', 'navy', 'red', 'yellow']),
        open: rngGeo.chance(0.35),
      });
      x += w + 0.35;
    }
  }
  const steps: number[] = [];
  for (let i = 0; i < bays.length; i++) {
    const [a, b] = bays[i];
    if (b - a > 26) steps.push(a + (b - a) * rngGeo.range(0.3, 0.7));
  }
  const van = { x: rngGeo.range(30, WORLD_W - 30), y: 7.2 };
  // Clear the huts away from the van so it has a pitch.
  for (let i = huts.length - 1; i >= 0; i--) {
    if (Math.abs(huts[i].x + huts[i].w / 2 - van.x) < 6) huts.splice(i, 1);
  }

  let net: World['net'] = null;
  {
    const choices = bays.filter((b, i) => i !== flagBay.i && i !== surfIndex && b[1] - b[0] > 30);
    if (choices.length) {
      const b = rngGeo.pick(choices);
      const x = rngGeo.range(b[0] + 10, b[1] - 10);
      net = { x, y: rngGeo.range(SAND_Y + 14, shore(x) - 26), w: 8 };
    }
  }

  const landmarks: Landmark[] = [
    { name: 'the lifeguard tower', x: tower.x, y: tower.y, r: 14 },
    { name: 'the ice cream van', x: van.x, y: van.y, r: 12 },
  ];
  if (net) landmarks.push({ name: 'the volleyball net', x: net.x, y: net.y, r: 12 });

  const world: World = {
    day,
    seed,
    cond,
    shore,
    shoreSeed: shoreInfo.seed,
    groynes,
    huts,
    steps,
    van,
    tower,
    flags,
    net,
    surfBay,
    landmarks,
    items: [],
    people: [],
    groups: [],
    byId: new Map(),
    lifeguards: [],
  };

  const placer = new Placer();
  // Keep fixed things clear.
  placer.add(tower.x, tower.y + 1, 5);
  for (const g of groynes) for (let y = g.y0; y < g.y1; y += 2) placer.add(g.x, y, 1.6);
  for (const s of steps) placer.add(s, SAND_Y + 1, 3.2);
  if (net) {
    placer.add(net.x - 4, net.y, 5);
    placer.add(net.x + 4, net.y, 5);
  }

  const add = <T extends Item>(item: T): T => {
    world.items.push(item);
    world.byId.set(item.id, item);
    if (item.kind === 'person') world.people.push(item);
    return item;
  };

  const towelFor = (rng: Rng, x: number, y: number, heading: number, group: number, small = false): Towel =>
    add<Towel>({
      kind: 'towel',
      id: nextId++,
      x,
      y,
      heading,
      w: small ? 0.75 : 0.95,
      l: small ? 1.35 : 1.8,
      color: rng.weighted(CLOTH_COLORS, CLOTH_WEIGHTS),
      color2: rng.pick<ColorName>(['white', 'yellow', 'navy', 'pink']),
      pattern: rng.weighted<Pattern>(['plain', 'striped', 'spotted'], [50, 40, 10]),
      group,
    });

  const umbrellaFor = (rng: Rng, x: number, y: number, group: number): Umbrella => {
    const a = rng.weighted<ColorName>(
      ['red', 'blue', 'yellow', 'orange', 'green', 'turquoise', 'pink', 'navy', 'white', 'purple'],
      [12, 12, 10, 8, 7, 8, 7, 6, 6, 4],
    );
    let b = rng.weighted<ColorName>(['white', 'yellow', 'navy', 'red', 'blue'], [14, 4, 3, 3, 3]);
    if (b === a) b = 'white';
    return add<Umbrella>({
      kind: 'umbrella',
      id: nextId++,
      x,
      y,
      r: rng.range(0.95, 1.2),
      colors: [a, b],
      style: rng.weighted<Umbrella['style']>(['solid', 'alternate', 'rings'], [32, 52, 16]),
      tilt: rng.range(-0.25, 0.25),
      group,
    });
  };

  const prop = (
    rng: Rng,
    type: PropType,
    x: number,
    y: number,
    group: number,
    color?: ColorName,
    heading?: number,
  ): Prop =>
    add<Prop>({
      kind: 'prop',
      id: nextId++,
      x,
      y,
      heading: heading ?? rng.range(0, Math.PI * 2),
      type,
      color: color ?? rng.weighted(CLOTH_COLORS, CLOTH_WEIGHTS),
      color2: rng.pick<ColorName>(['white', 'yellow', 'navy', 'red']),
      group,
    });

  const dogFor = (rng: Rng, owner: Person, lying: boolean): Dog => {
    const [coatName, coat] = rng.pick(DOG_COATS);
    return add<Dog>({
      kind: 'dog',
      id: nextId++,
      x: owner.x + rng.range(-1.5, 1.5),
      y: owner.y + rng.range(0.4, 1.5),
      heading: rng.range(0, Math.PI * 2),
      size: rng.range(0.7, 1.25),
      coat,
      coatName,
      patch: rng.chance(0.35) ? (coatName === 'white' ? '#3a2a20' : '#f2ede4') : null,
      owner: owner.id,
      lead: lying
        ? null
        : rng.weighted<ColorName>(['red', 'blue', 'green', 'black', 'pink', 'orange'], [4, 4, 2, 3, 2, 2]),
      loose: false,
      lying,
      phase: rng.range(0, 100),
      speed: 0,
      path: null,
      pathAt: 0,
      goal: null,
      dynamic: !lying,
    });
  };

  // ----- Groups on the dry sand -------------------------------------------------------------
  const rng = rngPeople;
  const target = Math.round(240 * crowd);
  let tries = 0;
  while (world.groups.length < target && tries < 60000) {
    tries++;
    const x = rng.range(3, WORLD_W - 3);
    const s = shore(x);
    const top = SAND_Y + 2.2;
    const bottom = s - 7.5;
    // People pack the middle of the dry sand, and crowd towards the flags and the steps.
    const v = rng.next();
    const y = top + (bottom - top) * v;
    const nearFlags = x > flags[0] - 25 && x < flags[1] + 25 ? 1 : 0;
    // Thinner right at the back under the wall, thickest towards the flags.
    const keep = 0.5 + 0.35 * nearFlags + (v < 0.14 ? -0.3 : 0.1);
    if (!rng.chance(keep)) continue;
    const type = rng.weighted<Group['type']>(
      ['family', 'couple', 'solo', 'friends', 'elders', 'picnic'],
      [33, 22, 18, 14, 8, 5],
    );
    const r =
      type === 'family' ? 2.75 : type === 'friends' ? 2.9 : type === 'solo' ? 1.45 : type === 'picnic' ? 1.65 : 1.95;
    if (!placer.fits(x, y, r)) continue;
    placer.add(x, y, r);
    const g: Group = { id: world.groups.length, type, x, y, r, members: [], umbrella: null };
    world.groups.push(g);
    buildGroup(g);
  }

  function seat(p: Person, pose: Pose, x: number, y: number, heading: number): Person {
    p.pose = pose;
    p.x = x;
    p.y = y;
    p.home = { x, y };
    p.heading = heading;
    return p;
  }

  function buildGroup(g: Group): void {
    const base = rng.range(0, Math.PI * 2);
    // Towels lie down the beach towards the sea, give or take.
    const down = Math.PI / 2 + rng.range(-0.5, 0.5);
    const sexes = (): 'f' | 'm' => (rng.chance(0.5) ? 'f' : 'm');
    const wantUmbrella =
      g.type === 'family'
        ? 0.62
        : g.type === 'couple'
          ? 0.45
          : g.type === 'solo'
            ? 0.2
            : g.type === 'elders'
              ? 0.4
              : 0.3;
    if (rng.chance(wantUmbrella)) {
      // The shade falls down and to the right of the canopy, so the umbrella stands up and left of the towels.
      const u = umbrellaFor(rng, g.x - 1.3, g.y - 1.9, g.id);
      g.umbrella = u.id;
    } else if ((g.type === 'family' || g.type === 'elders') && rng.chance(0.5)) {
      const pts: Pt[] = [];
      const a0 = -Math.PI * 0.95 + rng.range(-0.3, 0.3);
      for (let i = 0; i < 5; i++) {
        const a = a0 + i * 0.45;
        pts.push({ x: g.x + Math.cos(a) * (g.r + 0.3), y: g.y + Math.sin(a) * (g.r + 0.3) * 0.9 });
      }
      add<Windbreak>({
        kind: 'windbreak',
        id: nextId++,
        x: g.x,
        y: g.y - g.r,
        pts,
        colors: [
          rng.pick<ColorName>(['red', 'blue', 'green', 'orange', 'navy', 'purple']),
          rng.pick<ColorName>(['white', 'yellow']),
        ],
        group: g.id,
      });
    }

    const member = (p: Person): Person => {
      p.group = g.id;
      g.members.push(p.id);
      add(p);
      return p;
    };

    if (g.type === 'elders') {
      for (let i = 0; i < 2; i++) {
        const x = g.x + (i - 0.5) * 1.3;
        const y = g.y + 0.2;
        add<Deckchair>({
          kind: 'deckchair',
          id: nextId++,
          x,
          y,
          heading: down,
          colors: [rng.pick<ColorName>(['red', 'blue', 'green', 'orange', 'navy']), 'white'],
          group: g.id,
        });
        const p = member(seat(newPerson(rng, 'older', i === 0 ? 'f' : 'm', x, y), 'deckchair', x, y, down));
        if (rng.chance(0.5)) p.held = rng.pick<Held>(['book', 'newspaper']);
      }
      prop(rng, rng.chance(0.5) ? 'bag' : 'cooler', g.x + 1.5, g.y + 1.1, g.id);
      return;
    }

    if (g.type === 'picnic') {
      // Nobody home: they've all gone in the water. The gulls will notice.
      towelFor(rng, g.x, g.y, base, g.id);
      towelFor(rng, g.x + Math.cos(base + 1.6) * 1.1, g.y + Math.sin(base + 1.6) * 1.1, base, g.id);
      prop(rng, 'picnic', g.x + 0.4, g.y + 0.9, g.id);
      prop(rng, 'bag', g.x - 0.9, g.y + 0.6, g.id);
      if (rng.chance(0.6)) prop(rng, 'flipflops', g.x + 1.2, g.y - 0.6, g.id);
      return;
    }

    const adults =
      g.type === 'solo' ? 1 : g.type === 'couple' ? 2 : g.type === 'friends' ? rng.int(3, 5) : rng.int(1, 2);
    const kids = g.type === 'family' ? rng.int(1, 3) : 0;
    const n = adults;
    for (let i = 0; i < n; i++) {
      // Spread towels side by side, or in a ring for friends.
      let tx: number;
      let ty: number;
      let th: number;
      if (g.type === 'friends') {
        const a = base + (i / n) * Math.PI * 2;
        tx = g.x + Math.cos(a) * 1.6;
        ty = g.y + Math.sin(a) * 1.4;
        th = a + Math.PI / 2;
      } else {
        tx = g.x + (i - (n - 1) / 2) * 1.15 + rng.range(-0.1, 0.1);
        ty = g.y + rng.range(-0.2, 0.2);
        th = down + rng.range(-0.15, 0.15);
      }
      towelFor(rng, tx, ty, th, g.id);
      const sex = g.type === 'couple' && i === 1 ? (rng.chance(0.75) ? 'm' : 'f') : sexes();
      const p = member(newPerson(rng, rng.chance(0.08) ? 'older' : 'adult', sex, tx, ty));
      const roll = rng.next();
      if (roll < 0.46) {
        // Lying on the towel, head up the beach.
        seat(p, rng.chance(0.72) ? 'lying' : 'prone', tx, ty, th);
        if (p.pose === 'lying' && rng.chance(0.3)) p.held = rng.pick<Held>(['book', 'phone']);
        if (rng.chance(0.25)) p.asleep = true;
      } else if (roll < 0.86) {
        seat(p, 'sitting', tx, ty + 0.3, th);
        if (rng.chance(0.35)) p.held = rng.pick<Held>(['book', 'phone', 'phone', 'newspaper', 'icecream']);
      } else {
        // Up on their feet beside the towel.
        seat(p, 'standing', tx + rng.range(-0.8, 0.8), ty + rng.range(0.9, 1.4), 0);
        if (rng.chance(0.3)) p.held = rng.pick<Held>(['icecream', 'phone', 'ball']);
      }
    }
    for (let i = 0; i < kids; i++) {
      const p = member(newPerson(rng, 'child', sexes(), g.x, g.y));
      const roll = rng.next();
      const a = rng.range(0, Math.PI * 2);
      const kx = g.x + Math.cos(a) * rng.range(1.2, 2.6);
      const ky = g.y + Math.abs(Math.sin(a)) * rng.range(1.0, 2.4);
      if (roll < 0.4) {
        seat(p, 'kneeling', kx, ky, rng.range(0, Math.PI * 2));
        p.held = rng.pick<Held>(['spade', 'bucket', 'spade']);
        if (rng.chance(0.55)) {
          add(castleAt(rng, kx + rng.range(-0.9, 0.9), ky + rng.range(0.6, 1.1)));
        } else {
          prop(
            rng,
            'bucket',
            kx + rng.range(-0.7, 0.7),
            ky + 0.5,
            g.id,
            rng.pick<ColorName>(['red', 'yellow', 'blue', 'green', 'pink']),
          );
        }
      } else if (roll < 0.7) {
        towelFor(rng, kx, ky, down, g.id, true);
        seat(p, 'sitting', kx, ky + 0.2, down);
        if (rng.chance(0.4)) p.held = rng.pick<Held>(['icecream', 'bucket', 'ball']);
      } else {
        seat(p, 'standing', kx, ky, 0);
        if (rng.chance(0.4)) p.held = rng.pick<Held>(['icecream', 'spade', 'ball', 'bodyboard']);
      }
    }
    // Things people bring.
    const extras = g.type === 'family' ? rng.int(2, 4) : g.type === 'friends' ? rng.int(2, 3) : rng.int(0, 2);
    for (let i = 0; i < extras; i++) {
      const a = rng.range(0, Math.PI * 2);
      const px = g.x + Math.cos(a) * (g.r - 0.4);
      const py = g.y + Math.sin(a) * (g.r - 0.6);
      const t = rng.weighted<PropType>(
        [
          'cooler',
          'bag',
          'flipflops',
          'bottle',
          'surfboard',
          'bodyboard',
          'ball',
          'ring',
          'flamingo',
          'speaker',
          'book',
          'hat',
        ],
        [14, 22, 16, 10, 3, 6, 5, 4, 2, g.type === 'friends' ? 8 : 1, 4, 3],
      );
      prop(rng, t, px, py, g.id);
    }
    if (rng.chance(g.type === 'family' ? 0.16 : 0.07) && g.members.length) {
      const owner = world.byId.get(g.members[0]) as Person;
      const d = dogFor(rng, owner, true);
      d.x = g.x + rng.range(-1, 1);
      d.y = g.y + g.r - 0.6;
      d.owner = owner.id;
    }
  }

  function castleAt(rng: Rng, x: number, y: number): Castle {
    const n = rng.int(1, 4);
    const towers: Castle['towers'] = [];
    for (let i = 0; i < n; i++) {
      towers.push({
        dx: (i - (n - 1) / 2) * 0.42 + rng.range(-0.06, 0.06),
        dy: rng.range(-0.15, 0.15),
        r: rng.range(0.16, 0.24),
        h: rng.range(0.2, 0.36),
      });
    }
    return {
      kind: 'castle',
      id: nextId++,
      x,
      y,
      towers,
      moat: rng.chance(0.4) ? 0.55 + n * 0.18 : 0,
      flag: rng.chance(0.35) ? rng.pick<ColorName>(['red', 'yellow', 'blue', 'pink']) : null,
    };
  }

  // ----- People who move -------------------------------------------------------------------
  const walkers = Math.round(56 * crowd);
  for (let i = 0; i < walkers; i++) {
    const r2 = rngPeople;
    const x0 = r2.range(4, WORLD_W - 4);
    const len = r2.range(28, 90);
    const dir = r2.chance(0.5) ? 1 : -1;
    const x1 = clamp(x0 + dir * len, 2, WORLD_W - 2);
    const off = r2.range(-4.2, -1);
    const pts: Pt[] = [];
    const steps = 8;
    for (let k = 0; k <= steps; k++) {
      const x = x0 + ((x1 - x0) * k) / steps;
      pts.push({ x, y: shore(x) + off + r2.range(-0.4, 0.4) });
    }
    const p = add(newPerson(r2, r2.chance(0.15) ? 'older' : 'adult', r2.chance(0.5) ? 'f' : 'm', pts[0].x, pts[0].y));
    p.pose = 'walking';
    p.dynamic = true;
    p.path = makePath(pts, true);
    p.pathAt = r2.range(0, p.path.len * 2);
    p.speed = r2.range(0.9, 1.35);
    if (r2.chance(0.12)) p.held = rng.pick<Held>(['icecream', 'phone', 'surfboard']);
    if (r2.chance(0.22)) {
      const d = dogFor(r2, p, false);
      d.dynamic = true;
    }
    // Some walk in pairs.
    if (r2.chance(0.3)) {
      const q = add(newPerson(r2, p.age, r2.chance(0.6) ? (p.sex === 'f' ? 'm' : 'f') : p.sex, p.x, p.y));
      q.pose = 'walking';
      q.dynamic = true;
      q.path = makePath(
        pts.map((pt) => ({ x: pt.x, y: pt.y + 0.75 })),
        true,
      );
      q.pathAt = p.pathAt;
      q.speed = p.speed;
    }
  }

  // Children playing where the waves come in.
  const edgeKids = Math.round(42 * crowd);
  for (let i = 0; i < edgeKids; i++) {
    const r2 = rngPeople;
    const nearFlag = r2.chance(0.6);
    const x = nearFlag ? r2.range(flags[0] - 10, flags[1] + 10) : r2.range(5, WORLD_W - 5);
    const s = shore(x);
    const p = add(newPerson(r2, 'child', r2.chance(0.5) ? 'f' : 'm', x, s - r2.range(1, 5)));
    if (r2.chance(0.45)) {
      p.pose = 'kneeling';
      p.y = s - r2.range(2.5, 6.5);
      p.home = { x: p.x, y: p.y };
      p.held = r2.pick<Held>(['spade', 'bucket']);
      if (r2.chance(0.6)) add(castleAt(r2, p.x + r2.range(-0.8, 0.8), p.y + r2.range(0.5, 1)));
    } else {
      // Running down into the waves and back.
      p.pose = 'running';
      p.dynamic = true;
      const a = { x, y: s - r2.range(4, 7) };
      const b = { x: x + r2.range(-2, 2), y: s + r2.range(0.5, 2.5) };
      p.path = makePath([a, b], true);
      p.pathAt = r2.range(0, p.path.len * 2);
      p.speed = r2.range(1.3, 2.4);
      if (r2.chance(0.3)) p.held = r2.pick<Held>(['bucket', 'bodyboard', 'ball']);
    }
  }

  // Swimmers between the flags.
  const swimmers = Math.round(82 * crowd);
  for (let i = 0; i < swimmers; i++) {
    const r2 = rngPeople;
    const x = r2.range(flags[0] + 1.5, flags[1] - 1.5);
    const s = shore(x);
    const depth = Math.pow(r2.next(), 1.4);
    const y = s + 2 + depth * 18;
    const kid = r2.chance(0.25);
    const p = add(newPerson(r2, kid ? 'child' : r2.chance(0.08) ? 'older' : 'adult', r2.chance(0.5) ? 'f' : 'm', x, y));
    p.pose = depth < 0.22 ? 'wading' : 'swimming';
    p.dynamic = true;
    p.home = { x, y };
    p.hat = p.hat === 'cap' || p.hat === 'sunhat' ? 'none' : p.hat;
    if (r2.chance(kid ? 0.35 : 0.12)) p.held = r2.pick<Held>(['ring', 'ring', 'flamingo', 'bodyboard']);
  }

  // Surfers sit out the back of their bay.
  {
    const r2 = rngPeople;
    const n = Math.round(r2.range(6, 11) * crowd);
    for (let i = 0; i < n; i++) {
      const x = r2.range(surfBay[0] + 6, surfBay[1] - 6);
      const y = shore(x) + r2.range(15, 27);
      const p = add(newPerson(r2, 'adult', r2.chance(0.7) ? 'm' : 'f', x, y));
      p.pose = 'boarding';
      p.top = 'rashvest';
      p.topColor = r2.pick<ColorName>(['black', 'black', 'navy', 'blue', 'turquoise']);
      p.hat = 'none';
      p.held = 'surfboard';
      p.heldColor = r2.pick<ColorName>(['white', 'white', 'yellow', 'turquoise', 'orange']);
      p.dynamic = true;
      p.home = { x, y };
      p.heading = Math.PI / 2 + r2.range(-0.4, 0.4);
    }
  }

  // Volleyball.
  if (net) {
    const r2 = rngPeople;
    for (let i = 0; i < 4; i++) {
      const side = i < 2 ? -1 : 1;
      const x = net.x + side * r2.range(2, 3.6);
      const y = net.y + (i % 2 === 0 ? -1.4 : 1.4) + r2.range(-0.3, 0.3);
      const p = add(newPerson(r2, 'adult', r2.chance(0.5) ? 'f' : 'm', x, y));
      p.pose = 'standing';
      p.dynamic = true;
      p.home = { x, y };
      p.facing = side < 0 ? 1 : -1;
      p.hat = r2.chance(0.4) ? 'cap' : 'none';
    }
  }

  // The promenade: walkers, an ice cream queue, people on benches.
  {
    const r2 = rngPeople;
    const n = Math.round(34 * crowd);
    for (let i = 0; i < n; i++) {
      const y = r2.range(8.6, 9.7);
      const x0 = r2.range(2, WORLD_W - 2);
      const x1 = clamp(x0 + (r2.chance(0.5) ? 1 : -1) * r2.range(30, 120), 2, WORLD_W - 2);
      const p = add(newPerson(r2, r2.chance(0.2) ? 'older' : 'adult', r2.chance(0.5) ? 'f' : 'm', x0, y));
      p.pose = 'walking';
      p.dynamic = true;
      p.path = makePath(
        [
          { x: x0, y },
          { x: x1, y: y + r2.range(-0.4, 0.4) },
        ],
        true,
      );
      p.pathAt = r2.range(0, p.path.len * 2);
      p.speed = r2.range(0.9, 1.3);
      if (p.top === 'trunks' || p.top === 'bikini') p.top = 'tshirt';
      if (r2.chance(0.2)) p.held = r2.pick<Held>(['icecream', 'phone']);
      if (r2.chance(0.12)) dogFor(r2, p, false).dynamic = true;
    }
    const q = r2.int(4, 7);
    for (let i = 0; i < q; i++) {
      const x = van.x - 3.2 - i * 0.75;
      const y = van.y + 1.7 + r2.range(-0.1, 0.1);
      const p = add(newPerson(r2, r2.chance(0.3) ? 'child' : 'adult', r2.chance(0.5) ? 'f' : 'm', x, y));
      p.pose = 'standing';
      p.facing = 1;
      p.home = { x, y };
    }
  }

  // Lifeguards: one up in the tower, one down at the water by the flags.
  {
    const r2 = rngPeople;
    const up = add(newPerson(r2, 'adult', r2.chance(0.5) ? 'f' : 'm', tower.x, tower.y - 0.05));
    up.role = 'lifeguard';
    up.pose = 'standing';
    up.top = 'tshirt';
    up.topColor = 'yellow';
    up.bottom = 'red';
    up.pattern = 'plain';
    up.hat = 'cap';
    up.hatColor = 'red';
    up.held = 'none';
    world.lifeguards.push(up.id);
    const fx = (flags[0] + flags[1]) / 2 + r2.range(-6, 6);
    const down = add(newPerson(r2, 'adult', up.sex === 'f' ? 'm' : 'f', fx, shore(fx) - 2.5));
    down.role = 'lifeguard';
    down.pose = 'standing';
    down.top = 'rashvest';
    down.topColor = 'yellow';
    down.bottom = 'red';
    down.pattern = 'plain';
    down.hat = 'cap';
    down.hatColor = 'red';
    down.held = 'tube';
    down.heldColor = 'red';
    world.lifeguards.push(down.id);
  }

  // ----- Animals, boats, and kites -------------------------------------------------------------
  {
    const r2 = rngExtras;
    const flocks = r2.int(3, 5);
    for (let f = 0; f < flocks; f++) {
      const cx = r2.range(10, WORLD_W - 10);
      if (cx > flags[0] - 6 && cx < flags[1] + 6) continue;
      const cy = shore(cx) - r2.range(2, 7);
      const n = r2.int(4, 9);
      for (let i = 0; i < n; i++) {
        add<Gull>({
          kind: 'gull',
          id: nextId++,
          x: cx + r2.gauss() * 1.6,
          y: cy + r2.gauss() * 1.0,
          heading: windTo + Math.PI + r2.range(-0.6, 0.6),
          flying: false,
          alt: 0,
          phase: r2.range(0, 100),
          vx: 0,
          vy: 0,
          thief: false,
          dynamic: true,
        });
      }
    }
    const flyers = r2.int(5, 9);
    for (let i = 0; i < flyers; i++) {
      const a = r2.range(0, Math.PI * 2);
      const sp = r2.range(3, 6);
      add<Gull>({
        kind: 'gull',
        id: nextId++,
        x: r2.range(0, WORLD_W),
        y: r2.range(20, WORLD_H - 10),
        heading: a,
        flying: true,
        alt: r2.range(6, 16),
        phase: r2.range(0, 100),
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        thief: false,
        dynamic: true,
      });
    }

    const boats = r2.int(2, 5);
    for (let i = 0; i < boats; i++) {
      const type = r2.weighted<Boat['type']>(['sail', 'kayak', 'sup', 'rib'], [3, 4, 4, 1]);
      const x = r2.range(10, WORLD_W - 10);
      add<Boat>({
        kind: 'boat',
        id: nextId++,
        x,
        y: shore(x) + r2.range(type === 'sail' ? 34 : 22, type === 'sail' ? 44 : 36),
        heading: r2.chance(0.5) ? 0 : Math.PI,
        type,
        color: r2.pick<ColorName>(['red', 'yellow', 'orange', 'white', 'blue']),
        phase: r2.range(0, 100),
        speed: type === 'sail' ? r2.range(0.8, 1.6) : r2.range(0.4, 0.8),
        dynamic: true,
      });
    }

    // Kites: a few people on the dry sand flying them downwind.
    const kites = r2.int(1, 3);
    const standing = world.people.filter((p) => p.pose === 'standing' && p.group >= 0 && p.held === 'none');
    for (let i = 0; i < kites && standing.length; i++) {
      const p = standing.splice(r2.int(0, standing.length - 1), 1)[0];
      p.held = 'kite';
      add<Kite>({
        kind: 'kite',
        id: nextId++,
        flyer: p.id,
        color: r2.pick<ColorName>(['red', 'yellow', 'pink', 'turquoise', 'orange', 'purple']),
        color2: r2.pick<ColorName>(['white', 'black', 'yellow']),
        dx: Math.cos(windTo) * 14,
        dy: Math.sin(windTo) * 14,
        alt: r2.range(14, 22),
        phase: r2.range(0, 100),
        x: p.x,
        y: p.y,
      });
    }
  }

  for (const p of world.people) {
    p.facing = p.facing || 1;
  }
  return world;
}

/** Bays named for the clues: west to east, between groynes. */
export function bayPhrase(w: World, x: number): string {
  const g = w.groynes;
  const ord = ['first', 'second', 'third', 'fourth', 'fifth'];
  if (x < g[0].x) return 'west of the first groyne';
  for (let i = 0; i < g.length - 1; i++) {
    if (x < g[i + 1].x) return `between the ${ord[i]} and ${ord[i + 1]} groynes`;
  }
  return `east of the ${g.length === 3 ? 'third' : 'fourth'} groyne`;
}

/** Where something is, in words a lifeguard would use on the radio. */
export function placePhrase(w: World, x: number, y: number): string {
  const zone = zoneAt(w, x, y);
  if (zone === 'promenade') {
    if (Math.abs(x - w.van.x) < 14) return 'up on the promenade by the ice cream van';
    return 'up on the promenade';
  }
  if (zone === 'sea') {
    if (x > w.flags[0] && x < w.flags[1]) return 'in the water between the flags';
    return x < w.flags[0] ? 'in the water west of the flags' : 'in the water east of the flags';
  }
  for (const l of w.landmarks) {
    if (l.name === 'the ice cream van') continue;
    if (Math.hypot(l.x - x, l.y - y) < l.r) return `near ${l.name}`;
  }
  if (zone === 'edge') return `at the water's edge ${bayPhrase(w, x)}`;
  return bayPhrase(w, x);
}
