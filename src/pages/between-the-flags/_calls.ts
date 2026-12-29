// The day's radio calls. Each one picks somebody (or something) on the generated beach, makes sure the
// description fits them and nobody else, and records what counts as found.

import type { ColorName, Dog, Gull, Held, Message, Person, Towel, Umbrella, World } from './_world';
import { CLOTH_COLORS, PALETTE, SAND_Y, WORLD_W, makePath, placePhrase, bayPhrase, zoneAt } from './_world';
import { Rng } from './_rng';

export type CallType =
  'lost-child' | 'described' | 'outside-flags' | 'sunburn' | 'gull' | 'message' | 'twins' | 'loose-dog';

export interface Stage {
  /** What the tower hears, written on the board. */
  text: string;
  /** Ids that count as found. */
  ids: number[];
  /** True when every id must be found; false when any one will do. */
  all: boolean;
  /** Where the binoculars look if asked. */
  hint: { x: number; y: number; r: number };
}

export interface Call {
  id: string;
  type: CallType;
  title: string;
  stages: Stage[];
  /** Shown once the call is done, in place of its text. */
  done: string;
  /** Who to animate when it's done. */
  actors: number[];
}

const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];

function noun(p: Person): string {
  if (p.age === 'child') return p.sex === 'f' ? 'a girl' : 'a boy';
  if (p.age === 'older') return p.sex === 'f' ? 'an older woman' : 'an older man';
  return p.sex === 'f' ? 'a woman' : 'a man';
}

function patternWords(p: Person): string {
  if (p.pattern === 'plain') return '';
  const ink = p.topColor === 'white' || p.topColor === 'yellow' || p.topColor === 'pink' ? 'navy' : 'white';
  return p.pattern === 'striped' ? ` with ${ink} stripes` : ` with ${ink} spots`;
}

function colorWord(c: ColorName): string {
  return c;
}

/** "a red", "an orange". */
function a(c: ColorName): string {
  return /^[aeiou]/.test(c) ? `an ${c}` : `a ${c}`;
}

/** The clothes, as a lifeguard would say them over the radio. */
export function clothing(p: Person, withPattern: boolean): string {
  const pat = withPattern ? patternWords(p) : '';
  switch (p.top) {
    case 'onepiece':
      return `in ${a(p.topColor)} swimsuit${pat}`;
    case 'bikini':
      return `in ${a(p.topColor)} bikini${pat}`;
    case 'trunks':
      return `in ${colorWord(p.bottom)} trunks${pat}`;
    case 'tshirt':
      return `in ${a(p.topColor)} T-shirt${pat}`;
    case 'rashvest':
      return `in ${a(p.topColor)} rash vest${pat}`;
    case 'sundress':
      return `in ${a(p.topColor)} sundress${pat}`;
    case 'shirt':
      return `in ${a(p.topColor)} shirt${pat}`;
  }
}

function hatWords(p: Person): string {
  switch (p.hat) {
    case 'sunhat':
      return `${a(p.hatColor)} sunhat`;
    case 'cap':
      return `${a(p.hatColor)} cap`;
    case 'bucket':
      return `${a(p.hatColor)} bucket hat`;
    default:
      return 'no hat';
  }
}

const HELD_WORDS: Partial<Record<Held, string>> = {
  book: 'reading a book',
  newspaper: 'reading the paper',
  phone: 'on a phone',
  icecream: 'eating an ice cream',
  surfboard: 'carrying a surfboard',
  bucket: 'carrying a bucket',
  spade: 'carrying a spade',
  ball: 'holding a beach ball',
  kite: 'flying a kite',
  bodyboard: 'carrying a bodyboard',
  ring: 'in a rubber ring',
  flamingo: 'on an inflatable flamingo',
};

function poseClass(p: Person): string {
  switch (p.pose) {
    case 'lying':
      return 'lying';
    case 'prone':
      return 'prone';
    case 'sitting':
      return 'sitting';
    case 'deckchair':
      return 'deckchair';
    case 'kneeling':
      return 'digging';
    case 'walking':
      return 'walking';
    case 'running':
      return 'running';
    case 'swimming':
    case 'wading':
    case 'boarding':
      return 'water';
    default:
      return 'standing';
  }
}

