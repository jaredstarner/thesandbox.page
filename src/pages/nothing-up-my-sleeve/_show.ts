// The running order. Each trick is a function that talks, waits for the visitor, and moves cards; leaving a trick
// throws a walkout through whatever it was waiting on.

import { Eye } from './_eye';
import { makeDeck, RATIO, tear } from './_faces';
import { openNotes } from './_notes';
import { PASSAGES } from './_passages';
import { Riffle, type Side } from './_riffle';
import { fingerprint, seal, type Sealed } from './_seal';
import { Sound } from './_sound';
import { Stage } from './_stage';
import { easeInOut, inPile, Piece, Table, Walkout, type Placed, type Pose } from './_table';
import {
  bury,
  card,
  closeBook,
  commonEnd,
  cut,
  dealOff,
  fairDrops,
  lastOneLeft,
  messPacket,
  nameOf,
  riffle,
  SPELL,
  stackedDeck,
  SUITS,
  tornStack,
  turnTop,
  twoPiles,
  type Card,
  type Half,
  type Suit,
  type Turned,
} from './_tricks';

type Point = { x: number; y: number };

const root = document.querySelector<HTMLElement>('.sleeve')!;
const $ = <T extends Element = HTMLElement>(q: string) => root.querySelector<T>(q)!;
const pickOne = (n: number) => Math.floor(Math.random() * n);

const font = getComputedStyle(root).getPropertyValue('--font-sleeve').trim();
const deck = makeDeck(font);
deck.back.toBlob((png) => {
  if (png) root.style.setProperty('--back', `url(${URL.createObjectURL(png)})`);
});

const felt = $('.felt');
const table = new Table($('.table'), felt, deck);
const stage = new Stage(root, table);
const eye = new Eye($<SVGSVGElement>('.eye'));
const sound = new Sound();
const envelope = $<HTMLButtonElement>('.envelope');
const passageEl = $('.passage');
const dark = $('.dark');

const NEW_DECK: Card[] = ([2, 1, 0, 3] as Suit[]).flatMap((s) => Array.from({ length: 13 }, (_, i) => card(i + 1, s)));
const pieces = new Map<number, Piece>(NEW_DECK.map((c) => [c.id, table.cardPiece(c)]));
const of = (c: Card) => pieces.get(c.id)!;

const pause = (ms: number) => table.wait(ms);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const COUNTS = ['no cards', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
const count = (n: number) => COUNTS[n] ?? String(n);

/** A small repeatable random, so the front and back of a card tear along the same line. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* -------------------------------------------------------------------------------------------------- the promise */

let story = pickOne(PASSAGES.length);
let royal = pickOne(4) as Suit;
let letter!: Sealed;
const played = new Set<number>();
let lastShuffle: { left: number; right: number; drops: Side[]; pack: Card[] } | null = null;

async function sealLetter() {
  const now = new Date();
  letter = await seal(PASSAGES[story].ends, royal, now);
  letter.hash.match(/.{16}/g)!.forEach((row, i) => {
    $(`[data-hash="${i}"]`).textContent = row.replace(/(.{4})(?=.)/g, '$1 ');
  });
  $('[data-time]').textContent = now.toLocaleTimeString('en-GB', { hour12: false });
  $('[data-day]').textContent = now
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    .toUpperCase();
}

const slip = $<HTMLDialogElement>('.slip');
envelope.addEventListener('click', () => {
  if (root.dataset.act === 'post') return;
  slip.querySelector('code')!.textContent = letter.hash;
  slip.showModal();
});
slip.addEventListener('click', (e) => {
  if (e.target === slip || (e.target as Element).closest('[data-shut]')) slip.close();
});

async function copy(text: string, button: HTMLButtonElement) {
  const was = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Couldn’t copy';
  }
  setTimeout(() => (button.textContent = was), 1600);
}
const copyHash = $<HTMLButtonElement>('[data-copy]');
copyHash.addEventListener('click', () => void copy(letter.hash, copyHash));

/* -------------------------------------------------------------------------------------------------- arrangements */

/** Out of the way, below the edge of the table. */
const away = (cards: readonly Card[]): Placed[] =>
  cards.map((c, i) => ({ piece: of(c), pose: { x: i * 0.2, y: table.h / 2 + 420, w: 130, z: i, flat: i > 0 } }));

const others = (used: readonly Card[]) => {
  const ids = new Set(used.map((c) => c.id));
  return NEW_DECK.filter((c) => !ids.has(c.id));
};

/** A packet laid in a row with the top card on the right, so every corner shows. */
function rowPose(i: number, n: number, w: number, step: number, up: boolean): Pose {
  const u = n > 1 ? i / (n - 1) - 0.5 : 0;
  return { x: ((n - 1) / 2 - i) * step, y: u * u * 10, r: -u * 3, w, up, z: n - i };
}

/** Which card of a row a point falls on, counting from the top of the packet. */
const hitRow = (x: number, n: number, w: number, step: number) =>
  Math.max(0, Math.min(n - 1, Math.ceil((((n - 1) / 2) * step - w / 2 - x) / step)));

/* ------------------------------------------------------------------------------------------------ hands on cards */

/** Raise the card under the pointer a little. */
function hover(find: (p: Point) => Piece | null): () => void {
  let now: Piece | null = null;
  const set = (p: Piece | null) => {
    if (p === now) return;
    now?.el.classList.remove('near');
    p?.el.classList.add('near');
    now = p;
  };
  const move = (e: PointerEvent) => set(e.pointerType === 'touch' ? null : find(table.local(e)));
  const out = () => set(null);
  felt.addEventListener('pointermove', move);
  felt.addEventListener('pointerleave', out);
  return () => {
    set(null);
    felt.removeEventListener('pointermove', move);
    felt.removeEventListener('pointerleave', out);
  };
}

/** Let the visitor press the table itself. */
function onTable(press: (p: Point) => void): () => void {
  felt.dataset.hand = '';
  const f = (e: PointerEvent) => {
    if (!(e.target as Element).closest('button')) press(table.local(e));
  };
  felt.addEventListener('pointerdown', f);
  return () => {
    delete felt.dataset.hand;
    felt.removeEventListener('pointerdown', f);
  };
}

/** Follow a press on the table from down to up, wherever it goes in between. */
function onDrag(down: (e: PointerEvent) => void, move: (e: PointerEvent) => void, up: () => void): () => void {
  felt.dataset.hand = '';
  felt.addEventListener('pointerdown', down);
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  return () => {
    delete felt.dataset.hand;
    felt.removeEventListener('pointerdown', down);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
  };
}

