// /balloon-animals/: the twisting cards. Bubble sizes are in inches, the unit
// twisters use, and every twist is counted from the knot. A lock twist names
// two twists by the order they were made (0 is the knot).
//
// Each bubble can also carry how a twister would hold it while working: the
// way it points (from the end nearer the knot to the far end) and which side a
// loop or one of a pair leans to. The studio uses these as a light hand on the
// bubbles while the card is followed; the shape itself still comes from the
// bubbles pressing on each other. The animals face -x.

export type Dir = [number, number, number];

export interface Hold {
  dir?: Dir;
  side?: Dir;
}

export interface Step extends Hold {
  kind: 'pump' | 'twist' | 'join' | 'stand';
  /** pump: inches of uninflated balloon to leave. */
  tail?: number;
  /** twist: inches from the last twist (or the knot). */
  len?: number;
  /** twist: what this bubble becomes. */
  name?: string;
  /** join: which two twists to lock together. */
  join?: [number, number];
  say: string;
}

export interface Recipe {
  id: string;
  name: string;
  blurb: string;
  /** Balloon colour it looks best in. */
  colour: string;
  steps: Step[];
  /** How the leftover end is held. */
  rest: Hold;
  /** Set down on its side rather than on its feet (the way it is held, which way is down). */
  lie?: Dir;
}

const DOWN: Dir = [0, -1, 0];
const UP: Dir = [0, 1, 0];
const LEFT: Dir = [0, 0, 1];
const RIGHT: Dir = [0, 0, -1];

