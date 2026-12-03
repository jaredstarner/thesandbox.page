// The game, after Irving Finkel's reading of the Itti-Marduk-balatu tablet.
//
// Each side runs seven pieces along a fourteen-square course: four squares up
// its own row, eight along the shared middle row, and two back in its own row.
// A piece's place is a number: 0 waiting to enter, 1 to 14 on the course, 15
// borne off. Squares 5 to 12 are the middle row, so they are the same squares
// for both sides; 1 to 4, 13 and 14 belong to one side only.

export type Side = 0 | 1;

export const PIECES = 7;
export const HOME = 15;
export const ROSETTES: ReadonlySet<number> = new Set([4, 8, 14]);
export const CENTRE = 8;

/** Chance of each throw of four binary dice: 0 to 4 marked tips up. */
export const THROW_P = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16] as const;

export interface State {
  pos: [number[], number[]];
  turn: Side;
}

export interface Move {
  piece: number;
  from: number;
  to: number;
  /** Index of the opposing piece sent home, or -1. */
  capture: number;
  rosette: boolean;
}

export const other = (s: Side): Side => (s === 0 ? 1 : 0);

export const shared = (p: number) => p >= 5 && p <= 12;

export function initial(turn: Side = 0): State {
  return { pos: [Array(PIECES).fill(0), Array(PIECES).fill(0)], turn };
}

export function clone(s: State): State {
  return { pos: [s.pos[0].slice(), s.pos[1].slice()], turn: s.turn };
}

export function legalMoves(s: State, side: Side, roll: number): Move[] {
  if (roll <= 0) return [];
  const mine = s.pos[side];
  const theirs = s.pos[other(side)];
  const moves: Move[] = [];
  let waitingTried = false;
  for (let i = 0; i < mine.length; i++) {
    const from = mine[i];
    if (from === HOME) continue;
    // Pieces waiting to enter are all alike: offer one of them.
    if (from === 0) {
      if (waitingTried) continue;
      waitingTried = true;
    }
    const to = from + roll;
    if (to > HOME) continue;
    if (to < HOME && mine.includes(to)) continue;
    let capture = -1;
    if (shared(to)) {
      const j = theirs.indexOf(to);
      if (j >= 0) {
        if (to === CENTRE) continue;
        capture = j;
      }
    }
    moves.push({ piece: i, from, to, capture, rosette: ROSETTES.has(to) });
  }
  return moves;
}

/** Plays a move and hands the dice on, unless it landed on a rosette. */
export function apply(s: State, m: Move, side: Side): State {
  const n = clone(s);
  n.pos[side][m.piece] = m.to;
  if (m.capture >= 0) n.pos[other(side)][m.capture] = 0;
  n.turn = m.rosette ? side : other(side);
  return n;
}

export function pass(s: State): State {
  const n = clone(s);
  n.turn = other(s.turn);
  return n;
}

export function borneOff(s: State, side: Side) {
  return s.pos[side].filter((p) => p === HOME).length;
}

export function winner(s: State): Side | null {
  if (borneOff(s, 0) === PIECES) return 0;
  if (borneOff(s, 1) === PIECES) return 1;
  return null;
}

// The computer's judgement: expectiminimax over the throws, a few plies deep,
// then a hand-tuned score of the position.

/** Chance that a piece of `side` on shared square p is hit on the next throw. */
function danger(p: number, theirs: number[]): number {
  if (!shared(p) || p === CENTRE) return 0;
  let miss = 1;
  const seen = new Set<number>();
  for (const q of theirs) {
    const d = p - q;
    if (q < 1 || q > 12 || d < 1 || d > 4 || seen.has(q)) continue;
    seen.add(q);
    miss *= 1 - THROW_P[d];
  }
  return 1 - miss;
}

function standing(mine: number[], theirs: number[]): number {
  let v = 0;
  for (const p of mine) {
    if (p === HOME) {
      v += 19;
      continue;
    }
    if (p === 0) continue;
    v += p;
    if (!shared(p)) v += 1.2;
    if (p === CENTRE) v += 3;
    if (ROSETTES.has(p) && p !== CENTRE) v += 0.6;
    v -= danger(p, theirs) * (p + 3);
  }
  return v;
}

export function evaluate(s: State, side: Side): number {
  const w = winner(s);
  if (w !== null) return w === side ? 1000 : -1000;
  return standing(s.pos[side], s.pos[other(side)]) - standing(s.pos[other(side)], s.pos[side]);
}

function expected(s: State, me: Side, depth: number): number {
  const w = winner(s);
  if (w !== null) return (w === me ? 1000 : -1000) + (w === me ? depth : -depth);
  if (depth <= 0) return evaluate(s, me);
  let total = THROW_P[0] * expected(pass(s), me, depth - 1);
  for (let r = 1; r <= 4; r++) {
    const moves = legalMoves(s, s.turn, r);
    let best: number;
    if (moves.length === 0) {
      best = expected(pass(s), me, depth - 1);
    } else {
      const maximise = s.turn === me;
      best = maximise ? -Infinity : Infinity;
      for (const m of moves) {
        const v = expected(apply(s, m, s.turn), me, depth - 1);
        best = maximise ? Math.max(best, v) : Math.min(best, v);
      }
    }
    total += THROW_P[r] * best;
  }
  return total;
}

/** The computer's choice for `side` after throwing `roll`. */
export function choose(s: State, side: Side, roll: number, depth = 2, rand = Math.random): Move | null {
  const moves = legalMoves(s, side, roll);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];
  let best = moves[0];
  let bestV = -Infinity;
  for (const m of moves) {
    // A hair of noise keeps equal choices from always breaking the same way.
    const v = expected(apply(s, m, side), side, depth) + rand() * 1e-3;
    if (v > bestV) {
      bestV = v;
      best = m;
    }
  }
  return best;
}

/** Four dice, each landing marked tip up or not with even chance. */
export function throwDice(rand = Math.random): boolean[] {
  return [0, 1, 2, 3].map(() => rand() < 0.5);
}
