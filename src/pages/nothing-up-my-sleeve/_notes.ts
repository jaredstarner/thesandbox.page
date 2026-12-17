// How it's done, for anybody who would rather know. Every figure is worked out when the notes open, by the same
// functions that ran the tricks.

import { INK, rankGlyph } from './_faces';
import { PASSAGES } from './_passages';
import { Riffle, type Side } from './_riffle';
import {
  card,
  closeBook,
  cut,
  dealOff,
  fairDrops,
  isRed,
  messPacket,
  playTorn,
  riffle,
  stackedDeck,
  tornRoutes,
  turnTop,
  twoPiles,
  walk,
  type Card,
  type Suit,
  type Turned,
} from './_tricks';

export interface Played {
  story: number;
  royal: Suit;
  shuffle: { left: number; right: number; drops: Side[]; pack: Card[] } | null;
  /** How many of the four have been played through. */
  done: number;
}

const NS = 'http://www.w3.org/2000/svg';
const PIP = ['♣', '♥', '♠', '♦'];

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text = '') {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text) el.textContent = text;
  return el;
}

const TEXT = `
<div class="cover">
  <p>You haven’t played all four yet. They only work on you once, and this page spoils every one of them.</p>
  <p class="row"><button type="button" class="main" data-shut>Play first</button><button type="button" data-reveal>Tell me anyway</button></p>
</div>
<div class="pages">
  <h2>How it’s done</h2>
  <p class="intro">None of these needs a quick hand, which is just as well. They all work with a real deck too, so you can do them to somebody else.</p>

  <section>
    <h3>Any word</h3>
    <p>If two people count through the same story from different words, sooner or later they land on the same word. After that they’re counting the same letters, so they stay together to the end. I only needed a story where all the yellow words had met in time.</p>
    <figure data-fig="arcs"></figure>
    <p>It’s called the Kruskal count. With a long enough page, almost any book will do it.</p>
  </section>

  <section>
    <h3>Shuffle it yourself</h3>
    <p>The deck started in a set order. The colours alternate, the suits go round in fours, and each card is three higher than the one before. Cutting only changes where the circle starts. Dealing some off turns that pile’s order around, so the bottom cards of the two piles are always different colours.</p>
    <p>Now let a card fall. The next one in its own pile is the other colour, and so is the one waiting in the pile opposite. Whichever side falls second, you get a pair. The same thing happens with the suits in fours and the values in thirteens.</p>
    <figure data-fig="riffle"></figure>
    <p>Norman Gilbreath published this in 1958. To try it, put a deck in the order below, let a friend cut it, have them deal off about half, and let them riffle the two halves together once. Only once.</p>
    <p class="stack" data-fig="stack"></p>
  </section>

  <section>
    <h3>Make a mess</h3>
    <p>The royal flush started in every other place. A cut moves all ten along together. Turning over two, or four, moves each of those cards from an odd place to an even one or back again, and flips it at the same time. So which way a card faces and where it sits are always tied together, however long you go on.</p>
    <figure data-fig="mess"></figure>
    <p>Dealing into two piles splits the odd places from the even ones. Turn one pile over and the five line up. The idea is Bob Hummer’s.</p>
  </section>

  <section>
    <h3>Four torn cards</h3>
    <p>The halves are stacked A B C D, A B C D. Moving cards from top to bottom one at a time never breaks that circle. Take three off the top and the next card is always the twin of the one on the bottom. Put the three in the middle and nothing you do there can reach either of them.</p>
    <p>Then it’s arithmetic. Throw away one, two or three, move seven, and “one down, one away” always finishes on the card that was at the bottom.</p>
    <figure data-fig="routes"></figure>
  </section>

  <section>
    <h3>The envelope</h3>
    <p>SHA-256 turns any text into 64 characters. Change the text at all and you get a completely different 64, and nobody knows a way to find two texts that share one. The salt is there so you couldn’t work out the letter early by trying every word in the story.</p>
  </section>
  <p class="row"><button type="button" class="main" data-shut>Close</button></p>
</div>`;