export const RECIPES: Recipe[] = [
  {
    id: 'dog',
    name: 'Dog',
    blurb: 'Nine bubbles and three lock twists: the one everybody asks for.',
    colour: 'red',
    rest: { dir: [0.5, 1, 0] },
    steps: [
      { kind: 'pump', tail: 5, say: 'Pump it up until about 5 inches is left limp at the end.' },
      { kind: 'twist', len: 3, name: 'nose', dir: [1, 0.2, 0], say: 'Twist off a 3-inch bubble for the nose.' },
      { kind: 'twist', len: 3, name: 'ear', dir: [0.3, 1, 0], side: LEFT, say: 'Twist a 3-inch bubble for one ear.' },
      {
        kind: 'twist',
        len: 3,
        name: 'ear',
        dir: [-0.3, -1, 0],
        side: RIGHT,
        say: 'And another 3 inches for the other ear.',
      },
      {
        kind: 'join',
        join: [1, 3],
        say: 'Lock the ears: drag the twist behind the nose onto the twist after the second ear.',
      },
      { kind: 'twist', len: 2, name: 'neck', dir: [0.35, -1, 0], say: 'Twist a short neck, 2 inches.' },
      { kind: 'twist', len: 3.5, name: 'leg', dir: DOWN, side: LEFT, say: 'Twist a 3½-inch front leg.' },
      { kind: 'twist', len: 3.5, name: 'leg', dir: UP, side: RIGHT, say: 'And the other front leg.' },
      {
        kind: 'join',
        join: [4, 6],
        say: 'Lock the front legs: drag the twist at the bottom of the neck onto the twist after the second leg.',
      },
      { kind: 'twist', len: 4, name: 'body', dir: [1, 0, 0], say: 'Twist a 4-inch body.' },
      { kind: 'twist', len: 3.5, name: 'leg', dir: DOWN, side: LEFT, say: 'A 3½-inch back leg.' },
      { kind: 'twist', len: 3.5, name: 'leg', dir: UP, side: RIGHT, say: 'And the other back leg.' },
      { kind: 'join', join: [7, 9], say: 'Lock the back legs the same way. What is left is the tail.' },
      { kind: 'stand', say: 'Stand it up.' },
    ],
  },
  {
    id: 'giraffe',
    name: 'Giraffe',
    blurb: 'A dog with small ears and a ten-inch neck.',
    colour: 'yellow',
    rest: { dir: [1, -0.2, 0] },
    steps: [
      { kind: 'pump', tail: 4, say: 'Pump it up until about 4 inches is left.' },
      { kind: 'twist', len: 3, name: 'nose', dir: [1, 0.15, 0], say: 'Twist a 3-inch nose.' },
      { kind: 'twist', len: 1.5, name: 'ear', dir: [0.2, 1, 0], side: LEFT, say: 'A small ear, an inch and a half.' },
      { kind: 'twist', len: 1.5, name: 'ear', dir: [-0.2, -1, 0], side: RIGHT, say: 'And the other ear.' },
      {
        kind: 'join',
        join: [1, 3],
        say: 'Lock the ears: the twist behind the nose onto the twist after the second ear.',
      },
      { kind: 'twist', len: 10, name: 'neck', dir: [0.3, -1, 0], say: 'Now the neck: 10 inches.' },
      { kind: 'twist', len: 4, name: 'leg', dir: DOWN, side: LEFT, say: 'A 4-inch front leg.' },
      { kind: 'twist', len: 4, name: 'leg', dir: UP, side: RIGHT, say: 'And the other.' },
      { kind: 'join', join: [4, 6], say: 'Lock the front legs at the bottom of the neck.' },
      { kind: 'twist', len: 4, name: 'body', dir: [1, 0, 0], say: 'A 4-inch body.' },
      { kind: 'twist', len: 4, name: 'leg', dir: DOWN, side: LEFT, say: 'A 4-inch back leg.' },
      { kind: 'twist', len: 4, name: 'leg', dir: UP, side: RIGHT, say: 'And the other.' },
      { kind: 'join', join: [7, 9], say: 'Lock the back legs. The stub that is left is the tail.' },
      { kind: 'stand', say: 'Stand it up.' },
    ],
  },
  {
    id: 'mouse',
    name: 'Mouse',
    blurb: 'Two fold twists make round ears, and the leftover makes a long tail.',
    colour: 'pink',
    rest: { dir: [1, -0.22, 0] },
    steps: [
      { kind: 'pump', tail: 4.5, say: 'Pump it up until about 4½ inches is left.' },
      { kind: 'twist', len: 2, name: 'nose', dir: [1, 0.1, 0], say: 'Twist a small nose, 2 inches.' },
      { kind: 'twist', len: 4, name: 'ear', side: [0.15, 1, 0.7], say: 'Twist a 4-inch bubble.' },
      {
        kind: 'join',
        join: [1, 2],
        say: 'Fold it into a loop: drag the twist at one end onto the twist at the other. That is a fold twist, and an ear.',
      },
      { kind: 'twist', len: 4, name: 'ear', side: [0.15, 1, -0.7], say: 'Another 4-inch bubble.' },
      { kind: 'join', join: [2, 3], say: 'Fold it into the second ear.' },
      { kind: 'twist', len: 1, name: 'neck', dir: [0.6, -1, 0], say: 'A tiny 1-inch neck.' },
      { kind: 'twist', len: 3, name: 'leg', dir: DOWN, side: LEFT, say: 'A 3-inch front leg.' },
      { kind: 'twist', len: 3, name: 'leg', dir: UP, side: RIGHT, say: 'And the other.' },
      { kind: 'join', join: [4, 6], say: 'Lock the front legs.' },
      { kind: 'twist', len: 4, name: 'body', dir: [1, 0, 0], say: 'A 4-inch body.' },
      { kind: 'twist', len: 3, name: 'leg', dir: DOWN, side: LEFT, say: 'A back leg.' },
      { kind: 'twist', len: 3, name: 'leg', dir: UP, side: RIGHT, say: 'And the other.' },
      { kind: 'join', join: [7, 9], say: 'Lock the back legs, and leave all the rest for the tail.' },
      { kind: 'stand', say: 'Stand it up.' },
    ],
  },
  {
    id: 'sword',
    name: 'Sword',
    blurb: 'Three twists and two loops. Over in a minute.',
    colour: 'blue',
    rest: { dir: UP },
    lie: [0, 0, -1],
    steps: [
      { kind: 'pump', tail: 2.5, say: 'Pump it most of the way: leave 2½ inches.' },
      { kind: 'twist', len: 4, name: 'handle', dir: UP, say: 'Twist a 4-inch handle.' },
      { kind: 'twist', len: 7, name: 'guard', side: [1, 0.15, 0], say: 'Twist a 7-inch bubble.' },
      { kind: 'join', join: [1, 2], say: 'Fold it into a loop for one side of the guard.' },
      { kind: 'twist', len: 7, name: 'guard', side: [-1, 0.15, 0], say: 'Another 7 inches.' },
      { kind: 'join', join: [2, 3], say: 'Fold it into the other side. The rest is the blade.' },
      { kind: 'stand', say: 'Put it down.' },
    ],
  },
];
