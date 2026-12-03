import { BOARD_H, BOARD_W, MARGIN, THICK, fit, type Layout } from './_layout';
import { outline, paintBoard, pieceFace, wallTexture } from './_paint';
import { Dice } from './_dice';
import { Sound } from './_sound';
import {
  HOME,
  PIECES,
  apply,
  borneOff,
  choose,
  initial,
  legalMoves,
  other,
  pass,
  throwDice,
  winner,
  type Move,
  type Side,
  type State,
} from './_game';

const q = <T extends Element>(root: Element, sel: string) => root.querySelector<T>(sel)!;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const PIECE = 0.72;
const PIECE_THICK = 0.1;

/** The square a piece of `side` stands on at course position p, as [row, col]. */
function square(side: Side, p: number): [number, number] | null {
  const own = side === 0 ? 2 : 0;
  if (p >= 1 && p <= 4) return [own, 4 - p];
  if (p >= 5 && p <= 12) return [1, p - 5];
  if (p === 13) return [own, 7];
  if (p === 14) return [own, 6];
  return null;
}

/** Where a side's waiting and finished stacks stand, beside the bridge, in squares. */
function stackSpot(side: Side, home: boolean) {
  const M = MARGIN;
  const x = home ? 6 - 0.43 : 4 + 2 * M + 0.43;
  const y = side === 0 ? 2 + 2 * M + 0.5 : 0.5;
  return { x, y };
}

interface PieceView {
  el: HTMLButtonElement;
  puck: HTMLElement;
  cap: HTMLElement;
  shade: HTMLElement;
  side: Side;
  i: number;
}

class Game {
  root: HTMLElement;
  layout!: Layout;
  state: State = initial(0);
  pieces: PieceView[][] = [[], []];
  cells = new Map<string, HTMLElement>();
  /** Stacking order of waiting and finished pieces, bottom first. */
  waiting: number[][] = [[], []];
  home: number[][] = [[], []];
  dice: Dice;
  sound = new Sound();
  status: HTMLElement;
  result: HTMLElement;
  throwButton: HTMLButtonElement;
  rosettes = 0;
  starter: Side = 0;
  busy = false;
  pick: ((m: Move) => void) | null = null;
  offered: Move[] = [];
  selected: Move | null = null;
  throwWanted: (() => void) | null = null;
  reduced = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(root: HTMLElement) {
    this.root = root;
    this.status = q(root, '[data-status]');
    this.result = q(root, '[data-result]');
    this.throwButton = q(root, '[data-throw]');
    this.dice = new Dice(q(root, '[data-dice]'), (s) => this.sound.dieHit(s));
    this.buildCells();
    this.buildPieces();
    this.bind();
  }

  // ---------- Board furniture ----------

