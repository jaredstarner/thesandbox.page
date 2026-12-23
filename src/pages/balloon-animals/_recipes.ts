// /balloon-animals/: the twisting cards. Bubble sizes are in inches, the unit
// twisters use, and every twist is counted from the knot. A lock twist names
// two twists by the order they were made (0 is the knot).

export type Dir = [number, number, number];

export interface Step {
  kind: 'pump' | 'twist' | 'join' | 'stand';
  /** pump: inches of uninflated balloon to leave. */
  tail?: number;
  /** twist: inches from the last twist (or the knot). */
  len?: number;
  /** twist: what this bubble becomes. */
  name?: string;
  /** join: which two twists to lock together. */
  join?: [number, number];
  /** After a lock twist, nudge these twists this way while the bubbles settle. */
  lean?: { twist: number; dir: Dir }[];
  say: string;
}

export interface Recipe {
  id: string;
  name: string;
  blurb: string;
  /** Balloon colour it looks best in. */
  colour: string;
  steps: Step[];
}

const UP: Dir = [0, 1, 0];
const DOWN: Dir = [0, -1, 0];
const FORE: Dir = [-1, 0.6, 0];

export const RECIPES: Recipe[] = [
  {
    id: 'dog',
    name: 'Dog',
    blurb: 'Nine bubbles and three lock twists: the one everybody asks for.',
    colour: 'red',
    steps: [
      { kind: 'pump', tail: 4, say: 'Pump it up until about 4 inches is left limp at the end.' },
      { kind: 'twist', len: 3, name: 'nose', say: 'Twist off a 3-inch bubble for the nose.' },
      { kind: 'twist', len: 4, name: 'ear', say: 'Twist a 4-inch bubble for one ear.' },
      { kind: 'twist', len: 4, name: 'ear', say: 'And another 4 inches for the other ear.' },
      {
        kind: 'join',
        join: [1, 3],
        lean: [{ twist: 2, dir: UP }],
        say: 'Lock the ears: drag the twist behind the nose onto the twist after the second ear.',
      },
      { kind: 'twist', len: 3, name: 'neck', say: 'Twist a 3-inch neck.' },
      { kind: 'twist', len: 6, name: 'leg', say: 'Twist a 6-inch front leg.' },
      { kind: 'twist', len: 6, name: 'leg', say: 'And the other front leg, 6 inches.' },
      {
        kind: 'join',
        join: [4, 6],
        lean: [
          { twist: 5, dir: DOWN },
          { twist: 1, dir: FORE },
        ],
        say: 'Lock the front legs: drag the twist at the bottom of the neck onto the twist after the second leg.',
      },
      { kind: 'twist', len: 7, name: 'body', say: 'Twist a 7-inch body.' },
      { kind: 'twist', len: 6, name: 'leg', say: 'A 6-inch back leg.' },
      { kind: 'twist', len: 6, name: 'leg', say: 'And the other back leg.' },
      {
        kind: 'join',
        join: [7, 9],
        lean: [
          { twist: 8, dir: DOWN },
          { twist: 5, dir: DOWN },
        ],
        say: 'Lock the back legs the same way. What is left is the tail.',
      },
      { kind: 'stand', say: 'Stand it up.' },
    ],
  },
  {
    id: 'giraffe',
    name: 'Giraffe',
    blurb: 'A dog with small ears and a fourteen-inch neck.',
    colour: 'yellow',
    steps: [
      { kind: 'pump', tail: 3, say: 'Pump it up until about 3 inches is left.' },
      { kind: 'twist', len: 3, name: 'nose', say: 'Twist a 3-inch nose.' },
      { kind: 'twist', len: 2, name: 'ear', say: 'A small ear, 2 inches.' },
      { kind: 'twist', len: 2, name: 'ear', say: 'And the other ear.' },
      {
        kind: 'join',
        join: [1, 3],
        lean: [{ twist: 2, dir: UP }],
        say: 'Lock the ears: the twist behind the nose onto the twist after the second ear.',
      },
      { kind: 'twist', len: 14, name: 'neck', say: 'Now the neck: 14 inches.' },
      { kind: 'twist', len: 6, name: 'leg', say: 'A 6-inch front leg.' },
      { kind: 'twist', len: 6, name: 'leg', say: 'And the other.' },
      {
        kind: 'join',
        join: [4, 6],
        lean: [
          { twist: 5, dir: DOWN },
          { twist: 1, dir: UP },
        ],
        say: 'Lock the front legs at the bottom of the neck.',
      },
      { kind: 'twist', len: 5, name: 'body', say: 'A 5-inch body.' },
      { kind: 'twist', len: 6, name: 'leg', say: 'A 6-inch back leg.' },
      { kind: 'twist', len: 6, name: 'leg', say: 'And the other.' },
      {
        kind: 'join',
        join: [7, 9],
        lean: [
          { twist: 8, dir: DOWN },
          { twist: 5, dir: DOWN },
          { twist: 1, dir: UP },
        ],
        say: 'Lock the back legs. The stub that is left is the tail.',
      },
      { kind: 'stand', say: 'Stand it up.' },
    ],
  },
  {
    id: 'mouse',
    name: 'Mouse',
    blurb: 'Two fold twists make round ears, and the leftover makes a long tail.',
    colour: 'pink',
    steps: [
      { kind: 'pump', tail: 4, say: 'Pump it up until about 4 inches is left.' },
      { kind: 'twist', len: 2, name: 'nose', say: 'Twist a small nose, 2 inches.' },
      { kind: 'twist', len: 7, name: 'ear', say: 'Twist a long 7-inch bubble.' },
      {
        kind: 'join',
        join: [1, 2],
        lean: [],
        say: 'Fold it into a loop: drag the twist at one end onto the twist at the other. That is a fold twist, and an ear.',
      },
      { kind: 'twist', len: 7, name: 'ear', say: 'Another 7-inch bubble.' },
      {
        kind: 'join',
        join: [2, 3],
        lean: [],
        say: 'Fold it into the second ear.',
      },
      { kind: 'twist', len: 1, name: 'neck', say: 'A tiny 1-inch neck.' },
      { kind: 'twist', len: 4, name: 'leg', say: 'A 4-inch front leg.' },
      { kind: 'twist', len: 4, name: 'leg', say: 'And the other.' },
      {
        kind: 'join',
        join: [4, 6],
        lean: [{ twist: 5, dir: DOWN }],
        say: 'Lock the front legs.',
      },
      { kind: 'twist', len: 5, name: 'body', say: 'A 5-inch body.' },
      { kind: 'twist', len: 4, name: 'leg', say: 'A back leg.' },
      { kind: 'twist', len: 4, name: 'leg', say: 'And the other.' },
      {
        kind: 'join',
        join: [7, 9],
        lean: [
          { twist: 8, dir: DOWN },
          { twist: 5, dir: DOWN },
        ],
        say: 'Lock the back legs, and leave all the rest for the tail.',
      },
      { kind: 'stand', say: 'Stand it up.' },
    ],
  },
  {
    id: 'sword',
    name: 'Sword',
    blurb: 'Three twists and two loops. Over in a minute.',
    colour: 'blue',
    steps: [
      { kind: 'pump', tail: 2, say: 'Pump it nearly all the way: leave 2 inches.' },
      { kind: 'twist', len: 4, name: 'handle', say: 'Twist a 4-inch handle.' },
      { kind: 'twist', len: 6, name: 'guard', say: 'Twist a 6-inch bubble.' },
      {
        kind: 'join',
        join: [1, 2],
        lean: [],
        say: 'Fold it into a loop for one side of the guard.',
      },
      { kind: 'twist', len: 6, name: 'guard', say: 'Another 6 inches.' },
      {
        kind: 'join',
        join: [2, 3],
        lean: [],
        say: 'Fold it into the other side. The rest is the blade.',
      },
      { kind: 'stand', say: 'Put it down.' },
    ],
  },
];