const POSE_WORDS: Record<string, string> = {
  lying: 'lying on their back',
  prone: 'lying face down',
  sitting: 'sitting on a towel',
  deckchair: 'in a deckchair',
  digging: 'digging in the sand',
  walking: 'out walking',
  running: 'running in and out of the waves',
  water: 'in the water',
  standing: 'standing up',
};

type FeatureKey = 'noun' | 'clothes' | 'pattern' | 'hat' | 'held' | 'pose' | 'towel' | 'place';

interface Features {
  noun: string;
  clothes: string;
  pattern: string;
  hat: string;
  held: string;
  pose: string;
  towel: string;
  place: string;
}

function towelOf(w: World, p: Person): Towel | null {
  let best: Towel | null = null;
  let bd = 0.9;
  for (const it of w.items) {
    if (it.kind !== 'towel') continue;
    const d = Math.hypot(it.x - p.x, it.y - p.y);
    if (d < bd) {
      bd = d;
      best = it;
    }
  }
  return best;
}

function features(w: World, p: Person): Features {
  const t = p.pose === 'lying' || p.pose === 'prone' || p.pose === 'sitting' ? towelOf(w, p) : null;
  return {
    noun: noun(p),
    clothes: clothing(p, false),
    pattern: p.pattern,
    hat: hatWords(p),
    held: HELD_WORDS[p.held] ?? 'none',
    pose: poseClass(p),
    towel: t ? t.color : 'none',
    place: placePhrase(w, p.x, p.y),
  };
}

