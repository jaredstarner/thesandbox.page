// Three stories for the first trick. Whichever word of the first sentence you start from, counting letters and moving on
// that many words brings every walk onto the same path well before the end.

export interface Passage {
  opening: string;
  rest: string;
  /** Where they all stop. Worked out again on load, so an edit that breaks the trick can't go unnoticed. */
  ends: string;
}

export const PASSAGES: readonly Passage[] = [
  {
    opening: 'There was one room in that hotel nobody ever booked.',
    rest: 'The maid still made the bed every day. One night in autumn a lost guest tried the door and it opened. Inside was a small lamp, a warm plate and on the pillow a letter with his name on it.',
    ends: 'letter',
  },
  {
    opening: 'When the circus left town it forgot to take the elephant.',
    rest: 'All week she stood in the wet field while the whole town brought her bread. One morning she was gone. No tracks, no open gate. Just a ring of dry grass and a red balloon tied to a stone.',
    ends: 'balloon',
  },
  {
    opening: 'Every night at nine the old ferry crossed the river.',
    rest: 'No one paid. One winter a girl stayed aboard to see where it went. She found a shed full of clocks and a man sleeping in a chair with a small brass key in hand.',
    ends: 'key',
  },
];