/** A button that works for as long as it is held, by pointer or by key. */
function holdButton(text: string, start: () => void, stop: () => void): HTMLButtonElement {
  const b = stage.button({ text }, () => undefined);
  b.style.touchAction = 'none';
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    start();
  });
  b.addEventListener('keydown', (e) => {
    if (e.repeat || (e.key !== ' ' && e.key !== 'Enter')) return;
    e.preventDefault();
    start();
  });
  for (const t of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) b.addEventListener(t, stop);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  return b;
}

/* ------------------------------------------------------------------------------------------------------ the bill */

let spin = -24;

function ring(): Placed[] {
  const reach = Math.min(table.w, table.h) / 2;
  const w = Math.min(270, reach * 0.36);
  const r = reach - (w * RATIO) / 2 - 8;
  return NEW_DECK.map((c, i) => {
    const deg = (i / 52) * 360 + spin;
    const a = (deg * Math.PI) / 180;
    return { piece: of(c), pose: { x: Math.sin(a) * r, y: -Math.cos(a) * r, r: deg, w, up: true, z: i } };
  });
}

async function bill() {
  for (const c of NEW_DECK) if (!table.pieces.has(of(c))) table.add(of(c), { x: 0, y: 0, w: 60, z: 0, flat: true });
  await table.arrange(ring, { ms: 1100, stagger: 13, ease: easeInOut });
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const p of table.pieces) p.el.style.willChange = 'transform';
  table.onFrame((dt) => {
    spin += dt * 0.0022;
    for (const { piece, pose } of ring()) if (!piece.flight) table.place(piece, pose);
  });
}

/* ------------------------------------------------------------------------------------------------ one: any word */

function example(): Node {
  const t = document.createElement('template');
  t.innerHTML =
    'Say you chose <span class="eg"><b>cat</b><i data-n="1">sat</i><i data-n="2">by</i><i data-n="3">the</i></span>. Three letters, so three words on. Stop when the next move would run off the end.';
  return t.content;
}

async function word(): Promise<void> {
  void table.arrange(() => away(NEW_DECK), { ms: 600, stagger: 4 });
  const { opening, rest, ends } = PASSAGES[story];
  const first = opening.split(' ');
  const words = [...first, ...rest.split(' ')];
  const end = commonEnd(words, first.length);
  if (end === null) throw new Error('that story no longer brings everyone to the same word');
  const spans = words.map((w, i) => {
    const s = document.createElement('span');
    s.textContent = w;
    if (i < first.length) s.className = 'first';
    return s;
  });
  passageEl.replaceChildren(...spans.flatMap((s, i) => (i ? [' ', s] : [s])));
  passageEl.className = 'passage';
  passageEl.hidden = false;

  stage.say('Pick any word in the yellow line, and don’t tell me which.', 'Don’t click on it. Just remember it.');
  await stage.ask('I’ve got one');
  eye.shut();
  stage.say('Count its letters and move on that many words. Then do the same from there.', example());
  await stage.ask('I can’t go any further');
  stage.say('My eye has been shut, and all you’ve done is press two buttons.');
  await pause(2600);

  const named = spans[end];
  const box = named.getBoundingClientRect();
  const whole = passageEl.getBoundingClientRect();
  const page = root.getBoundingClientRect();
  const x = whole.left + whole.width / 2;
  const y = whole.top + whole.height / 2;
  named.className = 'named';
  named.style.translate = `${x - (box.left + box.width / 2)}px ${y - (box.top + box.height / 2)}px`;
  dark.style.setProperty('--lx', `${x - page.left}px`);
  dark.style.setProperty('--ly', `${y - page.top}px`);
  passageEl.classList.add('told');
  dark.classList.add('on');
  await pause(1500);
  named.textContent = ends;
  eye.wake();
  eye.watch({ x, y });
  sound.chord();
  stage.say('This is the word you stopped on.');
  await pause(700);
  const agreed = (await stage.ask('Yes, it is', { text: 'No, it isn’t' })) === 0;
  if (!agreed) {
    dark.classList.remove('on');
    passageEl.hidden = true;
    stage.say(
      'Then one of us lost count, and I’m a computer.',
      'Try again from any yellow word. It doesn’t have to be the same one.',
    );
    await stage.ask('Try again');
    eye.watch(null);
    return word();
  }
  stage.say('That’s the first line of the letter.', 'There are three more, and for those you’ll need the cards.');
  await stage.ask('Next trick');
}

/* --------------------------------------------------------------------------------------- two: shuffle it yourself */

/** C(52, 26) ways for the colours to fall, 2^26 of them with a red and a black in every pair. */
const PAIR_ODDS = '7,389,762';

type Grid = 'dealt' | 'suits' | 'runs';

/** Fifty-two places: thirteen across and four down, or the other way about on a narrow screen. */
function gridPose(slot: number, mode: Grid): Pose {
  const n = table.narrow;
  const four = mode === 'runs' ? Math.floor(slot / 13) : slot % 4;
  const thirteen = mode === 'runs' ? slot % 13 : Math.floor(slot / 4);
  const col = n ? four : thirteen;
  const row = n ? thirteen : four;
  const cols = n ? 4 : 13;
  const rows = n ? 13 : 4;
  // Pairs sit a little closer together than fours do.
  const nudge = mode === 'dealt' ? (four < 2 ? -1 : 1) * 6 : 0;
  const px = Math.min(table.w / cols, n ? 100 : 108 * table.k);
  const w = px * (n ? 0.88 : 0.91);
  const h = w * RATIO;
  const py = Math.min(h * 1.07, (table.h - h - 14) / (rows - 1));
  return {
    x: (col - (cols - 1) / 2) * px + (n ? nudge : 0),
    y: (row - (rows - 1) / 2) * py + (n ? 0 : nudge),
    w,
    up: true,
    z: 10 + row * 20 + col,
  };
}

/** Suits in the order a patience player lays them out. */
const order = (s: Suit) => [2, 1, 0, 3][s];