/** Every walk through the story as arcs over its words, red from where they have all met. */
function arcs(story: number): Node[] {
  const p = PASSAGES[story];
  const first = p.opening.split(' ');
  const words = [...first, ...p.rest.split(' ')];
  const paths = first.map((_, i) => walk(words, i));
  const met = paths[0].find((w) => paths.every((q) => q.includes(w)))!;
  const step = 15;
  const base = 66;
  const s = svg('svg', { viewBox: `-8 0 ${words.length * step + 8} 148`, role: 'img' });
  s.append(svg('title', {}, `Ten or so walks through the story, all together from the word ${words[met]} on.`));
  const seen = new Set<string>();
  for (const path of paths)
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      if (seen.has(`${a} ${b}`)) continue;
      seen.add(`${a} ${b}`);
      const r = ((b - a) * step) / 2;
      s.append(
        svg('path', {
          d: `M${a * step} ${base} A${r} ${Math.min(r, 70)} 0 0 1 ${b * step} ${base}`,
          class: a >= met ? 'arc met' : 'arc',
        }),
      );
    }
  const last = paths[0].at(-1)!;
  words.forEach((w, i) => {
    const hit = paths.some((q) => q.includes(i));
    const kind = i === last ? 'w last' : i < first.length ? 'w first' : hit ? 'w hit' : 'w';
    s.append(
      svg(
        'text',
        { class: kind, transform: `translate(${i * step + 3.6} ${base + 9}) rotate(90)` },
        w.replace(/[.,]/g, ''),
      ),
    );
  });
  const cap = document.createElement('figcaption');
  cap.textContent = `Every start at once. They have all met by “${words[met].replace(/\W/g, '')}”.`;
  return [s, cap];
}

/** The visitor's own riffle again, this time with the colours showing. */
function riffled(p: Played): Node[] {
  let shuffle = p.shuffle;
  const own = !!shuffle;
  if (!shuffle) {
    const { dealt, rest } = dealOff(stackedDeck(), 25);
    const drops = fairDrops(rest.length, dealt.length, Math.random);
    shuffle = { left: rest.length, right: dealt.length, drops, pack: riffle(rest, dealt, drops) };
  }
  const { left, right, drops, pack } = shuffle;
  const r = new Riffle(left, right);
  r.resize(430, 330);
  r.tint = (i) => (isRed(pack[51 - i]) ? INK.red : INK.black);
  for (const side of drops) r.drop(side);
  r.resize(430, 330);
  const cap = document.createElement('figcaption');
  cap.textContent = own
    ? 'Your last shuffle, with the colours showing.'
    : 'A shuffle from the side, with the colours showing.';
  return [r.el, cap];
}

/** Ten cards before the mess, after it, and after the two piles. */
function tens(royal: Suit): Node[] {
  const junk = [2, 5, 6, 8, 9].map((rank) => card(rank, ((royal + 2) % 4) as Suit));
  const royals = (t: Turned) => t.card.suit === royal;
  const start = messPacket(royal, junk, [0, 1, 2, 3, 4]);
  let mess = start;
  for (let i = 0; i < 16; i++)
    mess = i % 2 ? cut(mess, 1 + Math.floor(Math.random() * 9)) : turnTop(mess, Math.random() < 0.6 ? 2 : 4);
  const piles = twoPiles(mess);
  let end = closeBook(piles.left, piles.right);
  if (!end.find(royals)!.up) end = turnTop(end, 10);
  const s = svg('svg', { viewBox: '0 0 470 206', role: 'img' });
  s.append(
    svg('title', {}, 'Ten cards in three rows: the start, the mess, and the end, with the flush all facing up.'),
  );
  [
    ['At the start', start],
    ['After a mess', mess],
    ['After the piles', end],
  ].forEach(([label, row], j) => {
    const y = j * 70 + 8;
    s.append(svg('text', { x: 0, y: y + 31, class: 'label' }, label as string));
    (row as Turned[]).forEach((t, i) => {
      const x = 108 + i * 36;
      s.append(svg('rect', { x, y, width: 32, height: 45, rx: 4, class: t.up ? 'up' : 'down' }));
      if (royals(t))
        s.append(
          svg('text', { x: x + 16, y: y + 31, class: `pip ${royal % 2 ? 'r' : 'b'} ${t.up ? '' : 'on'}` }, PIP[royal]),
        );
    });
  });
  const cap = document.createElement('figcaption');
  cap.textContent = 'Red is face down, white is face up, and the marked cards are the flush.';
  return [s, cap];
}