  buildCells() {
    const layer = q<HTMLElement>(this.root, '[data-cells]');
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 8; c++) {
        if (r !== 1 && (c === 4 || c === 5)) continue;
        const cell = document.createElement('div');
        cell.className = 'cell';
        cell.dataset.cell = `${r}-${c}`;
        layer.append(cell);
        this.cells.set(`${r}-${c}`, cell);
      }
    }
    for (const side of [0, 1] as Side[]) {
      const cell = document.createElement('div');
      cell.className = 'cell home-cell';
      cell.dataset.cell = `home-${side}`;
      layer.append(cell);
      this.cells.set(`home-${side}`, cell);
    }
    layer.addEventListener('click', (e) => {
      const cell = (e.target as HTMLElement).closest<HTMLElement>('.cell');
      if (!cell || !this.pick) return;
      const m = this.offered.find((o) => this.cellKey(0, o.to) === cell.dataset.cell);
      if (m) this.choose(m);
    });
  }

  buildPieces() {
    const layer = q<HTMLElement>(this.root, '[data-pieces]');
    for (const side of [0, 1] as Side[]) {
      for (let i = 0; i < PIECES; i++) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `piece ${side === 0 ? 'white' : 'black'}`;
        el.dataset.side = String(side);
        el.dataset.i = String(i);
        el.tabIndex = -1;
        if (side === 1) el.setAttribute('aria-hidden', 'true');
        const shade = document.createElement('span');
        shade.className = 'shade';
        const puck = document.createElement('span');
        puck.className = 'puck';
        for (let k = 0; k < 3; k++) {
          const rim = document.createElement('i');
          rim.className = 'rim';
          rim.style.setProperty('--k', String(k));
          puck.append(rim);
        }
        const cap = document.createElement('i');
        cap.className = 'cap';
        puck.append(cap);
        el.append(shade, puck);
        layer.append(el);
        this.pieces[side].push({ el, puck, cap, shade, side, i });
      }
    }
    layer.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLButtonElement>('.piece');
      if (!el || !this.pick || el.dataset.side !== '0') return;
      const m = this.moveFor(Number(el.dataset.i));
      if (!m) return;
      const touch = (e as PointerEvent).pointerType === 'touch';
      if (touch && this.selected !== m) {
        this.preview(m);
        this.status.textContent = 'Tap it again, or the lit square, to move';
        return;
      }
      this.choose(m);
    });
    layer.addEventListener('pointerover', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLButtonElement>('.piece');
      if (!el || !this.pick || el.dataset.side !== '0' || (e as PointerEvent).pointerType === 'touch') return;
      const m = this.moveFor(Number(el.dataset.i));
      if (m) this.preview(m);
    });
    layer.addEventListener('pointerout', (e) => {
      if ((e as PointerEvent).pointerType === 'touch') return;
      const to = (e as PointerEvent).relatedTarget as HTMLElement | null;
      if (to?.closest('.piece.can')) return;
      if (this.pick) this.preview(null);
    });
    layer.addEventListener('focusin', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLButtonElement>('.piece');
      if (!el || !this.pick) return;
      const m = this.moveFor(Number(el.dataset.i));
      if (m) this.preview(m);
    });
  }

  /** The offered move for one of the visitor's pieces, if it has one. */
  moveFor(i: number): Move | undefined {
    const p = this.state.pos[0][i];
    if (p === 0) {
      // Any waiting piece stands for the top of the stack.
      const top = this.waiting[0][this.waiting[0].length - 1];
      if (top !== i) return undefined;
      return this.offered.find((m) => m.from === 0);
    }
    return this.offered.find((m) => m.piece === i);
  }

  cellKey(side: Side, p: number) {
    if (p === HOME) return `home-${side}`;
    const sq = square(side, p);
    return sq ? `${sq[0]}-${sq[1]}` : '';
  }

  // ---------- Layout ----------

  /** Sizes and tilts the table alone, cheaply, so its projection can be measured. */
  frameTable(l: Layout): DOMRect {
    const room = q<HTMLElement>(this.root, '[data-room]');
    const table = q<HTMLElement>(this.root, '[data-table]');
    room.style.perspectiveOrigin = `50% ${(l.originY * 100).toFixed(2)}%`;
    Object.assign(table.style, {
      width: `${l.table.w}px`,
      height: `${l.table.h}px`,
      left: `${l.table.x}px`,
      top: `${l.table.y}px`,
      transform: `rotateX(${l.tilt}deg)`,
    });
    return table.getBoundingClientRect();
  }

  place(l: Layout) {
    this.layout = l;
    const root = this.root;
    const room = q<HTMLElement>(root, '[data-room]');
    const table = q<HTMLElement>(root, '[data-table]');
    const frame = q<HTMLElement>(root, '[data-frame]');
    const top = q<HTMLCanvasElement>(root, '[data-top]');
    const u = l.u;
    root.style.setProperty('--u', `${u}px`);
    root.style.setProperty('--thick', `${THICK * u}px`);
    root.style.setProperty('--piece', `${PIECE * u}px`);
    root.style.setProperty('--piece-thick', `${PIECE_THICK * u}px`);
    root.style.setProperty('--lx', String(l.light.x));
    root.style.setProperty('--ly', String(l.light.y));
    room.style.perspectiveOrigin = `50% ${(l.originY * 100).toFixed(2)}%`;
    Object.assign(table.style, {
      width: `${l.table.w}px`,
      height: `${l.table.h}px`,
      left: `${l.table.x}px`,
      top: `${l.table.y}px`,
      transform: `rotateX(${l.tilt}deg)`,
    });
    const fw = BOARD_W * u;
    const fh = BOARD_H * u;
    Object.assign(frame.style, {
      width: `${fw}px`,
      height: `${fh}px`,
      left: `${l.frame.cx - fw / 2}px`,
      top: `${l.frame.cy - fh / 2}px`,
      transform: `rotate(${l.frame.turn}deg)`,
    });
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    top.width = Math.round(fw * dpr);
    top.height = Math.round(fh * dpr);
    top.style.width = `${fw}px`;
    top.style.height = `${fh}px`;
    paintBoard(top, l.light);
    this.buildWalls(l, dpr);
    this.buildShadow(l);
    for (const [key, cell] of this.cells) {
      let x: number;
      let y: number;
      let z = THICK * u + 0.6;
      if (key.startsWith('home')) {
        const s = stackSpot(Number(key.slice(5)) as Side, true);
        x = s.x * u;
        y = s.y * u;
        z = 0.6;
      } else {
        const [r, c] = key.split('-').map(Number);
        x = (MARGIN + c + 0.5) * u;
        y = (MARGIN + r + 0.5) * u;
      }
      cell.style.transform = `translate3d(${x}px, ${y}px, ${z}px) translate(-50%, -50%)`;
    }
    const facePx = Math.round(PIECE * u * dpr);
    const faces = [
      pieceFace(facePx, 0, l.light, 1),
      pieceFace(facePx, 0, l.light, 2),
      pieceFace(facePx, 1, l.light, 3),
    ];
    const backs = [pieceFace(facePx, 0, l.light, 4, false), pieceFace(facePx, 1, l.light, 5, false)];
    for (const side of [0, 1] as Side[]) {
      for (const pv of this.pieces[side]) {
        pv.cap.style.backgroundImage = `url(${side === 0 ? faces[pv.i % 2] : faces[2]})`;
        const under = pv.puck.querySelector<HTMLElement>('.rim');
        if (under) {
          under.style.backgroundImage = `url(${backs[side]})`;
          under.style.backgroundSize = 'cover';
        }
      }
    }
    this.dice.setLayout(l);
    this.render();
  }

  buildWalls(l: Layout, dpr: number) {
    const walls = q<HTMLElement>(this.root, '[data-walls]');
    walls.replaceChildren();
    const u = l.u;
    const tex = wallTexture(u * dpr, THICK);
    const pts = outline();
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx - ax, by - ay);
      const ux = (bx - ax) / len;
      const uy = (by - ay) / len;
      const ox = uy;
      const oy = -ux;
      const facing = Math.max(0, -(ox * l.light.x + oy * l.light.y));
      const dark = 0.62 - facing * 0.42;
      const wall = document.createElement('div');
      wall.className = 'wall';
      Object.assign(wall.style, {
        width: `${len * u}px`,
        height: `${THICK * u}px`,
        backgroundImage: `linear-gradient(rgba(8, 5, 3, ${dark}), rgba(4, 2, 1, ${Math.min(0.92, dark + 0.25)})), url(${tex})`,
        backgroundSize: `auto, ${u}px ${THICK * u}px`,
        transform: `matrix3d(${-ux}, ${-uy}, 0, 0, 0, 0, -1, 0, ${ox}, ${oy}, 0, 0, ${bx * u}, ${by * u}, ${THICK * u}, 1)`,
      });
      walls.append(wall);
    }
  }

  buildShadow(l: Layout) {
    const shadow = q<HTMLElement>(this.root, '.board-shadow');
    shadow.replaceChildren();
    const M = MARGIN;
    const rects = [
      [0, 0, 4 + 2 * M, 3 + 2 * M],
      [4 + 2 * M, 1, 6, 2 + 2 * M],
      [6, 0, 8 + 2 * M, 3 + 2 * M],
    ];
    const off = 0.16 * l.u;
    for (const [x0, y0, x1, y1] of rects) {
      const s = document.createElement('i');
      Object.assign(s.style, {
        left: `${x0 * l.u}px`,
        top: `${y0 * l.u}px`,
        width: `${(x1 - x0) * l.u}px`,
        height: `${(y1 - y0) * l.u}px`,
        transform: `translate(${l.light.x * off}px, ${l.light.y * off}px)`,
      });
      shadow.append(s);
    }
  }

  /** Board-space position of a piece, from its course place and stack slot. */
  spot(side: Side, i: number, p = this.state.pos[side][i]) {
    const u = this.layout.u;
    if (p === 0 || p === HOME) {
      const list = p === 0 ? this.waiting[side] : this.home[side];
      const slot = Math.max(0, list.indexOf(i));
      const s = stackSpot(side, p === HOME);
      return { x: s.x * u, y: s.y * u, z: slot * PIECE_THICK * u * 1.02 };
    }
    const [r, c] = square(side, p)!;
    return { x: (MARGIN + c + 0.5) * u, y: (MARGIN + r + 0.5) * u, z: THICK * u };
  }

  /** Puts every piece where the state says, without animation. */
  render() {
    for (const side of [0, 1] as Side[]) {
      for (const pv of this.pieces[side]) {
        pv.el.getAnimations({ subtree: true }).forEach((a) => a.cancel());
        const s = this.spot(side, pv.i);
        pv.el.style.transform = this.pieceTransform(s);
        pv.puck.style.transform = '';
        pv.shade.style.transform = '';
        pv.shade.style.opacity = '';
      }
    }
    this.label();
    this.score();
  }

  pieceTransform(s: { x: number; y: number; z: number }) {
    const d = PIECE * this.layout.u;
    return `translate3d(${s.x - d / 2}px, ${s.y - d / 2}px, ${s.z}px)`;
  }

  label() {
    for (const pv of this.pieces[0]) {
      const p = this.state.pos[0][pv.i];
      const where =
        p === 0
          ? 'waiting to enter'
          : p === HOME
            ? 'borne off'
            : `on square ${p} of 14${p >= 5 && p <= 12 ? ', middle row' : ''}`;
      const m = this.pick ? this.moveFor(pv.i) : undefined;
      let can = '';
      if (m) {
        can =
          m.to === HOME
            ? ', can bear off'
            : `, can move to square ${m.to}${m.capture >= 0 ? ', taking a black piece' : ''}${m.rosette ? ', a rosette' : ''}`;
      }
      pv.el.setAttribute('aria-label', `White piece ${where}${can}`);
    }
  }

  score() {
    for (const side of [0, 1] as Side[]) {
      q<HTMLElement>(this.root, `[data-off="${side}"]`).textContent = String(borneOff(this.state, side));
    }
  }

  // ---------- Motion ----------

  /** Moves a piece square by square along its course, with a hop for each. */
  async travel(side: Side, i: number, from: number, to: number) {
    const pv = this.pieces[side][i];
    const u = this.layout.u;
    const stops: { x: number; y: number; z: number }[] = [];
    stops.push(this.spot(side, i, from));
    // Leaving a stack: reserve the destination slot first so the spot is right.
    for (let p = from + 1; p <= to; p++) {
      if (p === HOME) {
        this.home[side].push(i);
        stops.push(this.spot(side, i, HOME));
      } else {
        stops.push(this.spot(side, i, p));
      }
    }
    if (from === 0) this.waiting[side] = this.waiting[side].filter((k) => k !== i);
    const quick = this.reduced.matches;
    const per = quick ? 60 : 165;
    const hopH = u * 0.34;
    const frames: Keyframe[] = [];
    const lift: Keyframe[] = [];
    const shade: Keyframe[] = [];
    const n = stops.length - 1;
    stops.forEach((s, k) => {
      const offset = n === 0 ? 1 : k / n;
      frames.push({ transform: this.pieceTransform(s), offset });
      lift.push({ transform: 'translateZ(0px)', offset, easing: 'cubic-bezier(.3,.7,.5,1)' });
      shade.push({ transform: 'scale(1)', opacity: 1, offset });
      if (k < n) {
        const mid = (k + 0.5) / n;
        const top = Math.max(s.z, stops[k + 1].z) - stops[k + 1].z;
        lift.push({ transform: `translateZ(${hopH + top * 0.5}px)`, offset: mid, easing: 'cubic-bezier(.5,0,.7,.4)' });
        shade.push({ transform: 'scale(1.25)', opacity: 0.45, offset: mid });
      }
    });
    // Height changes between stack and board ride on the outer transform; the hop rides on the puck.
    const duration = Math.max(per, per * n);
    const opts: KeyframeAnimationOptions = { duration, easing: 'linear' };
    const a1 = pv.el.animate(frames, opts);
    pv.puck.animate(lift, opts);
    pv.shade.animate(shade, opts);
    pv.el.style.transform = this.pieceTransform(stops[n]);
    pv.el.classList.add('moving');
    // A light tick at each square passed, a firmer one on landing.
    for (let k = 1; k < n; k++) setTimeout(() => this.sound.tick(), per * k);
    await a1.finished.catch(() => undefined);
    pv.el.classList.remove('moving');
  }

  /** Sends a captured piece back to its stack in one long arc. */
  async knockHome(side: Side, i: number, from: number) {
    const pv = this.pieces[side][i];
    const start = this.spot(side, i, from);
    this.waiting[side].push(i);
    const end = this.spot(side, i, 0);
    const u = this.layout.u;
    const duration = this.reduced.matches ? 200 : 620;
    const a = pv.el.animate([{ transform: this.pieceTransform(start) }, { transform: this.pieceTransform(end) }], {
      duration,
      easing: 'cubic-bezier(.35,.1,.3,1)',
    });
    pv.puck.animate(
      [
        { transform: 'translateZ(0px) rotateX(0deg)' },
        { transform: `translateZ(${u * 1.3}px) rotateX(200deg)`, offset: 0.5 },
        { transform: 'translateZ(0px) rotateX(360deg)' },
      ],
      { duration, easing: 'ease-in-out' },
    );
    pv.shade.animate(
      [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0.2, transform: 'scale(1.8)', offset: 0.5 },
        { opacity: 1, transform: 'scale(1)' },
      ],
      { duration },
    );
    pv.el.style.transform = this.pieceTransform(end);
    await a.finished.catch(() => undefined);
    this.sound.place(false);
  }

  // ---------- Turn flow ----------

  say(text: string, result = '') {
    this.status.textContent = text;
    this.result.textContent = result;
  }

  showThrow(side: Side, dice: boolean[]) {
    const n = dice.filter(Boolean).length;
    this.result.replaceChildren();
    const tips = document.createElement('span');
    tips.className = 'tips';
    for (const d of dice) {
      const t = document.createElement('i');
      t.className = d ? 'tip up' : 'tip';
      tips.append(t);
    }
    const words = document.createElement('span');
    words.textContent = `${side === 0 ? 'You throw' : 'Black throws'} ${['nothing', 'one', 'two', 'three', 'four'][n]}`;
    this.result.append(tips, words);
    this.result.setAttribute('aria-hidden', 'false');
  }

  waitForThrow(): Promise<void> {
    this.throwButton.disabled = false;
    this.root.dataset.phase = 'throw';
    return new Promise((resolve) => {
      this.throwWanted = () => {
        this.throwWanted = null;
        this.throwButton.disabled = true;
        resolve();
      };
    });
  }

  waitForPick(moves: Move[]): Promise<Move> {
    this.offered = moves;
    this.root.dataset.phase = 'move';
    for (const pv of this.pieces[0]) {
      const m = this.moveFor(pv.i);
      pv.el.classList.toggle('can', !!m);
      pv.el.tabIndex = m ? 0 : -1;
    }
    this.label();
    return new Promise((resolve) => {
      this.pick = resolve;
      this.label();
    });
  }

  choose(m: Move) {
    const resolve = this.pick;
    if (!resolve) return;
    this.pick = null;
    this.offered = [];
    this.preview(null);
    for (const pv of this.pieces[0]) {
      pv.el.classList.remove('can');
      pv.el.tabIndex = -1;
    }
    resolve(m);
  }

  preview(m: Move | null) {
    this.selected = m;
    for (const cell of this.cells.values()) cell.classList.remove('target', 'take');
    for (const pv of this.pieces[0]) pv.el.classList.remove('chosen');
    for (const pv of this.pieces[1]) pv.el.classList.remove('doomed');
    if (!m) return;
    const cell = this.cells.get(this.cellKey(0, m.to));
    cell?.classList.add('target');
    if (m.capture >= 0) {
      cell?.classList.add('take');
      this.pieces[1][m.capture].el.classList.add('doomed');
    }
    const i = m.from === 0 ? this.waiting[0][this.waiting[0].length - 1] : m.piece;
    this.pieces[0][i]?.el.classList.add('chosen');
  }

  async play(m: Move, side: Side) {
    // A move out of a stack takes the top piece.
    const piece = m.from === 0 ? this.waiting[side][this.waiting[side].length - 1] : m.piece;
    const move = { ...m, piece };
    const victim = move.capture >= 0 ? move.capture : -1;
    await this.travel(side, piece, move.from, move.to);
    const next = apply(this.state, move, side);
    if (victim >= 0) {
      this.sound.strike();
      this.state = next;
      await this.knockHome(other(side), victim, move.to);
    } else {
      this.sound.place(false);
      this.state = next;
    }
    this.score();
    this.label();
    if (move.rosette) {
      this.rosettes++;
      this.sound.rosette(this.rosettes);
      const cell = this.cells.get(this.cellKey(side, move.to));
      cell?.classList.add('flare');
      setTimeout(() => cell?.classList.remove('flare'), 900);
    }
    return move;
  }

  async run() {
    for (;;) {
      this.reset();
      const won = await this.game();
      await this.end(won);
    }
  }

  reset() {
    this.state = initial(this.starter);
    this.waiting = [[...Array(PIECES).keys()], [...Array(PIECES).keys()]];
    this.home = [[], []];
    this.rosettes = 0;
    this.render();
  }

  async game(): Promise<Side> {
    for (;;) {
      const w = winner(this.state);
      if (w !== null) return w;
      const side = this.state.turn;
      if (side === 0) {
        this.say('Your throw');
        await this.waitForThrow();
      } else {
        this.root.dataset.phase = 'black';
        this.say('Black throws');
        await wait(this.reduced.matches ? 150 : 520);
      }
      const dice = throwDice();
      const n = dice.filter(Boolean).length;
      this.dice.show(false);
      this.result.textContent = '';
      await this.dice.throw(dice, side);
      this.dice.show(true);
      this.showThrow(side, dice);
      const moves = legalMoves(this.state, side, n);
      if (moves.length === 0) {
        this.say(
          n === 0
            ? `${side === 0 ? 'Nothing up' : 'Black throws nothing'}: the dice pass ${side === 0 ? 'to Black' : 'to you'}`
            : `${side === 0 ? 'No move' : 'Black has no move'}: the dice pass ${side === 0 ? 'to Black' : 'to you'}`,
          this.result.textContent ?? '',
        );
        this.showThrow(side, dice);
        await wait(this.reduced.matches ? 500 : 1300);
        this.state = pass(this.state);
        continue;
      }
      let m: Move;
      if (side === 0) {
        const verb = matchMedia('(hover: none)').matches ? 'tap' : 'click';
        this.status.textContent = moves.length === 1 ? `One move: ${verb} the lit piece` : 'Move one of the lit pieces';
        m = await this.waitForPick(moves);
      } else {
        this.status.textContent = 'Black is moving';
        const choice = choose(this.state, 1, n)!;
        await wait(this.reduced.matches ? 150 : 380 + Math.random() * 380);
        m = choice;
      }
      this.root.dataset.phase = 'moving';
      const done = await this.play(m, side);
      if (winner(this.state) !== null) continue;
      if (done.capture >= 0) {
        this.say(side === 0 ? 'You send a black piece back to the start' : 'Black sends your piece back to the start');
        await wait(this.reduced.matches ? 300 : 700);
      }
      if (done.rosette) {
        this.say(side === 0 ? 'A rosette: throw again' : 'Black lands on a rosette and throws again');
        await wait(this.reduced.matches ? 300 : 800);
      }
    }
  }

  async end(won: Side) {
    this.root.dataset.phase = 'over';
    this.dice.show(false);
    await wait(500);
    if (won === 0) this.sound.won();
    else this.sound.lost();
    const tally = this.tally(won);
    const mine = borneOff(this.state, 0);
    const theirs = borneOff(this.state, 1);
    const end = q<HTMLElement>(this.root, '[data-end]');
    q(this.root, '[data-end-kicker]').textContent = won === 0 ? 'All seven home' : 'Black brings all seven home';
    q(this.root, '[data-end-title]').textContent = won === 0 ? 'You win' : 'Black wins';
    q(this.root, '[data-end-line]').textContent =
      won === 0 ? `Seven pieces off to Black's ${theirs}.` : `Seven pieces off to your ${mine}.`;
    q(this.root, '[data-end-tally]').textContent = tally;
    end.hidden = false;
    this.say(won === 0 ? 'You win' : 'Black wins');
    const again = q<HTMLButtonElement>(this.root, '[data-again]');
    again.focus({ preventScroll: true });
    await new Promise<void>((resolve) => again.addEventListener('click', () => resolve(), { once: true }));
    end.hidden = true;
    this.starter = other(this.starter);
  }

  tally(won: Side): string {
    let t = { you: 0, black: 0 };
    try {
      t = { ...t, ...JSON.parse(localStorage.getItem('twenty-squares:tally') ?? '{}') };
    } catch {
      // A blocked or corrupt store just starts the count again.
    }
    if (won === 0) t.you++;
    else t.black++;
    try {
      localStorage.setItem('twenty-squares:tally', JSON.stringify(t));
    } catch {
      // Storage may be off; the count still shows for this game.
    }
    const games = t.you + t.black;
    return `Games on this board: ${games}. You have won ${t.you}, Black ${t.black}.`;
  }

  // ---------- Input ----------

  bind() {
    const throwNow = () => {
      this.sound.wake();
      this.throwWanted?.();
    };
    this.throwButton.addEventListener('click', throwNow);
    q(this.root, '[data-dice]').addEventListener('click', throwNow);
    this.root.addEventListener('keydown', (e) => {
      if (e.key !== ' ' || e.repeat) return;
      const t = e.target as HTMLElement;
      if (t.closest('button:not([data-throw]), [popover], input, textarea')) return;
      if (!this.throwWanted) return;
      e.preventDefault();
      throwNow();
    });
    this.root.addEventListener('pointerdown', () => this.sound.wake(), { passive: true });
    const soundButton = q<HTMLButtonElement>(this.root, '[data-sound]');
    const stored = (() => {
      try {
        return localStorage.getItem('twenty-squares:sound');
      } catch {
        return null;
      }
    })();
    this.sound.on = stored !== 'off';
    soundButton.setAttribute('aria-pressed', String(this.sound.on));
    soundButton.addEventListener('click', () => {
      this.sound.on = !this.sound.on;
      soundButton.setAttribute('aria-pressed', String(this.sound.on));
      if (this.sound.on) {
        this.sound.wake();
        this.sound.resume();
      } else this.sound.hush();
      try {
        localStorage.setItem('twenty-squares:sound', this.sound.on ? 'on' : 'off');
      } catch {
        // Not remembered; it still applies now.
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.sound.hush();
      else this.sound.resume();
    });
  }
}