function longest(drops: readonly Side[]) {
  let best = 0;
  let run = 0;
  drops.forEach((s, i) => {
    run = s === drops[i - 1] ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

async function cutTheDeck(start: Card[]): Promise<Card[]> {
  let pack = start;
  const w = () => (table.narrow ? 74 : 124 * table.k);
  const step = () => (Math.min(table.w - 24, 1120 * table.k) - w()) / 51;
  const spread = (): Placed[] =>
    pack.map((c, i) => {
      const pose = rowPose(i, 52, w(), step(), false);
      return { piece: of(c), pose: { ...pose, y: pose.y * 3 - 8, r: (pose.r ?? 0) * 1.6 } };
    });
  stage.say('Fifty-two cards. Cut them wherever you like.', 'Tap a card to cut there, as many times as you want.');
  sound.slide(400);
  await table.arrange(spread, { ms: 700, stagger: 7, ease: easeInOut });
  for (let cuts = 0; ;) {
    const at = await table.until<number | null>((go) => {
      const find = (p: Point) => hitRow(p.x, 52, w(), step());
      const off = [
        onTable((p) => go(find(p))),
        hover((p) => (Math.abs(p.y) < w() ? of(pack[find(p)]) : null)),
        stage.show(
          stage.button({ text: 'That’s cut', main: true, off: cuts === 0 }, () => go(null)),
          stage.button({ text: 'Cut it anywhere' }, () => go(1 + pickOne(51))),
        ),
      ];
      return () => off.forEach((f) => f());
    });
    if (at === null) return pack;
    if (at === 0) continue;
    const moved = new Set(pack.slice(0, at).map((c) => c.id));
    pack = cut(pack, at);
    cuts++;
    sound.slide(260);
    await table.arrange(spread, { ms: 540, ease: easeInOut, delay: (p) => (moved.has(p.card!.id) ? 0 : 70) });
    sound.snap();
    stage.small(cuts === 1 ? 'Cut once. Again, if you like.' : `Cut ${cuts} times.`);
  }
}

async function dealSomeOff(pack: readonly Card[]): Promise<{ dealt: number; piles: () => Placed[] }> {
  let dealt = 0;
  const w = () => (table.narrow ? 118 : Math.min(178 * table.k, (table.h * 0.9) / RATIO));
  const gap = () => w() * (table.narrow ? 0.66 : 0.78);
  const piles = (): Placed[] => [
    ...pack.slice(0, dealt).map((c, i) => ({ piece: of(c), pose: inPile(i, dealt, gap(), 4, w(), false, 100) })),
    ...pack
      .slice(dealt)
      .reverse()
      .map((c, i) => ({ piece: of(c), pose: inPile(i, 52 - dealt, -gap(), 4, w()) })),
  ];
  stage.say('Now deal some of them into a second pile. Stop whenever you feel like it.');
  await table.arrange(piles, { ms: 520, stagger: 4, ease: easeInOut });
  await table.until<void>((go) => {
    let on = false;
    let owed = 0;
    const stop = () => {
      on = false;
    };
    const enough = stage.button({ text: 'That’ll do', main: true, off: true }, () => go());
    const one = () => {
      if (dealt >= 51) return stop();
      const c = pack[dealt++];
      table.keep(piles);
      void table
        .send(of(c), inPile(dealt - 1, dealt, gap(), 4, w(), false, 100), {
          ms: 250,
          lift: 0.7,
          land: () => sound.snap(0.7),
        })
        .catch(() => undefined);
      stage.small(`${dealt} dealt, ${52 - dealt} left.`);
      enough.disabled = false;
    };
    const start = () => {
      if (on) return;
      on = true;
      owed = 0;
      one();
    };
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
    const off = [
      table.onFrame((dt) => {
        if (!on) return;
        for (owed += dt; owed > 88; owed -= 88) one();
      }),
      onTable(start),
      stage.show(holdButton('Hold to deal', start, stop), enough),
    ];
    return () => {
      off.forEach((f) => f());
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
    };
  });
  await pause(280);
  return { dealt, piles };
}

async function riffleThem(left: Card[], right: Card[], piles: () => Placed[]): Promise<Card[]> {
  stage.say(
    'Now shuffle the two piles together.',
    table.narrow
      ? 'Hold a finger on the left or the right to let those cards fall. Slide across to switch.'
      : 'Hold the mouse on the left or the right to let those cards fall, and slide across to switch. The arrow keys work too.',
  );
  await table.arrange(() => piles().map(({ piece, pose }) => ({ piece, pose: { ...pose, fade: 0 } })), { ms: 260 });
  const rf = new Riffle(left.length, right.length);
  const fit = () => rf.resize(table.w, table.h);
  fit();
  felt.append(rf.el);
  table.resized.add(fit);
  const offStep = table.onFrame((dt) => rf.step(dt));
  rf.onDrop = () => sound.flick();
  try {
    await table.until<void>((go) => {
      let holding = false;
      let auto: Side[] | null = null;
      let owed = 0;
      const side = (e: PointerEvent): Side => (table.local(e).x < 0 ? 'l' : 'r');
      const release = () => {
        holding = false;
        rf.hold(null);
      };
      const key = (e: KeyboardEvent) => {
        const s = e.key === 'ArrowLeft' ? 'l' : e.key === 'ArrowRight' ? 'r' : null;
        if (!s || auto) return;
        e.preventDefault();
        rf.hold(e.type === 'keydown' ? s : null);
      };
      addEventListener('keydown', key);
      addEventListener('keyup', key);
      const off = [
        onDrag(
          (e) => {
            if (auto) return;
            holding = true;
            rf.hold(side(e));
          },
          (e) => {
            if (holding) rf.hold(side(e));
          },
          release,
        ),
        table.onFrame((dt) => {
          if (!auto) return;
          for (owed += dt; owed > 46 && auto.length; owed -= 46) rf.drop(auto.shift()!);
        }),
        stage.show(
          stage.button({ text: 'Riffle them for me' }, () => {
            release();
            auto ??= fairDrops(rf.left, rf.right, Math.random);
          }),
        ),
      ];
      rf.onEmpty = go;
      return () => {
        off.forEach((f) => f());
        removeEventListener('keydown', key);
        removeEventListener('keyup', key);
      };
    });
    await pause(420);
    const clump = longest(rf.drops);
    stage.say(
      clump > 9
        ? 'You let a whole slab go there. That’s fine, it’s your shuffle.'
        : clump > 3
          ? `Nice and uneven. You dropped ${count(clump)} together at one point.`
          : 'Very neat. You’ve done this before.',
    );
    await stage.ask('Push them together');
    rf.square();
    sound.slide(260);
    await pause(720);
  } finally {
    offStep();
    table.resized.delete(fit);
    rf.el.classList.add('gone');
    setTimeout(() => rf.el.remove(), 320);
  }
  const pack = riffle(left, right, rf.drops);
  lastShuffle = { left: left.length, right: right.length, drops: [...rf.drops], pack };
  return pack;
}

async function shuffle() {
  let pack = await cutTheDeck(stackedDeck(1 + pickOne(13), pickOne(4)));
  const { dealt: n, piles } = await dealSomeOff(pack);
  const halves = dealOff(pack, n);
  pack = await riffleThem(halves.rest, halves.dealt, piles);

  // Two at a time, off the top.
  let shown = 0;
  let front = false;
  const stock = (i: number): Pose =>
    table.narrow
      ? inPile(i, 52, -table.w / 2 + 44, table.h / 2 + 54, 78)
      : inPile(i, 52, -table.w / 2 + 70, table.h / 2 + 62, 112);
  /** A pair held up in the middle of the table. */
  const held = (j: number): Pose => {
    const w = table.narrow ? 150 : Math.min(210 * table.k, (table.h * 0.8) / RATIO);
    return { x: (j - 0.5) * w * 1.06, y: 0, r: j ? 2 : -2, w, up: true, z: 600 + j };
  };
  const dealt = (i: number) => (front && i >= shown - 2 ? held(i - shown + 2) : gridPose(i, 'dealt'));
  const table52 = (): Placed[] => pack.map((c, i) => ({ piece: of(c), pose: i < shown ? dealt(i) : stock(51 - i) }));
  for (const { piece, pose } of table52()) table.place(piece, { ...pose, fade: 0 });
  await table.arrange(table52, { ms: 420 });
  const two = (k: number): Promise<unknown> => {
    const at = shown;
    if (front) for (const j of [1, 2]) void table.send(of(pack[at - j]), gridPose(at - j, 'dealt'), { ms: 460 });
    front = k < 3;
    shown += 2;
    table.keep(table52);
    const both = Promise.all(
      [0, 1].map((j) =>
        table.send(of(pack[at + j]), dealt(at + j), {
          ms: 420,
          lift: 0.8,
          delay: () => j * 90,
          land: () => {
            sound.snap(0.8);
            if (j) sound.bar(Math.floor(k / 2.2), 0.8);
          },
        }),
      ),
    );
    both.catch(() => undefined);
    return both;
  };
  stage.say('Nobody knows that order, not even you. Turn over the top two.');
  await stage.ask('Turn over two');
  await two(0);
  stage.say('A red and a black.');
  await stage.ask('Two more');
  await two(1);
  stage.say('A red and a black.');
  await stage.ask('Two more');
  await two(2);
  stage.say('A red and a black. I think they’ll all be like that.');
  await stage.ask('Deal the rest');
  const going: Promise<unknown>[] = [];
  for (let k = 3; k < 26; k++) {
    going.push(two(k));
    await pause(Math.max(96, 300 - (k - 3) * 17));
  }
  await Promise.all(going);
  sound.chord();
  stage.say('Twenty-six pairs, each a red and a black.', `A fair shuffle does that about once in ${PAIR_ODDS} tries.`);
  await stage.ask('Is that all?');

  /** The cards in blocks of `size`, each block sorted on its own. */
  const blocks = (mode: Grid, size: number, sort: (a: Card, b: Card) => number): Placed[] =>
    Array.from({ length: 52 / size }, (_, i) => pack.slice(i * size, (i + 1) * size).sort(sort))
      .flat()
      .map((c, i) => ({ piece: of(c), pose: gridPose(i, mode) }));
  stage.say('No. Take them in fours.');
  await pause(900);
  await table.arrange(() => blocks('suits', 4, (a, b) => order(a.suit) - order(b.suit)), {
    ms: 620,
    lift: 0.5,
    delay: (_, i) => Math.floor(i / 4) * 46,
    ease: easeInOut,
    land: (_, i) => {
      if (i % 4 === 0) sound.snap(0.6);
    },
  });
  sound.chord();
  stage.say('Every four has a spade, a heart, a club and a diamond.', 'No card left its own four.');
  await stage.ask('And now?');

  stage.say('Now back to the order you made, and in thirteens.');
  await table.arrange(() => blocks('runs', 13, () => 0), { ms: 700, lift: 0.4, stagger: 11, ease: easeInOut });
  await pause(900);
  sound.slide(500);
  await table.arrange(() => blocks('runs', 13, (a, b) => a.rank - b.rank), {
    ms: 900,
    lift: 0.4,
    delay: (_, i) => Math.floor(i / 13) * 240 + (i % 13) * 14,
    ease: easeInOut,
    land: (_, i) => {
      if (i % 13 === 0) sound.snap(0.7);
    },
  });
  sound.chord();
  stage.say('Every thirteen runs from ace to king.', 'You did the cutting, the dealing and the shuffling.');
  await stage.ask('Next trick');
}

/* ------------------------------------------------------------------------------------------------ three: the mess */

async function mess() {
  const flush = [10, 11, 12, 13, 1].map((r) => card(r, royal));
  const dullCards = others(flush).filter((c) => c.suit !== royal || c.rank < 8);
  const junk = Array.from({ length: 5 }, () => dullCards.splice(pickOne(dullCards.length), 1)[0]);
  const jumble = [0, 1, 2, 3, 4].sort(() => Math.random() - 0.5);
  let pack: Turned[] = messPacket(royal, junk, jumble);
  const ten = pack.map((t) => t.card);
  const spare = others(ten);
  const isFlush = (t: Turned) => flush.some((c) => c.id === t.card.id);

  const w = () => (table.narrow ? Math.min(104, table.w * 0.27) : Math.min(158 * table.k, table.h * 0.44));
  const step = () => Math.min(w() * 0.74, (table.w - w() - 8) / 9);
  const row = (): Placed[] => [
    ...pack.map((t, i) => ({ piece: of(t.card), pose: rowPose(i, 10, w(), step(), t.up) })),
    ...away(spare),
  ];
  stage.say(
    'Ten cards, face down. I’d like you to ruin them.',
    'Tap a card to cut there. Turn two or four over together, off the top.',
  );
  sound.slide(300);
  await table.arrange(row, { ms: 640, stagger: 26, ease: easeInOut });
  const top = document.createElement('span');
  top.textContent = 'top';
  const offMark = stage.mark(top, () => ({ x: 4.5 * step(), y: (w() * RATIO) / 2 + 14 }));

  const cutAt = async (at: number, ms = 440) => {
    const moved = new Set(pack.slice(0, at).map((t) => t.card.id));
    pack = cut(pack, at);
    sound.slide(160);
    const delay = (p: Piece) => (p.card && moved.has(p.card.id) ? 0 : 40);
    await table.arrange(row, { ms, ease: easeInOut, delay });
    sound.snap(0.8);
  };
  const turn = async (n: number, ms = 520) => {
    pack = turnTop(pack, n);
    const block = new Set(pack.slice(0, n).map((t) => of(t.card)));
    sound.slide(120);
    const still = row().filter(({ piece }) => !block.has(piece));
    for (const { piece, pose } of still) if (!piece.flight) table.place(piece, pose);
    table.keep(row);
    await Promise.all(
      row()
        .filter(({ piece }) => block.has(piece))
        .map(({ piece, pose }) => table.send(piece, pose, { ms, lift: 1, arc: 54, ease: easeInOut })),
    );
    sound.snap();
  };

  for (let moves = 0; ;) {
    const did = await table.until<number | 'two' | 'four' | 'dozen' | 'done'>((go) => {
      const find = (p: Point) => hitRow(p.x, 10, w(), step());
      const off = [
        onTable((p) => go(find(p))),
        hover((p) => (Math.abs(p.y) < w() * 0.8 ? of(pack[find(p)].card) : null)),
        stage.show(
          stage.button({ text: 'Turn over two' }, () => go('two')),
          stage.button({ text: 'Turn over four' }, () => go('four')),
          stage.button({ text: 'Do some for me' }, () => go('dozen')),
          stage.button({ text: 'That’s ruined', main: true, off: moves < 3 }, () => go('done')),
        ),
      ];
      return () => off.forEach((f) => f());
    });
    if (did === 'done') break;
    if (did === 0) continue;
    if (did === 'two') await turn(2);
    else if (did === 'four') await turn(4);
    else if (did === 'dozen')
      for (let i = 0; i < 12; i++) {
        if (i % 2) await cutAt(1 + pickOne(9), 170);
        else await turn(Math.random() < 0.5 ? 2 : 4, 210);
      }
    else await cutAt(did);
    moves += did === 'dozen' ? 12 : 1;
    if (moves < 3)
      stage.say('Keep going. Cut them, turn them over, in any order.', 'Cut, turn, cut, turn. Whatever you like.');
    else
      stage.say(
        'Cut them and turn them over until there’s no sense left in it.',
        `${moves} moves so far. Stop when you’re satisfied.`,
      );
  }
  offMark();
  const ups = pack.filter((t) => t.up).length;
  stage.say(`${cap(count(ups))} up, ${count(10 - ups)} down, and no order to it at all.`);
  await pause(1700);

  // Into two piles, then one closed over the other.
  stage.say('Deal them into two piles.');
  const piles = twoPiles(pack);
  const gap = () => w() * 0.74;
  await table.arrange(
    () => [
      ...pack.map((t, i) => ({
        piece: of(t.card),
        pose: inPile(Math.floor(i / 2), 5, (i % 2 ? 1 : -1) * gap(), 0, w(), t.up, 20),
      })),
      ...away(spare),
    ],
    {
      ms: 340,
      lift: 0.7,
      delay: (_, i) => (i < 10 ? i * 190 : 0),
      land: (_, i) => {
        if (i < 10) sound.snap();
      },
    },
  );
  stage.say('Choose one pile and turn it over on top of the other, like closing a book.');
  const which = await table.until<number>((go) => {
    const sides = [-1, 1].map((s) => ({ s, label: s < 0 ? 'Turn over the left pile' : 'Turn over the right pile' }));
    const off = [
      stage.lay(
        () =>
          sides.map(({ s, label }) => ({ x: s * gap(), y: 0, w: w() + 10, h: w() * RATIO + 10, label, whole: true })),
        go,
      ),
      stage.show(
        stage.button({ text: 'The left one' }, () => go(0)),
        stage.button({ text: 'The right one' }, () => go(1)),
      ),
    ];
    return () => off.forEach((f) => f());
  });
  pack = which === 0 ? closeBook(piles.left, piles.right) : closeBook(piles.right, piles.left);
  const squared = (): Placed[] => [
    ...pack.map((t, i) => ({ piece: of(t.card), pose: inPile(9 - i, 10, 0, 0, w(), t.up, 20) })),
    ...away(spare),
  ];
  sound.slide(200);
  await table.arrange(squared, { ms: 620, lift: 1, arc: 30, ease: easeInOut });
  sound.snap();
  if (!pack.find(isFlush)!.up) {
    stage.say('And turn the whole packet over.');
    await stage.ask('Turn it over');
    pack = turnTop(pack, 10);
    await table.arrange(squared, { ms: 560, lift: 1, arc: 30, ease: easeInOut });
    sound.snap();
  }
  stage.say('Now spread them out.');
  await stage.ask('Spread them');
  sound.slide(300);
  await table.arrange(row, { ms: 620, stagger: 26, ease: easeInOut });
  await pause(400);
  stage.say('Five face down, five face up.');
  await pause(1700);

  const ranked = flush.map((c) => pack.find((t) => t.card.id === c.id)!);
  const dull = pack.filter((t) => !isFlush(t));
  let told = false;
  const shown = (): Placed[] => {
    const big = table.narrow ? Math.min(118, table.w * 0.3) : Math.min(196 * table.k, table.h * 0.5);
    const s = Math.min(big * 0.82, (table.w - big - 6) / 4);
    const small = big * 0.56;
    const y = -table.h / 2 + (big * RATIO) / 2 + (table.narrow ? 34 : 8);
    return [
      ...ranked.map((t, i) => ({
        piece: of(t.card),
        pose: { x: (i - 2) * s, y: y + (i - 2) ** 2 * 3, r: (i - 2) * 2.2, w: big, up: true, z: 40 + i },
      })),
      ...dull.map((t, i) => ({
        piece: of(t.card),
        pose: {
          x: (i - 2) * small * 0.82,
          y: y + (big * RATIO) / 2 + (small * RATIO) / 2 + 30,
          w: small,
          up: told,
          z: 10 + i,
        },
      })),
      ...away(spare),
    ];
  };
  await table.arrange(shown, { ms: 800, lift: 0.6, stagger: 70, ease: easeInOut });
  sound.chord();
  stage.say(`Ten, jack, queen, king, ace. All ${SUITS[royal]}.`, 'The five cards facing you are a royal flush.');
  await pause(1700);
  told = true;
  await table.arrange(shown, {
    ms: 420,
    lift: 0.5,
    stagger: 60,
    land: (_, i) => {
      if (i > 4 && i < 10) sound.snap(0.6);
    },
  });
  await stage.ask('Next trick');
}

/* ------------------------------------------------------------------------------------------------ four: torn cards */

async function chooseFour(): Promise<Card[]> {
  const chosen: Card[] = [];
  const lay = (): Placed[] =>
    NEW_DECK.map((c, i) => {
      const px = Math.min(table.w / 13, 92 * table.k);
      const w = px * (table.narrow ? 1.5 : 0.94);
      const h = w * RATIO;
      const py = Math.min(h * 1.08, (table.h - h - 24) / 3);
      const x = ((i % 13) - 6) * px * (table.narrow ? 0.955 : 1);
      return { piece: of(c), pose: { x, y: (Math.floor(i / 13) - 1.5) * py + 6, w, up: true, z: i } };
    });
  /** The topmost card under a point. */
  const find = (p: Point) => {
    const under = lay().filter(
      ({ pose }) => Math.abs(p.x - pose.x) <= pose.w / 2 && Math.abs(p.y - pose.y) <= (pose.w * RATIO) / 2,
    );
    return under.at(-1)?.piece ?? null;
  };
  stage.say('Choose any four cards.', 'I don’t mind which. It makes no difference to the trick.');
  await table.arrange(lay, { ms: 640, stagger: 9, ease: easeInOut });
  await table.until<void>((go) => {
    const ready = stage.button({ text: 'These four', main: true, off: true }, () => go());
    const toggle = (c: Card) => {
      const i = chosen.findIndex((k) => k.id === c.id);
      if (i >= 0) chosen.splice(i, 1);
      else {
        if (chosen.length === 4) chosen.shift();
        chosen.push(c);
      }
      for (const k of NEW_DECK) of(k).el.classList.toggle('picked', chosen.includes(k));
      sound.snap(0.6);
      ready.disabled = chosen.length < 4;
    };
    const off = [
      onTable((p) => {
        const hit = find(p)?.card;
        if (hit) toggle(NEW_DECK.find((c) => c.id === hit.id)!);
      }),
      hover(find),
      stage.show(
        ready,
        stage.button({ text: 'Choose for me' }, () => {
          for (const c of [...chosen]) toggle(c);
          while (chosen.length < 4) {
            const c = NEW_DECK[pickOne(52)];
            if (!chosen.includes(c)) toggle(c);
          }
        }),
      ),
    ];
    return () => {
      off.forEach((f) => f());
      for (const k of NEW_DECK) of(k).el.classList.remove('picked');
    };
  });
  return chosen;
}

const HALF = RATIO * 0.54;

async function torn() {
  const chosen = await chooseFour();
  const spare = others(chosen);
  const bigW = () => Math.min(table.narrow ? 170 : 220 * table.k, (table.h * 0.84) / RATIO);
  const fan = (i: number) => ({ x: (1.5 - i) * bigW() * 0.09, y: (1.5 - i) * 5 });
  stage.say('Hold them together and tear them in half.', 'Drag across the cards, or let the button do it.');
  await table.arrange(
    () => [
      ...chosen.map((c, i) => ({ piece: of(c), pose: { ...fan(i), w: bigW(), up: true, z: 100 - i } })),
      ...away(spare),
    ],
    { ms: 620, lift: 0.3, ease: easeInOut },
  );

  const halves = new Map<string, Piece>();
  const hp = (h: Half) => halves.get(`${h.card}-${h.half}`)!;
  chosen.forEach((c, i) => {
    const seed = pickOne(1e9);
    const fronts = tear(deck.face(c), seeded(seed));
    const backs = tear(deck.back, seeded(seed), true);
    for (const half of [0, 1] as const)
      halves.set(`${i}-${half}`, new Piece(`half-${i}-${half}`, HALF, () => fronts[half], null, backs[half], c));
  });
  const eight = tornStack();
  let open = 0;
  /** Each half swings about the far end of the tear as the crack runs across. */
  const tearing = (): Placed[] => [
    ...eight.map((h) => {
      const w = bigW();
      const f = fan(h.card);
      const s = h.half ? 1 : -1;
      const r = s * -open * 17;
      const a = (r * Math.PI) / 180;
      const dx = -w / 2;
      const dy = (s * (w * RATIO - w * HALF)) / 2;
      return {
        piece: hp(h),
        pose: {
          x: f.x + w / 2 + dx * Math.cos(a) - dy * Math.sin(a),
          y: f.y + dx * Math.sin(a) + dy * Math.cos(a),
          r,
          w,
          up: true,
          z: 100 - h.card * 2 + h.half,
        },
      };
    }),
    ...away(spare),
  ];

  try {
    // Swap each card for its two halves, lying exactly where it was.
    for (const { piece, pose } of tearing().slice(0, 8)) table.add(piece, pose);
    table.remove(chosen.map(of));
    table.keep(tearing);
    await table.until<void>((go) => {
      let from: number | null = null;
      let auto = false;
      let heard = 0;
      const set = (v: number) => {
        open = Math.max(open, Math.min(1, v));
        if (open > heard + 0.12) {
          heard = open;
          sound.rip(130);
        }
        table.settle();
        if (open >= 1) go();
      };
      const off = [
        onDrag(
          (e) => (from = e.clientX),
          (e) => {
            if (from !== null && !auto) set(Math.abs(e.clientX - from) / Math.min(260, table.w * 0.55));
          },
          () => {
            // Let go past half way and it finishes itself.
            if (from !== null && open > 0.45) auto = true;
            from = null;
          },
        ),
        table.onFrame((dt) => {
          if (auto) set(open + dt / 620);
        }),
        stage.show(stage.button({ text: 'Tear them', main: true }, () => (auto = true))),
      ];
      return () => off.forEach((f) => f());
    });

    const last = await wanderHalves(eight, hp, spare);

    // The two that are left, and then the two as one.
    let turned = false;
    let joined = false;
    const pair = (): Placed[] => {
      const big = Math.min(table.narrow ? 200 : 250 * table.k, (table.h * 0.92) / RATIO);
      return [
        ...[last.aside, last.left].map((h) => ({
          piece: hp(h),
          pose: {
            x: 0,
            y: (h.half ? 1 : -1) * ((big * RATIO - big * HALF) / 2 + (joined ? 0 : big * 0.12)),
            r: joined ? 0 : h.half ? 2.4 : -2.4,
            w: big,
            up: turned,
            z: 300 + h.half,
          },
        })),
        ...last.gone.map((h) => ({ piece: hp(h), pose: { x: -table.w, y: -table.h, w: 90, fade: 0 } })),
        ...away(spare),
      ];
    };
    stage.say('The one you put aside, and the one that’s left.');
    await table.arrange(pair, { ms: 900, lift: 0.4, ease: easeInOut });
    await stage.ask('Turn them over');
    turned = true;
    await table.arrange(pair, { ms: 560, lift: 0.7, ease: easeInOut });
    sound.snap();
    await pause(600);
    joined = true;
    await table.arrange(pair, { ms: 620, ease: easeInOut });
    sound.snap();
    sound.chord();
    stage.say(
      `The ${nameOf(chosen[last.left.card])}. Both halves of it.`,
      'There were 576 ways through that, not counting the word you typed, and you took one of them.',
    );
    await stage.ask('Open the envelope');
  } finally {
    table.remove(halves.values());
    for (const c of chosen) if (!table.pieces.has(of(c))) table.add(of(c), { x: 0, y: table.h, w: 130, z: 1 });
  }
}

/** Everything the visitor does to the eight halves, down to the last one. */
async function wanderHalves(
  eight: Half[],
  hp: (h: Half) => Piece,
  spare: Card[],
): Promise<{ aside: Half; left: Half; gone: Half[] }> {
  let pack = eight;
  let aside: Half | null = null;
  const gone: Half[] = [];
  /** Cards held above the row, and whether the row is spread to show its gaps. */
  let raised = 0;
  const w = () => (table.narrow ? Math.min(108, table.w * 0.28) : Math.min(158 * table.k, table.h * 0.48));
  /** The row drops to make room for whatever is held above it. */
  const y = () => (raised ? w() * HALF * 0.64 : table.narrow ? 12 : 16);
  const step = (n: number) => Math.min(w() * (raised ? 0.96 : 0.76), (table.w - w() - 16) / Math.max(1, n - 1));
  const underEnvelope = (): Pose => {
    const e = envelope.getBoundingClientRect();
    const p = table.local({ clientX: e.left + e.width / 2, clientY: e.top + e.height / 2 });
    // Beside the eye on a phone, where there is nothing to read; below the corner anywhere else.
    return table.narrow
      ? { x: p.x - 46, y: p.y - 5, r: -19, w: w() * 0.58, z: 5 }
      : { x: p.x - 92, y: p.y + 62, r: -14, w: w() * 0.86, z: 5 };
  };
  const row = (): Placed[] => {
    const below = pack.slice(raised);
    const n = below.length;
    return [
      ...pack.slice(0, raised).map((h, i) => ({
        piece: hp(h),
        pose: { x: ((raised - 1) / 2 - i) * w() * 0.34, y: y() - w() * HALF * 1.28, w: w(), z: 60 - i },
      })),
      ...below.map((h, i) => ({ piece: hp(h), pose: { ...rowPose(i, n, w(), step(n), false), y: y() } })),
      ...(aside ? [{ piece: hp(aside), pose: underEnvelope() }] : []),
      ...gone.map((h, i) => ({
        piece: hp(h),
        pose: { x: -table.w * 0.7 - i * 40, y: -table.h * 0.9, r: -420 + i * 90, w: w(), z: 200 + i, fade: 0 },
      })),
      ...away(spare),
    ];
  };
  stage.say('One set of halves goes on top of the other, face down.');
  await pause(350);
  let stacked = false;
  const stack = (): Placed[] => [
    ...eight.map((h, i) => ({
      piece: hp(h),
      pose: inPile(7 - i, 8, 0, stacked ? y() : (h.half ? 1 : -1) * w() * 0.5, w()),
    })),
    ...away(spare),
  ];
  await table.arrange(stack, { ms: 560, lift: 0.8, ease: easeInOut });
  sound.snap();
  await pause(250);
  stacked = true;
  await table.arrange(stack, { ms: 420, lift: 0.6, ease: easeInOut });
  sound.snap();
  sound.slide(260);
  await table.arrange(row, { ms: 560, stagger: 24, ease: easeInOut });

  const oneUnder = async (ms: number) => {
    pack = cut(pack, 1);
    sound.slide(70);
    const moved = hp(pack.at(-1)!);
    await table.arrange(row, { ms, ease: easeInOut, delay: (p) => (p === moved ? 0 : 30) });
    sound.snap(0.6);
  };

  eye.shut();
  stage.say(
    'Type your name, or any word. One card goes from the top to the bottom for each letter.',
    'The top is on the right. What you type stays on this page, and I’m not looking.',
  );
  await table.until<void>((go) => {
    const input = document.createElement('input');
    Object.assign(input, { type: 'text', maxLength: 24, placeholder: 'Any word', autocomplete: 'off' });
    input.setAttribute('aria-label', 'Any word');
    input.spellcheck = false;
    const done = stage.button({ text: 'Done', main: true, off: true }, () => go());
    let seen = 0;
    let owed = 0;
    let busy = false;
    const work = async () => {
      if (busy) return;
      busy = true;
      done.disabled = true;
      try {
        for (; owed > 0; owed--) await oneUnder(owed > 3 ? 120 : 210);
        done.disabled = false;
      } catch (e) {
        if (!(e instanceof Walkout)) throw e;
      } finally {
        busy = false;
      }
    };
    input.addEventListener('input', () => {
      const letters = (input.value.match(/\p{L}/gu) ?? []).length;
      if (letters <= seen) return;
      owed += letters - seen;
      seen = letters;
      void work();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !done.disabled) go();
    });
    const off = stage.show(input, done);
    if (!table.narrow) input.focus({ preventScroll: true });
    return off;
  });

  eye.wake();

  const buryTop = async (n: number) => {
    raised = n;
    sound.slide(160);
    await table.arrange(row, { ms: 420, ease: easeInOut });
    const left = pack.length - n;
    const where = await stage.pick(() =>
      Array.from({ length: left - 1 }, (_, i) => {
        const s = step(left);
        // The gap sits at the left edge of the card above it.
        return {
          x: ((left - 1) / 2 - i) * s - w() / 2,
          y: y(),
          w: Math.max(34, Math.min(s * 0.8, 70)),
          h: w() * HALF + 34,
          label: `Put them in under card ${i + 1}`,
        };
      }),
    );
    pack = bury(pack, n, where + 1);
    raised = 0;
    sound.slide(160);
    await table.arrange(row, { ms: 460, ease: easeInOut });
    sound.snap();
  };

  stage.say('Take the top three together and put them back in the middle.', 'Choose a gap. Any of them will do.');
  await buryTop(3);

  stage.say('Now take the top card. Don’t look at it. Put it under the envelope.');
  await stage.ask('Put it there');
  aside = pack[0];
  pack = pack.slice(1);
  sound.slide(260);
  await table.arrange(row, { ms: 760, ease: easeInOut });
  sound.snap(0.8);

  const some = () => stage.ask({ text: 'One' }, { text: 'Two' }, { text: 'Three' });
  stage.say('Bury some more off the top. One card, two or three?');
  const more = 1 + (await some());
  stage.say(more === 1 ? 'Put it back in the middle.' : 'Put them back in the middle.', 'Any gap.');
  await buryTop(more);

  const toss = async (n: number) => {
    gone.push(...pack.slice(0, n));
    pack = pack.slice(n);
    const flying = new Set(gone.map(hp));
    sound.slide(220);
    await table.arrange(row, { ms: 620, ease: easeInOut, delay: (p) => (flying.has(p) ? 0 : 160) });
  };
  stage.say('And throw some away for good. One, two or three?');
  await toss(1 + (await some()));

  stage.say(`That leaves ${count(pack.length)}. One goes to the bottom for each letter of a word.`);
  const spell = document.createElement('span');
  spell.className = 'spell';
  spell.append(...[...SPELL].map((l) => Object.assign(document.createElement('i'), { textContent: l })));
  const offSpell = stage.mark(spell, () => ({ x: 0, y: y() + (w() * HALF) / 2 + (table.narrow ? 24 : 34) }));
  await stage.ask('Spell it');
  for (const l of spell.children) {
    l.classList.add('said');
    await oneUnder(290);
  }
  await pause(450);

  stage.say('Now put one on the bottom and throw one away, until there’s only one left.');
  await stage.ask('One down, one away');
  const { last } = lastOneLeft(pack);
  while (pack.length > 1) {
    await oneUnder(330);
    await toss(1);
  }
  offSpell();
  return { aside, left: last, gone };
}

/* ------------------------------------------------------------------------------------------------- the envelope */

/** What the letter's margin says about each prediction that has been played. */
const VERDICTS = ['You did.', 'They did.', 'They did.', 'It did.'];

async function post(): Promise<void> {
  void table.arrange(() => away(NEW_DECK), { ms: 600, stagger: 4 });
  envelope.classList.add('mid');
  if (!played.size) {
    stage.say('It’s a bit early for that.', 'If you open it now you’ll know how every trick ends.');
    if ((await stage.ask('Back to the tricks', { text: 'Open it anyway' })) === 0) return go(0);
    stage.say('All right. Here’s how they end.');
  } else if (played.size === 4)
    stage.say('You cut them, shuffled them, ruined them and tore them up.', 'This was sealed before any of that.');
  else stage.say('This was sealed before you touched a card.');
  await pause(500);
  envelope.classList.add('turning');
  await pause(230);
  envelope.classList.add('over');
  envelope.classList.remove('turning');
  await table.until<void>((go) => {
    const hit = () => go();
    const off = stage.show(stage.button({ text: 'Break the seal', main: true }, hit));
    envelope.addEventListener('click', hit);
    return () => {
      off();
      envelope.removeEventListener('click', hit);
    };
  });
  sound.wax();
  envelope.classList.add('open');
  await pause(620);
  stage.hush();

  const written = $('.written');
  const salt = $('.salt');
  written.textContent = letter.written;
  salt.textContent = `Salt: ${letter.salt}`;
  $('.letter ol').replaceChildren(
    ...letter.lines.map((line, i) => {
      const li = document.createElement('li');
      const said = document.createElement('span');
      const em = document.createElement('em');
      said.textContent = line;
      em.textContent = played.has(i) ? VERDICTS[i] : 'Not played yet';
      if (!played.has(i)) em.className = 'not';
      li.append(said, ' ', em);
      return li;
    }),
  );
  const here = $('[data-here]');
  $('[data-there]').textContent = letter.hash;
  here.replaceChildren(...[...letter.hash].map(() => Object.assign(document.createElement('i'), { textContent: '·' })));
  $('.verdict').textContent = '';
  $('.letter').hidden = false;
  await pause(1500);

  // Work the fingerprint out again from the words on the page, not from memory.
  const lines = [...root.querySelectorAll('.letter li > span')].map((l, i) => `${i + 1}. ${l.textContent}`);
  const again = await fingerprint([written.textContent, ...lines, salt.textContent].join('\n'));
  const cells = [...here.children];
  let at = 0;
  await table.until<void>((go) =>
    table.onFrame((dt) => {
      at += dt / 26;
      cells.forEach((c, i) => {
        const settled = i < at;
        c.textContent = settled ? again[i] : '0123456789abcdef'[pickOne(16)];
        c.className = settled && again[i] === letter.hash[i] ? 'same' : '';
      });
      if (at >= 64) go();
    }),
  );
  if (again === letter.hash) {
    sound.chord();
    $('.verdict').textContent =
      'They’re the same, so not one character has changed since before you started. Copy the letter if you’d like to check that somewhere else.';
  } else $('.verdict').textContent = 'They’re different. Somebody has changed the letter, and it wasn’t me.';
  const copyLetter = stage.button({ text: 'Copy the letter' }, () => void copy(letter.text, copyLetter));
  await table.until<void>((go) =>
    stage.show(
      stage.button({ text: 'How it’s done', main: true }, showNotes),
      copyLetter,
      stage.button({ text: 'Seal a new one' }, () => go()),
    ),
  );
  story = (story + 1 + pickOne(PASSAGES.length - 1)) % PASSAGES.length;
  royal = ((royal + 1 + pickOne(3)) % 4) as Suit;
  played.clear();
  await sealLetter();
  return go(-1);
}

/* -------------------------------------------------------------------------------------------------- running order */

const ACTS = ['word', 'shuffle', 'mess', 'torn', 'post'];
const PLAY = [word, shuffle, mess, torn, post];
const programme = [...root.querySelectorAll<HTMLButtonElement>('[data-go]')];

function clearStage() {
  table.walkout();
  stage.act.replaceChildren();
  stage.hush();
  felt.replaceChildren();
  delete felt.dataset.hand;
  passageEl.hidden = true;
  dark.classList.remove('on');
  $('.letter').hidden = true;
  envelope.className = 'envelope';
  eye.watch(null);
  eye.wake();
  for (const p of table.pieces) {
    p.el.classList.remove('picked', 'near');
    p.el.style.willChange = '';
  }
}

let turn = 0;

async function go(n: number): Promise<void> {
  const mine = ++turn;
  clearStage();
  await ready;
  // Let the trick being left put its cards back before the next one looks for them.
  await new Promise((done) => setTimeout(done));
  if (mine !== turn) return;
  root.dataset.act = n < 0 ? 'bill' : ACTS[n];
  table.measure();
  programme.forEach((b, i) => {
    b.toggleAttribute('aria-current', i === n);
    b.classList.toggle('done', played.has(i));
  });
  try {
    await (n < 0 ? bill() : PLAY[n]());
  } catch (e) {
    if (e instanceof Walkout) return;
    throw e;
  }
  if (n < 0 || n > 3) return;
  played.add(n);
  return go(n + 1);
}

function showNotes() {
  openNotes($<HTMLDialogElement>('.notes'), { story, royal, shuffle: lastShuffle, done: played.size });
}

programme.forEach((b, i) => b.addEventListener('click', () => void go(i)));
$('[data-how]').addEventListener('click', showNotes);
const soundButton = $('[data-sound]');
soundButton.setAttribute('aria-pressed', String(sound.on));
soundButton.addEventListener('click', () => soundButton.setAttribute('aria-pressed', String(sound.toggle())));
const start = $<HTMLButtonElement>('[data-start]');
start.addEventListener('click', () => void go(0));

let before = performance.now();
const watch = (now: number) => {
  eye.step(Math.min(60, Math.max(0, now - before)));
  before = now;
  requestAnimationFrame(watch);
};
requestAnimationFrame(watch);

// No top-level await: one anywhere makes the bundler split other pages' scripts differently.
const ready = (async () => {
  const lettering = document.fonts.load(`40px ${font}`, 'AKQJ1234567890').catch(() => undefined);
  await Promise.race([lettering, new Promise((done) => setTimeout(done, 3000))]);
  await sealLetter();
  start.disabled = false;
})();
void go(-1);

if (new URLSearchParams(location.search).has('debug'))
  Object.assign(window, {
    sleeve: { table, stage, sound, eye, go, played, letter: () => letter, shuffle: () => lastShuffle },
  });