function matches(a: Features, b: Features, keys: FeatureKey[]): boolean {
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

function countMatches(w: World, target: Person, pool: Person[], keys: FeatureKey[]): number {
  const f = features(w, target);
  let n = 0;
  for (const q of pool) if (matches(f, features(w, q), keys)) n++;
  return n;
}

/** Build the shortest description that fits only this person, or null if none does. */
function describe(
  w: World,
  p: Person,
  pool: Person[],
  opts: { place: boolean; min: number },
): { text: string; keys: FeatureKey[] } | null {
  const f = features(w, p);
  const order: FeatureKey[] = ['noun', 'clothes', 'hat', 'pattern', 'held', 'pose', 'towel'];
  if (opts.place) order.push('place');
  const keys: FeatureKey[] = ['noun', 'clothes'];
  const usable = (k: FeatureKey) => {
    if (k === 'held') return f.held !== 'none';
    if (k === 'towel') return f.towel !== 'none';
    if (k === 'pattern') return p.pattern !== 'plain';
    return true;
  };
  for (const k of order) {
    if (keys.includes(k)) continue;
    if (keys.length >= opts.min && countMatches(w, p, pool, keys) === 1) break;
    if (usable(k)) keys.push(k);
  }
  if (countMatches(w, p, pool, keys) !== 1) return null;
  return { text: render(p, f, keys), keys };
}

function render(p: Person, f: Features, keys: FeatureKey[]): string {
  const parts: string[] = [f.noun];
  parts.push(clothing(p, keys.includes('pattern')));
  if (keys.includes('hat')) parts.push(f.hat === 'no hat' ? 'with no hat' : `wearing ${f.hat}`);
  if (keys.includes('held')) parts.push(f.held);
  if (keys.includes('towel')) parts.push(`on ${a(f.towel as ColorName)} towel`);
  else if (keys.includes('pose')) parts.push(POSE_WORDS[f.pose]);
  if (keys.includes('place')) parts.push(f.place);
  // "a woman in a red swimsuit, wearing a white sunhat, reading a book"
  return parts[0] + ' ' + parts.slice(1).join(', ');
}

function near(x: number, y: number, rng: Rng, r = 13): Stage['hint'] {
  const a = rng.range(0, Math.PI * 2);
  const d = rng.range(0, r * 0.55);
  return { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, r };
}

const MESSAGES_TARGET = [
  'HAPPY 80TH NAN',
  'HAPPY BIRTHDAY DAD',
  'HAPPY BDAY MUM',
  'HAPPY 9TH ALFIE',
  'HAPPY BDAY GRANDAD',
];
const MESSAGES_DECOY = [
  'HI MUM',
  'S + J',
  'LUCY WAS HERE',
  'BEST DAY',
  'TOM',
  'I LOVE THE SEA',
  'K + R',
  'SURF CLUB',
  'MAYA 7',
];

const ASKS: { ask: (d: string) => string; title: string; done: string }[] = [
  {
    ask: (d) => `Car keys handed in at the tower. They belong to ${d}.`,
    title: 'Keys',
    done: 'Keys back with their owner.',
  },
  { ask: (d) => `Phone call at the kiosk for ${d}.`, title: 'Phone call', done: 'Took the call at the kiosk.' },
  { ask: (d) => `A friend can't find ${d}. Can you spot them?`, title: 'Lost friend', done: 'Found by their friend.' },
  {
    ask: (d) => `Somebody's left their lights on in the car park: ${d}.`,
    title: 'Car park',
    done: 'Off to turn their lights out.',
  },
  { ask: (d) => `Purse handed in at the van. It belongs to ${d}.`, title: 'Purse', done: 'Purse back with its owner.' },
];

export function makeCalls(w: World, rng: Rng): Call[] {
  const used = new Set<number>();
  const beach = w.people.filter((p) => p.role === 'beach');
  const calls: Call[] = [];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  // ----- Lost child -----
  const lostChild = (): Call | null => {
    const families = w.groups.filter((g) => g.type === 'family' && g.umbrella !== null);
    rng.shuffle(families);
    for (const g of families) {
      const kids = g.members.map((id) => w.byId.get(id) as Person).filter((p) => p.age === 'child');
      const adults = g.members.map((id) => w.byId.get(id) as Person).filter((p) => p.age !== 'child');
      if (!kids.length || !adults.length) continue;
      const child = kids[0];
      // Wander off along the water's edge, well away from home.
      const dir = g.x < WORLD_W / 2 ? 1 : -1;
      const tx = g.x + dir * rng.range(45, 70);
      if (tx < 8 || tx > WORLD_W - 8) continue;
      const ty = w.shore(tx) - rng.range(3.5, 6);
      if (child.held === 'none' || child.held === 'icecream') {
        child.held = rng.pick<Held>(['bucket', 'spade']);
      }
      child.heldColor = rng.pick<ColorName>(['red', 'yellow', 'blue', 'green', 'pink']);
      child.x = tx;
      child.y = ty;
      child.home = { x: tx, y: ty };
      child.pose = 'standing';
      const kidsPool = beach.filter((p) => p.age === 'child');
      let desc = describe(w, child, kidsPool, { place: false, min: 3 });
      for (let tries = 0; !desc && tries < 8; tries++) {
        child.topColor = rng.pick(CLOTH_COLORS);
        child.bottom = child.topColor;
        child.pattern = rng.pick(['striped', 'spotted'] as const);
        child.hat = rng.pick(['sunhat', 'bucket', 'cap'] as const);
        child.hatColor = rng.pick(CLOTH_COLORS);
        desc = describe(w, child, kidsPool, { place: false, min: 3 });
      }
      if (!desc) continue;
      // Give the family's umbrella colours nobody else has.
      const u = w.byId.get(g.umbrella as number) as Umbrella;
      const combos: [ColorName, ColorName][] = [
        ['purple', 'white'],
        ['green', 'yellow'],
        ['orange', 'navy'],
        ['pink', 'turquoise'],
        ['navy', 'yellow'],
      ];
      const taken = (a: ColorName, b: ColorName) =>
        w.items.some((it) => it.kind === 'umbrella' && it !== u && it.colors[0] === a && it.colors[1] === b);
      const combo = combos.find(([a, b]) => !taken(a, b)) ?? combos[0];
      u.colors = combo;
      u.style = 'alternate';
      for (const it of w.items) {
        if (it.kind === 'umbrella' && it !== u && it.colors[0] === combo[0] && it.colors[1] === combo[1]) {
          it.colors = ['red', 'white'];
        }
      }
      const parent = adults[0];
      parent.pose = 'standing';
      parent.x = u.x + 1.4;
      parent.y = u.y + 1.6;
      parent.home = { x: parent.x, y: parent.y };
      parent.held = 'none';
      used.add(child.id);
      for (const a of adults) used.add(a.id);
      const age = NUMBERS[Math.min(11, Math.max(3, child.years))] || String(child.years);
      const who = child.sex === 'f' ? 'She' : 'He';
      const whose = child.sex === 'f' ? 'her' : 'his';
      const rel = parent.sex === 'f' ? 'mum' : 'dad';
      const stage1: Stage = {
        text: `Lost child at the water's edge: ${desc.text.replace(/^a (girl|boy)/, `a $1, about ${age},`)}.`,
        ids: [child.id],
        all: false,
        hint: near(child.x, child.y, rng),
      };
      const stage2: Stage = {
        text: `Got ${child.sex === 'f' ? 'her' : 'him'}. ${who} says ${whose} ${rel}'s under a ${combo[0]} and ${combo[1]} umbrella, ${bayPhrase(w, u.x)}.`,
        ids: [...g.members.filter((id) => id !== child.id), u.id],
        all: false,
        hint: near(u.x, u.y, rng, 14),
      };
      return {
        id: 'lost-child',
        type: 'lost-child',
        title: 'Lost child',
        stages: [stage1, stage2],
        done: `Reunited with ${whose} ${rel}.`,
        actors: [child.id, parent.id],
      };
    }
    return null;
  };

  // ----- Somebody described -----
  const described = (place: boolean, ask: number): Call | null => {
    const candidates = beach.filter(
      (p) =>
        !used.has(p.id) &&
        p.age !== 'child' &&
        p.group >= 0 &&
        (p.pose === 'lying' || p.pose === 'sitting' || p.pose === 'standing' || p.pose === 'deckchair'),
    );
    rng.shuffle(candidates);
    for (const p of candidates.slice(0, 80)) {
      const desc = describe(w, p, beach, { place, min: place ? 3 : 4 });
      if (!desc) continue;
      used.add(p.id);
      return {
        id: `described-${ask}`,
        type: 'described',
        title: ASKS[ask % ASKS.length].title,
        stages: [{ text: ASKS[ask % ASKS.length].ask(desc.text), ids: [p.id], all: false, hint: near(p.x, p.y, rng) }],
        done: ASKS[ask % ASKS.length].done,
        actors: [p.id],
      };
    }
    return null;
  };

  // ----- Swimmer outside the flags -----
  const outsideFlags = (): Call | null => {
    const swimmers = beach.filter(
      (p) => (p.pose === 'swimming' || p.pose === 'wading') && p.age !== 'child' && !used.has(p.id),
    );
    if (!swimmers.length) return null;
    const p = rng.pick(swimmers);
    const east = rng.chance(0.5);
    const x = east ? w.flags[1] + rng.range(9, 16) : w.flags[0] - rng.range(9, 16);
    const y = w.shore(x) + rng.range(5, 9);
    p.x = x;
    p.y = y;
    p.home = { x, y };
    p.pose = 'swimming';
    p.held = 'none';
    used.add(p.id);
    return {
      id: 'outside-flags',
      type: 'outside-flags',
      title: 'Outside the flags',
      stages: [
        {
          text: `Somebody's swimming outside the flags, ${east ? 'east' : 'west'} of them. Find them so we can whistle them back in.`,
          ids: [p.id],
          all: false,
          hint: near(x, y, rng, 12),
        },
      ],
      done: 'Back between the flags.',
      actors: [p.id],
    };
  };

  // ----- Asleep in the sun -----
  const sunburn = (): Call | null => {
    const sleepers = beach.filter((p) => {
      if (used.has(p.id) || p.pose !== 'lying' || p.age === 'child') return false;
      const g = w.groups[p.group];
      return g && g.umbrella === null && SKIN_OK(p);
    });
    rng.shuffle(sleepers);
    for (const p of sleepers) {
      const t = towelOf(w, p);
      if (!t) continue;
      p.asleep = true;
      p.hat = 'none';
      p.held = 'none';
      p.burn = 0.55;
      used.add(p.id);
      return {
        id: 'sunburn',
        type: 'sunburn',
        title: 'Asleep in the sun',
        stages: [
          {
            text: `Somebody's fallen asleep in the sun and is going pink: ${noun(p)} on ${a(t.color)} towel, ${placePhrase(w, p.x, p.y)}. Wake them up.`,
            ids: [p.id],
            all: false,
            hint: near(p.x, p.y, rng),
          },
        ],
        done: 'Awake, and under a hat.',
        actors: [p.id],
      };
    }
    return null;
  };

  // ----- A gull at somebody's lunch -----
  const gull = (): Call | null => {
    const picnics = w.groups.filter((g) => g.type === 'picnic');
    if (!picnics.length) return null;
    const g = rng.pick(picnics);
    const id = w.items.length + 10000;
    const thief: Gull = {
      kind: 'gull',
      id,
      x: g.x + 0.85,
      y: g.y + 1.05,
      heading: Math.PI,
      flying: false,
      alt: 0,
      phase: rng.range(0, 100),
      vx: 0,
      vy: 0,
      thief: true,
      dynamic: true,
    };
    w.items.push(thief);
    w.byId.set(id, thief);
    return {
      id: 'gull',
      type: 'gull',
      title: 'Gull',
      stages: [
        {
          text: `A gull is helping itself to somebody's picnic while they're in the sea, ${placePhrase(w, g.x, g.y)}. Shoo it.`,
          ids: [id],
          all: false,
          hint: near(g.x, g.y, rng),
        },
      ],
      done: 'Shooed.',
      actors: [id],
    };
  };

  // ----- Writing in the sand -----
  const message = (): Call | null => {
    const spots: { x: number; y: number }[] = [];
    for (let i = 0; i < 40 && spots.length < 5; i++) {
      const x = rng.range(12, WORLD_W - 12);
      const y = w.shore(x) - rng.range(3.2, 5.2);
      if (spots.some((s) => Math.abs(s.x - x) < 22)) continue;
      if (w.groynes.some((g) => Math.abs(g.x - x) < 7)) continue;
      if (zoneAt(w, x, y) === 'sea') continue;
      spots.push({ x, y });
    }
    if (spots.length < 4) return null;
    const target = rng.pick(MESSAGES_TARGET);
    const decoys = rng.shuffle([...MESSAGES_DECOY]).slice(0, spots.length - 1);
    let targetId = 0;
    let tx = 0;
    let ty = 0;
    spots.forEach((s, i) => {
      const text = i === 0 ? target : decoys[i - 1];
      const m: Message = {
        kind: 'message',
        id: w.items.length + 20000 + i,
        x: s.x,
        y: s.y,
        text,
        size: text.length > 10 ? 0.75 : 0.95,
        heading: rng.range(-0.12, 0.12),
        heart: text.includes('+'),
      };
      w.items.push(m);
      w.byId.set(m.id, m);
      if (i === 0) {
        targetId = m.id;
        tx = s.x;
        ty = s.y;
      }
    });
    return {
      id: 'message',
      type: 'message',
      title: 'In the sand',
      stages: [
        {
          text: `Somebody's written a birthday message in the sand down by the water. Find it before the tide does.`,
          ids: [targetId],
          all: false,
          hint: near(tx, ty, rng, 15),
        },
      ],
      done: `It says ${target}.`,
      actors: [],
    };
  };

  // ----- Dressed alike -----
  const twins = (): Call | null => {
    const pool = beach.filter(
      (p) =>
        !used.has(p.id) && p.age !== 'older' && (p.pose === 'standing' || p.pose === 'sitting' || p.pose === 'walking'),
    );
    rng.shuffle(pool);
    for (let i = 0; i < pool.length; i++) {
      const a = pool[i];
      const b = pool.find((q) => q !== a && q.age === a.age && q.sex === a.sex && Math.abs(q.x - a.x) > 40);
      if (!b) continue;
      // Dress them the same, in something nobody else has on.
      const looks: [ColorName, 'striped' | 'spotted'][] = [
        ['orange', 'spotted'],
        ['purple', 'striped'],
        ['turquoise', 'spotted'],
        ['yellow', 'striped'],
        ['green', 'spotted'],
        ['pink', 'striped'],
      ];
      for (const [col, pat] of rng.shuffle(looks)) {
        a.topColor = col;
        a.pattern = pat;
        a.bottom = a.top === 'trunks' || a.top === 'bikini' || a.top === 'onepiece' ? col : a.bottom;
        a.hat = rng.pick(['cap', 'bucket', 'sunhat'] as const);
        a.hatColor = rng.pick<ColorName>(['white', 'navy', 'red', 'yellow']);
        for (const k of ['top', 'topColor', 'pattern', 'bottom', 'hat', 'hatColor'] as const) {
          (b as unknown as Record<string, unknown>)[k] = a[k];
        }
        const keys: FeatureKey[] = ['clothes', 'pattern', 'hat'];
        if (countMatches(w, a, beach, keys) === 2) {
          used.add(a.id);
          used.add(b.id);
          const what = `${clothing(a, true).replace(/^in /, '')} and ${hatWords(a)}`;
          return {
            id: 'twins',
            type: 'twins',
            title: 'Dressed alike',
            stages: [
              {
                text: `Two people turned up dressed exactly the same today: ${what}. Find them both.`,
                ids: [a.id, b.id],
                all: true,
                hint: near(a.x, a.y, rng, 16),
              },
            ],
            done: 'Both found. They saw the funny side.',
            actors: [a.id, b.id],
          };
        }
      }
    }
    return null;
  };

  // ----- A dog on the loose -----
  const looseDog = (): Call | null => {
    const owners = beach.filter((p) => p.y < 10 && p.pose === 'walking' && !used.has(p.id));
    if (!owners.length) return null;
    const owner = rng.pick(owners);
    owner.path = null;
    owner.pose = 'standing';
    owner.y = 9.4;
    owner.home = { x: owner.x, y: owner.y };
    owner.facing = 1;
    used.add(owner.id);
    const coats: [string, string, string | null][] = [
      ['golden', '#d8a656', null],
      ['black and white', '#1f1d1c', '#f2ede4'],
      ['brown', '#7a4a2a', null],
      ['grey', '#8f8c88', '#f2ede4'],
    ];
    const [coatName, coat, patch] = rng.pick(coats);
    const lead = rng.pick<ColorName>(['red', 'blue', 'green', 'orange', 'pink']);
    // Roams a stretch of the beach, a long way from home.
    const cx = owner.x < WORLD_W / 2 ? rng.range(owner.x + 50, WORLD_W - 25) : rng.range(25, owner.x - 50);
    if (cx < 15 || cx > WORLD_W - 15) return null;
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const x = cx + (i - 2.5) * rng.range(4, 7);
      pts.push({ x, y: rng.range(SAND_Y + 12, w.shore(x) - 4) });
    }
    const id = w.items.length + 30000;
    const d: Dog = {
      kind: 'dog',
      id,
      x: pts[0].x,
      y: pts[0].y,
      heading: 0,
      size: 1.05,
      coat,
      coatName,
      patch,
      owner: owner.id,
      lead,
      loose: true,
      lying: false,
      phase: rng.range(0, 100),
      speed: 0,
      path: makePath(pts, true),
      pathAt: rng.range(0, 40),
      goal: null,
      dynamic: true,
    };
    w.items.push(d);
    w.byId.set(id, d);
    return {
      id: 'loose-dog',
      type: 'loose-dog',
      title: 'Dog on the loose',
      stages: [
        {
          text: `Dog on the loose: ${/^[aeiou]/.test(coatName) ? 'an' : 'a'} ${coatName} dog trailing a ${lead} lead, last seen ${bayPhrase(w, cx)}. Its owner's waiting on the promenade.`,
          ids: [id],
          all: false,
          hint: { x: cx, y: (pts[0].y + pts[3].y) / 2, r: 18 },
        },
      ],
      done: 'Back on the lead.',
      actors: [id, owner.id],
    };
  };

  // Calls that move people or change their clothes go first; descriptions are written last, against the
  // beach as it will actually look, so each still fits exactly one person.
  const extras = rng.shuffle([sunburn, gull, message, twins, looseDog]);
  const rest: Call[] = [];
  for (const f of extras) {
    if (rest.length >= 4) break;
    const c = f();
    if (c) rest.push(c);
  }
  const flags = outsideFlags();
  const lost = lostChild();
  const askA = rng.int(0, 4);
  const first = described(true, askA);
  const last = described(false, askA + 1 + rng.int(0, 3));
  for (const c of [first, flags, lost, ...rest, last]) if (c) calls.push(c);
  // The pair dressed alike must still be the only two dressed that way.
  const tw = calls.find((c) => c.type === 'twins');
  if (tw) {
    const [ida] = tw.stages[0].ids;
    const pa = w.byId.get(ida) as Person;
    if (countMatches(w, pa, beach, ['clothes', 'pattern', 'hat']) !== 2) calls.splice(calls.indexOf(tw), 1);
  }
  // Make sure each call's text starts with a capital.
  for (const c of calls) for (const s of c.stages) s.text = cap(s.text);
  return calls;
}

function SKIN_OK(p: Person): boolean {
  // Pinking shows best on the lighter skin tones.
  return p.skin <= 2;
}

export function colourOf(c: ColorName): string {
  return PALETTE[c];
}