/** Play all 576 routes and colour each by the card it ended on. */
function routes(): { nodes: Node[]; run: () => void } {
  const all = tornRoutes();
  const c = document.createElement('canvas');
  const cols = 48;
  const rows = all.length / cols;
  const cell = 14;
  c.width = cols * cell;
  c.height = rows * cell;
  const g = c.getContext('2d')!;
  const cap = document.createElement('figcaption');
  const ink = [INK.yellow, INK.stock, INK.red, INK.pink];
  let at = 0;
  let wrong = 0;
  const step = () => {
    for (let k = 0; k < 9 && at < all.length; k++, at++) {
      const { aside, last } = playTorn(all[at]);
      const ok = aside.card === last.card && aside.half !== last.half;
      if (!ok) wrong++;
      g.fillStyle = ok ? ink[last.card] : '#000';
      g.beginPath();
      g.roundRect((at % cols) * cell + 1.5, Math.floor(at / cols) * cell + 1.5, cell - 3, cell - 3, 2);
      g.fill();
    }
    cap.textContent =
      at < all.length
        ? `Playing every route: ${at} of ${all.length}.`
        : `All ${all.length} routes, played just now and coloured by which of the four cards they ended on. ${wrong ? wrong : 'None'} went wrong.`;
    if (at < all.length && c.isConnected) requestAnimationFrame(step);
  };
  return { nodes: [c, cap], run: () => requestAnimationFrame(step) };
}

export function openNotes(dialog: HTMLDialogElement, p: Played) {
  dialog.innerHTML = TEXT;
  const fig = (name: string) => dialog.querySelector<HTMLElement>(`[data-fig="${name}"]`)!;
  const cover = dialog.querySelector<HTMLElement>('.cover')!;
  const pages = dialog.querySelector<HTMLElement>('.pages')!;
  const reveal = () => {
    cover.hidden = true;
    pages.hidden = false;
    dialog.classList.add('full');
    fig('arcs').replaceChildren(...arcs(p.story));
    fig('riffle').replaceChildren(...riffled(p));
    fig('stack').replaceChildren(
      ...stackedDeck().flatMap((c) => {
        const b = document.createElement('b');
        b.textContent = `${rankGlyph(c.rank)}${PIP[c.suit]}`;
        if (isRed(c)) b.className = 'r';
        return [b, ' '];
      }),
    );
    fig('mess').replaceChildren(...tens(p.royal));
    const all = routes();
    fig('routes').replaceChildren(...all.nodes);
    new IntersectionObserver((seen, watch) => {
      if (!seen.some((e) => e.isIntersecting)) return;
      watch.disconnect();
      all.run();
    }).observe(fig('routes'));
    dialog.scrollTop = 0;
  };
  dialog.classList.remove('full');
  dialog.onclick = (e) => {
    const at = e.target as Element;
    if (at === dialog || at.closest('[data-shut]')) dialog.close();
    else if (at.closest('[data-reveal]')) reveal();
  };
  pages.hidden = true;
  dialog.showModal();
  if (p.done >= 4) reveal();
}