function start(root: HTMLElement) {
  const game = new Game(root);
  const masthead = q<HTMLElement>(root, '.masthead');
  const hud = q<HTMLElement>(root, '.hud');
  let last = '';
  let queued = false;
  const relayout = () => {
    queued = false;
    const w = root.clientWidth;
    const h = root.clientHeight;
    const key = `${w}x${h}`;
    if (key === last) return;
    last = key;
    const topEdge = masthead.offsetTop + masthead.offsetHeight + 10;
    const bottomEdge = h - hud.offsetTop + 10;
    // Guess, measure the tilted table as drawn, then rescale and centre it in the space left.
    const side = 14;
    const availW = w - 2 * side;
    const availH = h - topEdge - bottomEdge;
    const guess = fit(w, h, topEdge, bottomEdge);
    const r0 = game.frameTable(guess);
    // Pieces stack above the table and the board stands proud of it: keep a little room.
    const scale = Math.min((availW * 0.97) / r0.width, (availH * 0.93) / r0.height);
    const l = fit(w, h, topEdge, bottomEdge, scale);
    const r1 = game.frameTable(l);
    l.table.x += w / 2 - (r1.left + r1.width / 2);
    l.table.y += topEdge + availH / 2 - (r1.top + r1.height / 2) + l.u * 0.08;
    game.place(l);
  };
  relayout();
  new ResizeObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(relayout);
  }).observe(root);
  (window as unknown as { __ts: Game }).__ts = game;
  void game.run();
}

const root = document.querySelector<HTMLElement>('[data-ts]');
if (root) start(root);
