// The Linnet's keyboard: five rows on a 30-column grid. Each key has the
// character it types, the one it types with SHIFT, and a name for the keys
// that do something else.

export interface KeyDef {
  id: string;
  label: string;
  shiftLabel?: string;
  char?: string;
  shiftChar?: string;
  span: number;
  /** Columns to leave empty before the key. */
  gap?: number;
  kind?: 'wide' | 'red' | 'space' | 'arrow';
}

const letters = (s: string): KeyDef[] =>
  [...s].map((c) => ({ id: c, label: c, char: c, shiftChar: c.toLowerCase(), span: 2 }));

const sym = (base: string, shift: string): KeyDef => ({
  id: base,
  label: base,
  shiftLabel: shift,
  char: base,
  shiftChar: shift,
  span: 2,
});

export const ROWS: KeyDef[][] = [
  [
    { id: 'BREAK', label: 'BREAK', span: 3, kind: 'red' },
    sym('1', '!'),
    sym('2', '"'),
    sym('3', '#'),
    sym('4', '$'),
    sym('5', '%'),
    sym('6', '&'),
    sym('7', "'"),
    sym('8', '('),
    sym('9', ')'),
    sym('0', '@'),
    sym('-', '_'),
    sym('=', '+'),
    { id: 'DEL', label: 'DEL', span: 3, kind: 'wide' },
  ],
  [
    { id: 'CAPS', label: 'CAPS', span: 4, kind: 'wide' },
    ...letters('QWERTYUIOP'),
    sym('*', '^'),
    sym('/', '?'),
    sym(':', ';'),
  ],
  [
    { id: 'SHIFTL2', label: '', span: 5, kind: 'wide' },
    ...letters('ASDFGHJKL'),
    { id: 'RETURN', label: 'RETURN', span: 7, kind: 'red' },
  ],
  [
    { id: 'SHIFT', label: 'SHIFT', span: 6, kind: 'wide' },
    ...letters('ZXCVBNM'),
    sym(',', '<'),
    sym('.', '>'),
    { id: 'SHIFTR', label: 'SHIFT', span: 6, kind: 'wide' },
  ],
  [
    { id: 'SPACE', label: '', char: ' ', shiftChar: ' ', span: 16, gap: 6, kind: 'space' },
    { id: 'LEFT', label: '◀', span: 2, kind: 'arrow' },
    { id: 'UP', label: '▲', span: 2, kind: 'arrow' },
    { id: 'DOWN', label: '▼', span: 2, kind: 'arrow' },
    { id: 'RIGHT', label: '▶', span: 2, kind: 'arrow' },
  ],
];

// The blank key at the start of the home row is the Linnet's CONTROL key,
// which BASIC never reads; it is drawn but does nothing.
ROWS[2][0].label = 'CTRL';

/** Which key, and whether SHIFT, types a character. */
export const KEY_FOR_CHAR = new Map<string, { id: string; shift: boolean }>();
for (const row of ROWS) {
  for (const k of row) {
    if (k.char !== undefined) KEY_FOR_CHAR.set(k.char, { id: k.id, shift: false });
    if (k.shiftChar !== undefined && !KEY_FOR_CHAR.has(k.shiftChar))
      KEY_FOR_CHAR.set(k.shiftChar, { id: k.id, shift: true });
  }
}

/** Keys next to each letter or digit, for a typist's slips. */
export const NEIGHBOURS = new Map<string, string[]>();
{
  const grid = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  grid.forEach((row, r) => {
    [...row].forEach((c, i) => {
      const near: string[] = [];
      if (row[i - 1]) near.push(row[i - 1]);
      if (row[i + 1]) near.push(row[i + 1]);
      if (r > 0 && grid[r - 1][i]) near.push(grid[r - 1][i]);
      if (r < grid.length - 1 && grid[r + 1][i]) near.push(grid[r + 1][i]);
      NEIGHBOURS.set(c, near);
    });
  });
}
