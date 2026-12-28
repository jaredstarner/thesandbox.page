// Linnet BASIC: a line-numbered BASIC in the Microsoft family, with the
// Linnet's own graphics and sound statements. Lines are stored as typed and
// compiled the first time they run, so a mistake only shows when the program
// reaches it, as it did on the real machines of the day.

import { COLS, ROWS, type Screen } from './_screen';

export type Value = number | string;

export class BasicError extends Error {}

// ---------------------------------------------------------------- tokens

type Tok =
  | { t: 'num'; v: number; s: number; e: number }
  | { t: 'str'; v: string; s: number; e: number }
  | { t: 'id'; v: string; s: number; e: number }
  | { t: 'kw'; v: string; s: number; e: number }
  | { t: 'op'; v: string; s: number; e: number }
  | { t: 'raw'; v: string; s: number; e: number }
  | { t: 'eol'; v: ''; s: number; e: number };

const STATEMENTS = [
  'PRINT',
  'INPUT',
  'LET',
  'IF',
  'GOTO',
  'GOSUB',
  'RETURN',
  'FOR',
  'NEXT',
  'END',
  'STOP',
  'REM',
  'DIM',
  'READ',
  'DATA',
  'RESTORE',
  'ON',
  'CLS',
  'INK',
  'PAPER',
  'BORDER',
  'PLOT',
  'DRAW',
  'CIRCLE',
  'BOX',
  'FILL',
  'LOCATE',
  'SOUND',
  'PLAY',
  'PAUSE',
  'RANDOMIZE',
  'GET',
  'LIST',
  'RUN',
  'NEW',
  'SAVE',
  'LOAD',
  'CAT',
  'EDIT',
  'DELETE',
  'RENUM',
  'CONT',
  'HELP',
];
const OTHER = ['THEN', 'ELSE', 'TO', 'STEP', 'AND', 'OR', 'NOT', 'MOD', 'TAB', 'SPC'];
const FUNCTIONS = [
  'ABS',
  'INT',
  'RND',
  'SGN',
  'SQR',
  'SIN',
  'COS',
  'TAN',
  'ATN',
  'LOG',
  'EXP',
  'LEN',
  'LEFT$',
  'RIGHT$',
  'MID$',
  'CHR$',
  'ASC',
  'STR$',
  'VAL',
  'INKEY$',
  'PI',
  'TIME',
  'POINT',
  'FREE',
];
const KEYWORDS = new Set([...STATEMENTS, ...OTHER, ...FUNCTIONS]);
/** Keywords a line number can follow without a space: GOTO100, THEN20. */
const PREFIXES = ['GOTO', 'GOSUB', 'THEN', 'ELSE', 'RESTORE', 'RUN', 'LIST', 'EDIT', 'DELETE'];

function isLetter(c: string): boolean {
  return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
}
function isDigit(c: string): boolean {
  return c >= '0' && c <= '9';
}

/** Upper-case a line outside its strings and REM comment, the way the Linnet stores it. */
export function normalise(text: string): string {
  let out = '';
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') inStr = !inStr;
    if (!inStr && text.slice(i, i + 3).toUpperCase() === 'REM' && !isLetter(text[i - 1] ?? ' ')) {
      return out + 'REM' + text.slice(i + 3);
    }
    out += inStr ? c : c.toUpperCase();
  }
  return out.trim();
}

export function tokenize(text: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    const s = i;
    if (c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') j++;
      toks.push({ t: 'str', v: text.slice(i + 1, j), s, e: Math.min(j + 1, n) });
      i = j + 1;
      continue;
    }
    if (isDigit(c) || (c === '.' && isDigit(text[i + 1] ?? ''))) {
      let j = i;
      while (j < n && isDigit(text[j])) j++;
      if (text[j] === '.') {
        j++;
        while (j < n && isDigit(text[j])) j++;
      }
      if ((text[j] === 'E' || text[j] === 'e') && /[-+]?\d/.test(text.slice(j + 1, j + 3))) {
        j++;
        if (text[j] === '+' || text[j] === '-') j++;
        while (j < n && isDigit(text[j])) j++;
      }
      toks.push({ t: 'num', v: Number(text.slice(i, j)), s, e: j });
      i = j;
      continue;
    }
    if (isLetter(c)) {
      let j = i;
      while (j < n && (isLetter(text[j]) || isDigit(text[j]))) j++;
      if (text[j] === '$') j++;
      const word = text.slice(i, j).toUpperCase();
      if (KEYWORDS.has(word)) {
        toks.push({ t: 'kw', v: word, s, e: j });
        i = j;
        if (word === 'REM') {
          toks.push({ t: 'raw', v: text.slice(j), s: j, e: n });
          i = n;
        } else if (word === 'DATA') {
          let k = j;
          let q = false;
          while (k < n && (q || text[k] !== ':')) {
            if (text[k] === '"') q = !q;
            k++;
          }
          toks.push({ t: 'raw', v: text.slice(j, k), s: j, e: k });
          i = k;
        }
        continue;
      }
      const prefix = PREFIXES.find((p) => word.startsWith(p) && /^\d+$/.test(word.slice(p.length)));
      if (prefix) {
        toks.push({ t: 'kw', v: prefix, s, e: s + prefix.length });
        toks.push({ t: 'num', v: Number(word.slice(prefix.length)), s: s + prefix.length, e: j });
        i = j;
        continue;
      }
      toks.push({ t: 'id', v: word, s, e: j });
      i = j;
      continue;
    }
    const two = text.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '=<' || two === '=>' || two === '><') {
      const v = two === '=<' ? '<=' : two === '=>' ? '>=' : two === '><' ? '<>' : two;
      toks.push({ t: 'op', v, s, e: i + 2 });
      i += 2;
      continue;
    }
    if ('+-*/^=<>(),;:'.includes(c)) {
      toks.push({ t: 'op', v: c, s, e: i + 1 });
      i++;
      continue;
    }
    if (c === '?') {
      toks.push({ t: 'kw', v: 'PRINT', s, e: i + 1 });
      i++;
      continue;
    }
    throw new BasicError('SYNTAX ERROR');
  }
  toks.push({ t: 'eol', v: '', s: n, e: n });
  return toks;
}

// ---------------------------------------------------------------- syntax tree

export type Expr =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'var'; name: string }
  | { k: 'idx'; name: string; args: Expr[] }
  | { k: 'fn'; name: string; args: Expr[] }
  | { k: 'un'; op: string; a: Expr }
  | { k: 'bin'; op: string; a: Expr; b: Expr };

type LValue = { name: string; args: Expr[] | null };

type PrintItem = { e: Expr } | { sep: ';' | ',' } | { tab: Expr } | { spc: Expr };

export type Op =
  | { k: 'print'; items: PrintItem[] }
  | { k: 'input'; prompt: string | null; vars: LValue[] }
  | { k: 'let'; target: LValue; e: Expr }
  | { k: 'jz'; cond: Expr; to: number }
  | { k: 'jmp'; to: number }
  | { k: 'goto'; line: number }
  | { k: 'gosub'; line: number }
  | { k: 'on'; e: Expr; lines: number[]; sub: boolean }
  | { k: 'return' }
  | { k: 'for'; v: string; from: Expr; to: Expr; step: Expr | null }
  | { k: 'next'; vars: string[] }
  | { k: 'end' }
  | { k: 'stop' }
  | { k: 'dim'; decls: { name: string; dims: Expr[] }[] }
  | { k: 'read'; vars: LValue[] }
  | { k: 'restore'; line: number | null }
  | { k: 'cmd'; name: string; args: Expr[] }
  | { k: 'get'; target: LValue }
  | { k: 'range'; name: string; from: number | null; to: number | null }
  | { k: 'nop' };

class Parser {
  i = 0;
  constructor(public toks: Tok[]) {}

  peek(): Tok {
    return this.toks[this.i];
  }
  next(): Tok {
    return this.toks[this.i++];
  }
  isOp(v: string): boolean {
    const t = this.peek();
    return t.t === 'op' && t.v === v;
  }
  isKw(v: string): boolean {
    const t = this.peek();
    return t.t === 'kw' && t.v === v;
  }
  acceptOp(v: string): boolean {
    if (this.isOp(v)) {
      this.i++;
      return true;
    }
    return false;
  }
  acceptKw(v: string): boolean {
    if (this.isKw(v)) {
      this.i++;
      return true;
    }
    return false;
  }
  expectOp(v: string): void {
    if (!this.acceptOp(v)) throw new BasicError('SYNTAX ERROR');
  }
  expectKw(v: string): void {
    if (!this.acceptKw(v)) throw new BasicError('SYNTAX ERROR');
  }
  atEnd(): boolean {
    const t = this.peek();
    return t.t === 'eol' || (t.t === 'op' && t.v === ':') || (t.t === 'kw' && t.v === 'ELSE');
  }
  lineNumber(): number {
    const t = this.next();
    if (t.t !== 'num' || !Number.isInteger(t.v)) throw new BasicError('SYNTAX ERROR');
    return t.v;
  }

  /** Parse a whole line's statements, flattened into ops with jumps for IF. */
  line(): Op[] {
    const ops: Op[] = [];
    this.statements(ops, false);
    if (this.peek().t !== 'eol') throw new BasicError('SYNTAX ERROR');
    return ops;
  }

  statements(ops: Op[], inThen: boolean): void {
    for (;;) {
      if (this.peek().t === 'eol') return;
      if (inThen && this.isKw('ELSE')) return;
      if (this.acceptOp(':')) continue;
      this.statement(ops);
      if (this.peek().t === 'eol') return;
      if (inThen && this.isKw('ELSE')) return;
      this.expectOp(':');
    }
  }

  statement(ops: Op[]): void {
    const t = this.peek();
    if (t.t === 'id') {
      ops.push(this.assignment());
      return;
    }
    if (t.t !== 'kw') throw new BasicError('SYNTAX ERROR');
    this.i++;
    switch (t.v) {
      case 'LET':
        ops.push(this.assignment());
        return;
      case 'PRINT':
        ops.push(this.print());
        return;
      case 'INPUT': {
        let prompt: string | null = null;
        const p = this.peek();
        if (p.t === 'str') {
          this.i++;
          prompt = p.v;
          if (!this.acceptOp(';')) this.expectOp(',');
        }
        const vars = [this.lvalue()];
        while (this.acceptOp(',')) vars.push(this.lvalue());
        ops.push({ k: 'input', prompt, vars });
        return;
      }
      case 'IF': {
        const cond = this.expr();
        const jz: Op = { k: 'jz', cond, to: -1 };
        ops.push(jz);
        if (this.acceptKw('GOTO')) ops.push({ k: 'goto', line: this.lineNumber() });
        else {
          this.expectKw('THEN');
          if (this.peek().t === 'num') ops.push({ k: 'goto', line: this.lineNumber() });
          else this.statements(ops, true);
        }
        if (this.acceptKw('ELSE')) {
          const jmp: Op = { k: 'jmp', to: -1 };
          ops.push(jmp);
          jz.to = ops.length;
          if (this.peek().t === 'num') ops.push({ k: 'goto', line: this.lineNumber() });
          else this.statements(ops, false);
          jmp.to = ops.length;
        } else jz.to = ops.length;
        return;
      }
      case 'GOTO':
        ops.push({ k: 'goto', line: this.lineNumber() });
        return;
      case 'GOSUB':
        ops.push({ k: 'gosub', line: this.lineNumber() });
        return;
      case 'ON': {
        const e = this.expr();
        let sub = false;
        if (this.acceptKw('GOSUB')) sub = true;
        else this.expectKw('GOTO');
        const lines = [this.lineNumber()];
        while (this.acceptOp(',')) lines.push(this.lineNumber());
        ops.push({ k: 'on', e, lines, sub });
        return;
      }
      case 'RETURN':
        ops.push({ k: 'return' });
        return;
      case 'FOR': {
        const v = this.next();
        if (v.t !== 'id' || v.v.endsWith('$')) throw new BasicError('SYNTAX ERROR');
        this.expectOp('=');
        const from = this.expr();
        this.expectKw('TO');
        const to = this.expr();
        const step = this.acceptKw('STEP') ? this.expr() : null;
        ops.push({ k: 'for', v: v.v, from, to, step });
        return;
      }
      case 'NEXT': {
        const vars: string[] = [];
        if (!this.atEnd()) {
          do {
            const v = this.next();
            if (v.t !== 'id') throw new BasicError('SYNTAX ERROR');
            vars.push(v.v);
          } while (this.acceptOp(','));
        }
        ops.push({ k: 'next', vars });
        return;
      }
      case 'END':
        ops.push({ k: 'end' });
        return;
      case 'STOP':
        ops.push({ k: 'stop' });
        return;
      case 'REM':
        this.i++;
        ops.push({ k: 'nop' });
        return;
      case 'DATA':
        this.i++;
        ops.push({ k: 'nop' });
        return;
      case 'DIM': {
        const decls: { name: string; dims: Expr[] }[] = [];
        do {
          const v = this.next();
          if (v.t !== 'id') throw new BasicError('SYNTAX ERROR');
          this.expectOp('(');
          const dims = [this.expr()];
          while (this.acceptOp(',')) dims.push(this.expr());
          this.expectOp(')');
          decls.push({ name: v.v, dims });
        } while (this.acceptOp(','));
        ops.push({ k: 'dim', decls });
        return;
      }
      case 'READ': {
        const vars = [this.lvalue()];
        while (this.acceptOp(',')) vars.push(this.lvalue());
        ops.push({ k: 'read', vars });
        return;
      }
      case 'RESTORE':
        ops.push({ k: 'restore', line: this.atEnd() ? null : this.lineNumber() });
        return;
      case 'GET':
        ops.push({ k: 'get', target: this.lvalue() });
        return;
      case 'LIST':
      case 'DELETE': {
        let from: number | null = null;
        let to: number | null = null;
        if (this.peek().t === 'num') {
          from = this.lineNumber();
          to = from;
        }
        if (this.acceptOp('-')) to = this.peek().t === 'num' ? this.lineNumber() : null;
        if (t.v === 'DELETE' && from === null && to === null) throw new BasicError('SYNTAX ERROR');
        ops.push({ k: 'range', name: t.v, from, to });
        return;
      }
      case 'RUN':
      case 'EDIT': {
        const from = this.peek().t === 'num' ? this.lineNumber() : null;
        if (t.v === 'EDIT' && from === null) throw new BasicError('SYNTAX ERROR');
        ops.push({ k: 'range', name: t.v, from, to: null });
        return;
      }
      case 'RENUM': {
        const args: Expr[] = [];
        if (!this.atEnd()) {
          args.push(this.expr());
          if (this.acceptOp(',')) args.push(this.expr());
        }
        ops.push({ k: 'cmd', name: 'RENUM', args });
        return;
      }
      default: {
        if (!STATEMENTS.includes(t.v)) throw new BasicError('SYNTAX ERROR');
        const args: Expr[] = [];
        if (!this.atEnd()) {
          args.push(this.expr());
          while (this.acceptOp(',')) args.push(this.expr());
        }
        const arity: Record<string, [number, number]> = {
          CLS: [0, 0],
          INK: [1, 1],
          PAPER: [1, 1],
          BORDER: [1, 1],
          PLOT: [2, 2],
          DRAW: [2, 2],
          CIRCLE: [3, 3],
          BOX: [4, 4],
          FILL: [2, 2],
          LOCATE: [2, 2],
          SOUND: [3, 4],
          PLAY: [1, 3],
          PAUSE: [1, 1],
          RANDOMIZE: [0, 1],
          NEW: [0, 0],
          SAVE: [1, 1],
          LOAD: [1, 1],
          CAT: [0, 0],
          CONT: [0, 0],
          HELP: [0, 0],
        };
        const [lo, hi] = arity[t.v] ?? [0, 0];
        if (args.length < lo || args.length > hi) throw new BasicError('SYNTAX ERROR');
        ops.push({ k: 'cmd', name: t.v, args });
      }
    }
  }

  assignment(): Op {
    const target = this.lvalue();
    this.expectOp('=');
    return { k: 'let', target, e: this.expr() };
  }

  lvalue(): LValue {
    const v = this.next();
    if (v.t !== 'id') throw new BasicError('SYNTAX ERROR');
    if (this.acceptOp('(')) {
      const args = [this.expr()];
      while (this.acceptOp(',')) args.push(this.expr());
      this.expectOp(')');
      return { name: v.v, args };
    }
    return { name: v.v, args: null };
  }

  print(): Op {
    const items: PrintItem[] = [];
    while (!this.atEnd()) {
      if (this.acceptOp(';')) items.push({ sep: ';' });
      else if (this.acceptOp(',')) items.push({ sep: ',' });
      else if (this.isKw('TAB') || this.isKw('SPC')) {
        const which = this.next().v;
        this.expectOp('(');
        const e = this.expr();
        this.expectOp(')');
        items.push(which === 'TAB' ? { tab: e } : { spc: e });
      } else items.push({ e: this.expr() });
    }
    return { k: 'print', items };
  }

  expr(): Expr {
    let a = this.andExpr();
    while (this.acceptKw('OR')) a = { k: 'bin', op: 'OR', a, b: this.andExpr() };
    return a;
  }
  andExpr(): Expr {
    let a = this.notExpr();
    while (this.acceptKw('AND')) a = { k: 'bin', op: 'AND', a, b: this.notExpr() };
    return a;
  }
  notExpr(): Expr {
    if (this.acceptKw('NOT')) return { k: 'un', op: 'NOT', a: this.notExpr() };
    return this.compare();
  }
  compare(): Expr {
    let a = this.sum();
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(t.v)) {
        this.i++;
        a = { k: 'bin', op: t.v, a, b: this.sum() };
      } else return a;
    }
  }
  sum(): Expr {
    let a = this.product();
    for (;;) {
      if (this.acceptOp('+')) a = { k: 'bin', op: '+', a, b: this.product() };
      else if (this.acceptOp('-')) a = { k: 'bin', op: '-', a, b: this.product() };
      else return a;
    }
  }
  product(): Expr {
    let a = this.unary();
    for (;;) {
      if (this.acceptOp('*')) a = { k: 'bin', op: '*', a, b: this.unary() };
      else if (this.acceptOp('/')) a = { k: 'bin', op: '/', a, b: this.unary() };
      else if (this.acceptKw('MOD')) a = { k: 'bin', op: 'MOD', a, b: this.unary() };
      else return a;
    }
  }
  unary(): Expr {
    if (this.acceptOp('-')) return { k: 'un', op: '-', a: this.unary() };
    if (this.acceptOp('+')) return this.unary();
    return this.power();
  }
  power(): Expr {
    const a = this.atom();
    if (this.acceptOp('^')) return { k: 'bin', op: '^', a, b: this.unary() };
    return a;
  }
  atom(): Expr {
    const t = this.next();
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'str') return { k: 'str', v: t.v };
    if (t.t === 'op' && t.v === '(') {
      const e = this.expr();
      this.expectOp(')');
      return e;
    }
    if (t.t === 'id') {
      if (this.acceptOp('(')) {
        const args = [this.expr()];
        while (this.acceptOp(',')) args.push(this.expr());
        this.expectOp(')');
        return { k: 'idx', name: t.v, args };
      }
      return { k: 'var', name: t.v };
    }
    if (t.t === 'kw' && FUNCTIONS.includes(t.v)) {
      const args: Expr[] = [];
      if (this.acceptOp('(')) {
        args.push(this.expr());
        while (this.acceptOp(',')) args.push(this.expr());
        this.expectOp(')');
      }
      return { k: 'fn', name: t.v, args };
    }
    throw new BasicError('SYNTAX ERROR');
  }
}

export function compileLine(text: string): Op[] {
  return new Parser(tokenize(text)).line();
}

// ---------------------------------------------------------------- proofreader

const PROOF_LETTERS = 'ABCDEFGHJKLMNPRS';

/**
 * The two-letter checksum the magazine prints beside each line: the line
 * number and everything after it, ignoring spaces outside quotes, so that
 * spacing never matters but every character and its place does.
 */
export function checksum(line: string): string {
  const text = normalise(line);
  let h = 0x2f;
  let pos = 0;
  let inStr = false;
  for (const ch of text) {
    if (ch === '"') inStr = !inStr;
    if (ch === ' ' && !inStr) continue;
    pos++;
    h = (h * 33 + ch.charCodeAt(0) * (1 + (pos % 5))) % 65521;
  }
  const b = (h ^ (h >> 8)) & 255;
  return PROOF_LETTERS[b >> 4] + PROOF_LETTERS[b & 15];
}

/** Split a typed line into its number and the rest, or null for a direct command. */
export function splitLine(text: string): { num: number; body: string } | null {
  const m = /^\s*(\d+)\s?(.*)$/.exec(text);
  if (!m) return null;
  return { num: Number(m[1]), body: m[2] };
}

// ---------------------------------------------------------------- the machine

export const MAX_LINE = 65529;
const MEMORY = 29696;

export interface Host {
  screen: Screen;
  /** Seconds since power on. */
  now(): number;
  /** The key held down right now, as the program sees it, or ''. */
  inkey(): string;
  /** The next key from the typeahead buffer, or ''. */
  getKey(): string;
  /** True once any key has been pressed since the last call. */
  anyKey(): boolean;
  sound(voice: number, pitch: number, frames: number, volume: number): void;
  /** Seconds of sound queued ahead on a voice, or on the busiest tone voice for -1. */
  backlog(voice: number): number;
  play(parts: string[]): void;
  silence(): void;
  /** Start a tape operation; call done() with an error message or nothing when it finishes. */
  tape(op: 'save' | 'load', name: string, done: (err?: string) => void): void;
  catalog(): string[];
  /** Put a line into the editor for EDIT. */
  edit(text: string): void;
}

type Frame = { v: string; to: number; step: number; line: number; op: number };

type Block =
  | { kind: 'pause'; until: number }
  | { kind: 'key' }
  | { kind: 'input'; vars: LValue[]; got: Value[] }
  | { kind: 'host' }
  | { kind: 'list'; lines: number[]; at: number }
  | { kind: 'sound'; voice: number; max: number };

export type MachineState = 'ready' | 'running';

export class Machine {
  program = new Map<number, string>();
  private compiled = new Map<number, Op[]>();
  private order: number[] = [];
  private index = new Map<number, number>();
  private direct: Op[] = [];
  private line = -1;
  private op = 0;
  private vars = new Map<string, Value>();
  private arrays = new Map<string, { dims: number[]; data: Value[] }>();
  private fors: Frame[] = [];
  private subs: { line: number; op: number }[] = [];
  private data: { v: string; quoted: boolean }[] = [];
  private dataAt = new Map<number, number>();
  private dataPtr = 0;
  private cont: { line: number; op: number } | null = null;
  private seed = 0x1983;
  state: MachineState = 'ready';
  block: Block | null = null;
  /** True while a program (not a direct command) is running. */
  running = false;
  /** When the program last waited on PAUSE, in machine seconds; the display syncs to it. */
  lastPause = -1;
  /** Called when the machine goes back to the READY prompt. */
  onReady: () => void = () => {};
  /** Called when the program text changes. */
  onProgram: () => void = () => {};

  constructor(public host: Host) {}

  /** Seed the random numbers, as switching on at a different moment would. */
  randomize(seed: number): void {
    this.seed = seed >>> 0 || 1;
  }

  get screen(): Screen {
    return this.host.screen;
  }

  get free(): number {
    let n = 0;
    for (const [, t] of this.program) n += t.length + 5;
    return MEMORY - n;
  }

  /** The program as text, one numbered line per row. */
  listing(): string {
    return [...this.program.keys()]
      .sort((a, b) => a - b)
      .map((n) => `${n} ${this.program.get(n)}`)
      .join('\n');
  }

  setProgram(text: string): void {
    this.program.clear();
    for (const raw of text.split('\n')) {
      const s = splitLine(raw);
      if (s && s.body.trim()) this.program.set(s.num, normalise(s.body));
    }
    this.invalidate();
  }

  private invalidate(): void {
    this.compiled.clear();
    this.cont = null;
    this.prepared = false;
    this.onProgram();
  }

  /** A line typed at the READY prompt. Returns the proofreader's checksum for a program line. */
  enter(text: string): string | null {
    const s = splitLine(text);
    if (s) {
      if (s.num > MAX_LINE) {
        this.error('LINE NUMBER TOO BIG');
        return null;
      }
      if (s.body.trim() === '') {
        this.program.delete(s.num);
        this.invalidate();
        return null;
      }
      const body = normalise(s.body);
      if (body.length + 5 > this.free) {
        this.error('OUT OF MEMORY');
        return null;
      }
      this.program.set(s.num, body);
      this.invalidate();
      return checksum(`${s.num} ${body}`);
    }
    if (!text.trim()) return null;
    try {
      this.direct = compileLine(normalise(text));
    } catch (e) {
      this.error(e instanceof BasicError ? e.message : 'SYNTAX ERROR');
      return null;
    }
    this.line = -1;
    this.op = 0;
    this.prepared = false;
    this.state = 'running';
    this.running = false;
    return null;
  }

  /** Stop whatever is running, as the BREAK key does. */
  breakIn(): void {
    if (this.state !== 'running') return;
    const where = this.line >= 0 ? this.order[this.line] : null;
    if (this.line >= 0) this.cont = { line: this.line, op: this.op };
    this.host.silence();
    this.screen.freshLine();
    this.screen.print(where !== null ? `BREAK IN ${where}` : 'BREAK');
    this.toReady();
  }

  private toReady(): void {
    this.state = 'ready';
    this.block = null;
    this.running = false;
    this.screen.freshLine();
    this.screen.print('READY\n');
    this.onReady();
  }

  private error(msg: string): void {
    const where = this.state === 'running' && this.line >= 0 ? this.order[this.line] : null;
    if (this.state === 'running') this.host.silence();
    this.screen.freshLine();
    this.screen.print(where !== null ? `${msg} IN ${where}` : msg);
    this.toReady();
  }

  /** A line typed in answer to INPUT. */
  answer(text: string): void {
    const b = this.block;
    if (!b || b.kind !== 'input') return;
    const parts = splitData(text);
    for (const p of parts) {
      const target = b.vars[b.got.length];
      if (!target) break;
      if (target.name.endsWith('$')) b.got.push(p.v);
      else {
        const v = p.quoted ? NaN : parseNumber(p.v);
        if (Number.isNaN(v)) {
          this.screen.print('NUMBERS ONLY, PLEASE\n');
          b.got = [];
          this.screen.print('? ');
          return;
        }
        b.got.push(v);
      }
    }
    if (b.got.length < b.vars.length) {
      this.screen.print('?? ');
      return;
    }
    try {
      b.vars.forEach((lv, i) => this.assign(lv, b.got[i]));
    } catch (e) {
      this.fail(e);
      return;
    }
    this.block = null;
  }

  get waitingForInput(): boolean {
    return this.block?.kind === 'input';
  }

  /** Run for up to `budget` statements. */
  run(budget: number): void {
    while (budget > 0 && this.state === 'running') {
      const b = this.block;
      if (b) {
        if (b.kind === 'pause') {
          if (this.host.now() < b.until) return;
          this.block = null;
        } else if (b.kind === 'sound') {
          if (this.host.backlog(b.voice) > b.max) return;
          this.block = null;
        } else if (b.kind === 'key') {
          if (!this.host.anyKey()) return;
          this.block = null;
        } else if (b.kind === 'list') {
          if (b.at >= b.lines.length) {
            this.block = null;
            continue;
          }
          const n = b.lines[b.at++];
          this.screen.freshLine();
          this.screen.print(`${n} ${this.program.get(n) ?? ''}\n`);
          budget -= 60;
          continue;
        } else return;
      }
      try {
        budget -= this.step();
      } catch (e) {
        this.fail(e);
        return;
      }
    }
  }

  private fail(e: unknown): void {
    if (e instanceof BasicError) this.error(e.message);
    else {
      console.error(e);
      this.error('SYSTEM ERROR');
    }
  }

  private ops(line: number): Op[] {
    if (line < 0) return this.direct;
    const num = this.order[line];
    let ops = this.compiled.get(num);
    if (!ops) {
      ops = compileLine(this.program.get(num) ?? '');
      this.compiled.set(num, ops);
    }
    return ops;
  }

  private prepare(): void {
    this.order = [...this.program.keys()].sort((a, b) => a - b);
    this.index.clear();
    this.order.forEach((n, i) => this.index.set(n, i));
    this.data = [];
    this.dataAt.clear();
    for (const n of this.order) {
      const text = this.program.get(n) ?? '';
      if (!text.includes('DATA')) continue;
      let toks: Tok[];
      try {
        toks = tokenize(text);
      } catch {
        continue;
      }
      for (let i = 0; i < toks.length - 1; i++) {
        const t = toks[i];
        const r = toks[i + 1];
        if (t.t === 'kw' && t.v === 'DATA' && r.t === 'raw') {
          if (!this.dataAt.has(n)) this.dataAt.set(n, this.data.length);
          this.data.push(...splitData(r.v));
        }
      }
    }
    this.dataPtr = 0;
  }

  private clearVars(): void {
    this.vars.clear();
    this.arrays.clear();
    this.fors = [];
    this.subs = [];
    this.dataPtr = 0;
  }

  private jump(num: number): void {
    const i = this.index.get(num);
    if (i === undefined) throw new BasicError(`UNDEFINED LINE ${num}`);
    this.line = i;
    this.op = 0;
    this.running = true;
  }

  /** Execute one op; returns its cost in statement-times. */
  private step(): number {
    const ops = this.ops(this.line);
    if (this.op >= ops.length) {
      if (this.line < 0) {
        this.toReady();
        return 1;
      }
      this.line++;
      this.op = 0;
      if (this.line >= this.order.length) {
        this.toReady();
        return 1;
      }
      return 1;
    }
    const op = ops[this.op++];
    const s = this.screen;
    switch (op.k) {
      case 'nop':
        return 1;
      case 'let':
        this.assign(op.target, this.eval(op.e));
        return 1;
      case 'print':
        this.doPrint(op.items);
        return 2;
      case 'jz':
        if (!truthy(this.eval(op.cond))) this.op = op.to;
        return 1;
      case 'jmp':
        this.op = op.to;
        return 0;
      case 'goto':
        this.ensurePrepared();
        this.jump(op.line);
        return 1;
      case 'gosub':
        this.ensurePrepared();
        if (this.subs.length > 200) throw new BasicError('OUT OF MEMORY');
        this.subs.push({ line: this.line, op: this.op });
        this.jump(op.line);
        return 1;
      case 'on': {
        const v = Math.floor(num(this.eval(op.e)));
        if (v < 1 || v > op.lines.length) return 1;
        this.ensurePrepared();
        if (op.sub) this.subs.push({ line: this.line, op: this.op });
        this.jump(op.lines[v - 1]);
        return 1;
      }
      case 'return': {
        const r = this.subs.pop();
        if (!r) throw new BasicError('RETURN WITHOUT GOSUB');
        this.line = r.line;
        this.op = r.op;
        return 1;
      }
      case 'for': {
        const from = num(this.eval(op.from));
        const to = num(this.eval(op.to));
        const step = op.step ? num(this.eval(op.step)) : 1;
        this.vars.set(op.v, from);
        const at = this.fors.findIndex((f) => f.v === op.v);
        if (at >= 0) this.fors.length = at;
        if (this.fors.length > 100) throw new BasicError('OUT OF MEMORY');
        this.fors.push({ v: op.v, to, step, line: this.line, op: this.op });
        return 1;
      }
      case 'next': {
        const names = op.vars.length ? op.vars : [null];
        for (const name of names) {
          let at = this.fors.length - 1;
          if (name !== null) while (at >= 0 && this.fors[at].v !== name) at--;
          if (at < 0) throw new BasicError('NEXT WITHOUT FOR');
          this.fors.length = at + 1;
          const f = this.fors[at];
          const v = num(this.vars.get(f.v) ?? 0) + f.step;
          this.vars.set(f.v, v);
          if (f.step >= 0 ? v <= f.to : v >= f.to) {
            this.line = f.line;
            this.op = f.op;
            return 1;
          }
          this.fors.length = at;
        }
        return 1;
      }
      case 'end':
        this.toReady();
        return 1;
      case 'stop': {
        this.cont = { line: this.line, op: this.op };
        const where = this.line >= 0 ? this.order[this.line] : null;
        s.freshLine();
        s.print(where !== null ? `STOPPED AT ${where}` : 'STOPPED');
        this.toReady();
        return 1;
      }
      case 'dim':
        for (const d of op.decls) {
          if (this.arrays.has(d.name)) throw new BasicError('ALREADY DIMENSIONED');
          const dims = d.dims.map((e) => Math.floor(num(this.eval(e))));
          if (dims.some((x) => x < 0 || x > 9999)) throw new BasicError('BAD SUBSCRIPT');
          const size = dims.reduce((a, b) => a * (b + 1), 1);
          if (size > 20000) throw new BasicError('OUT OF MEMORY');
          this.arrays.set(d.name, { dims, data: new Array(size).fill(d.name.endsWith('$') ? '' : 0) });
        }
        return 2;
      case 'read':
        this.ensurePrepared();
        for (const lv of op.vars) {
          const item = this.data[this.dataPtr++];
          if (!item) throw new BasicError('OUT OF DATA');
          if (lv.name.endsWith('$')) this.assign(lv, item.v);
          else {
            const v = item.quoted ? NaN : parseNumber(item.v);
            if (Number.isNaN(v)) throw new BasicError('TYPE MISMATCH');
            this.assign(lv, v);
          }
        }
        return 1;
      case 'restore': {
        this.ensurePrepared();
        if (op.line === null) this.dataPtr = 0;
        else {
          let p = this.data.length;
          for (const n of this.order) {
            if (n >= op.line && this.dataAt.has(n)) {
              p = this.dataAt.get(n)!;
              break;
            }
          }
          this.dataPtr = p;
        }
        return 1;
      }
      case 'get':
        this.assign(op.target, op.target.name.endsWith('$') ? this.host.getKey() : 0);
        return 1;
      case 'input':
        s.print(op.prompt !== null ? `${op.prompt}? ` : '? ');
        this.block = { kind: 'input', vars: op.vars, got: [] };
        return 1;
      case 'range':
        return this.range(op);
      case 'cmd':
        return this.command(op.name, op.args);
    }
  }

  private prepared = false;
  private ensurePrepared(): void {
    if (this.line >= 0 || this.prepared) return;
    // A GOTO or GOSUB typed at the prompt runs the program from there, keeping its variables.
    this.prepare();
    this.prepared = true;
  }

  private range(op: Extract<Op, { k: 'range' }>): number {
    switch (op.name) {
      case 'RUN': {
        this.host.silence();
        this.clearVars();
        this.prepare();
        this.prepared = true;
        if (!this.order.length) {
          this.toReady();
          return 1;
        }
        if (op.from !== null) this.jump(op.from);
        else {
          this.line = 0;
          this.op = 0;
          this.running = true;
        }
        return 1;
      }
      case 'LIST': {
        const lines = [...this.program.keys()]
          .sort((a, b) => a - b)
          .filter((n) => (op.from === null || n >= op.from) && (op.to === null || n <= op.to));
        this.screen.freshLine();
        this.block = { kind: 'list', lines, at: 0 };
        return 1;
      }
      case 'DELETE': {
        for (const n of [...this.program.keys()]) {
          if ((op.from === null || n >= op.from) && (op.to === null || n <= op.to)) this.program.delete(n);
        }
        this.invalidate();
        return 1;
      }
      case 'EDIT': {
        const n = op.from!;
        const text = this.program.get(n);
        if (text === undefined) throw new BasicError(`UNDEFINED LINE ${n}`);
        this.toReady();
        this.host.edit(`${n} ${text}`);
        return 1;
      }
    }
    return 1;
  }

  private command(name: string, args: Expr[]): number {
    const s = this.screen;
    const n = (i: number) => num(this.eval(args[i]));
    switch (name) {
      case 'CLS':
        s.cls();
        return 8;
      case 'INK':
        s.ink = colour(n(0));
        return 1;
      case 'PAPER':
        s.paper = colour(n(0));
        return 1;
      case 'BORDER':
        s.border = colour(n(0));
        s.version++;
        return 1;
      case 'PLOT':
        s.plot(n(0), n(1));
        return 1;
      case 'DRAW':
        return 1 + Math.floor(s.draw(n(0), n(1)) / 24);
      case 'CIRCLE':
        return 1 + Math.floor(s.circle(n(0), n(1), n(2)) / 24);
      case 'BOX':
        return 1 + Math.floor(s.box(n(0), n(1), n(2), n(3)) / 600);
      case 'FILL':
        return 1 + Math.floor(s.fill(n(0), n(1)) / 400);
      case 'LOCATE':
        s.locate(n(0), n(1));
        return 1;
      case 'SOUND': {
        const voice = Math.floor(n(0));
        if (voice < 0 || voice > 3) throw new BasicError('ILLEGAL QUANTITY');
        // The chip queues a few notes ahead; a program that gets further ahead waits for it.
        if (this.host.backlog(voice) > 0.25) {
          this.op--;
          this.block = { kind: 'sound', voice, max: 0.25 };
          return 1;
        }
        this.host.sound(voice, n(1), Math.max(0, n(2)), args[3] ? Math.max(0, Math.min(15, n(3))) : 12);
        return 1;
      }
      case 'PLAY':
        if (this.host.backlog(-1) > 0.12) {
          this.op--;
          this.block = { kind: 'sound', voice: -1, max: 0.12 };
          return 1;
        }
        this.host.play(args.map((a) => str(this.eval(a))));
        return 2;
      case 'PAUSE': {
        const f = n(0);
        this.block = f <= 0 ? { kind: 'key' } : { kind: 'pause', until: this.host.now() + f / 50 };
        this.lastPause = this.host.now();
        if (f <= 0) this.host.anyKey();
        return 1;
      }
      case 'RANDOMIZE':
        this.seed = args[0] ? Math.floor(n(0)) >>> 0 || 1 : (Math.floor(this.host.now() * 50) * 2654435761) >>> 0 || 1;
        return 1;
      case 'NEW':
        this.program.clear();
        this.clearVars();
        this.invalidate();
        s.reset();
        this.toReady();
        return 1;
      case 'CONT': {
        if (!this.cont) throw new BasicError("CAN'T CONTINUE");
        this.prepare();
        this.prepared = true;
        this.line = this.cont.line;
        this.op = this.cont.op;
        this.cont = null;
        this.running = true;
        return 1;
      }
      case 'SAVE':
      case 'LOAD': {
        const nameArg = str(this.eval(args[0])).trim().toUpperCase().slice(0, 10);
        if (!nameArg) throw new BasicError('ILLEGAL QUANTITY');
        if (name === 'SAVE' && !this.program.size) throw new BasicError('NOTHING TO SAVE');
        this.block = { kind: 'host' };
        this.host.tape(name === 'SAVE' ? 'save' : 'load', nameArg, (err) => {
          if (this.block?.kind !== 'host') return;
          this.block = null;
          if (err) this.error(err);
          else this.toReady();
        });
        return 1;
      }
      case 'CAT': {
        const names = this.host.catalog();
        s.freshLine();
        s.print(names.length ? names.join('\n') + '\n' : 'NO TAPES\n');
        return 4;
      }
      case 'HELP':
        s.freshLine();
        s.print(HELP);
        return 4;
      case 'RENUM': {
        const start = args[0] ? Math.floor(n(0)) : 10;
        const step = args[1] ? Math.floor(n(1)) : 10;
        if (start < 1 || step < 1) throw new BasicError('ILLEGAL QUANTITY');
        this.setProgram(renumber(this.program, start, step));
        return 4;
      }
    }
    throw new BasicError('SYNTAX ERROR');
  }

  private doPrint(items: PrintItem[]): void {
    const s = this.screen;
    let newline = true;
    for (const it of items) {
      newline = true;
      if ('sep' in it) {
        newline = false;
        if (it.sep === ',') {
          const next = (Math.floor(s.col / 10) + 1) * 10;
          if (next >= COLS) s.newline();
          else s.print(' '.repeat(next - s.col));
        }
      } else if ('tab' in it) {
        const t = Math.floor(num(this.eval(it.tab)));
        if (t < s.col) s.newline();
        s.print(' '.repeat(Math.max(0, Math.min(COLS - 1, t) - s.col)));
        newline = false;
      } else if ('spc' in it) {
        s.print(' '.repeat(Math.max(0, Math.min(COLS * ROWS, Math.floor(num(this.eval(it.spc)))))));
        newline = false;
      } else {
        const v = this.eval(it.e);
        s.print(typeof v === 'number' ? fmt(v) : v);
      }
    }
    if (newline) s.newline();
  }

  private assign(lv: LValue, v: Value): void {
    const isStr = lv.name.endsWith('$');
    if (isStr !== (typeof v === 'string')) throw new BasicError('TYPE MISMATCH');
    if (typeof v === 'string' && v.length > 255) throw new BasicError('STRING TOO LONG');
    if (!lv.args) {
      this.vars.set(lv.name, v);
      return;
    }
    const arr = this.array(lv.name, lv.args.length);
    arr.data[this.offset(arr.dims, lv.args)] = v;
  }

  private array(name: string, rank: number): { dims: number[]; data: Value[] } {
    let arr = this.arrays.get(name);
    if (!arr) {
      const dims = new Array(rank).fill(10);
      arr = { dims, data: new Array(11 ** rank).fill(name.endsWith('$') ? '' : 0) };
      this.arrays.set(name, arr);
    }
    if (arr.dims.length !== rank) throw new BasicError('BAD SUBSCRIPT');
    return arr;
  }

  private offset(dims: number[], args: Expr[]): number {
    let o = 0;
    for (let i = 0; i < dims.length; i++) {
      const v = Math.floor(num(this.eval(args[i])));
      if (v < 0 || v > dims[i]) throw new BasicError('BAD SUBSCRIPT');
      o = o * (dims[i] + 1) + v;
    }
    return o;
  }

  private rnd(): number {
    // xorshift32, seeded per machine; RANDOMIZE reseeds.
    let x = this.seed;
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    this.seed = x || 1;
    return (x >>> 0) / 4294967296;
  }

  eval(e: Expr): Value {
    switch (e.k) {
      case 'num':
        return e.v;
      case 'str':
        return e.v;
      case 'var': {
        const v = this.vars.get(e.name);
        if (v !== undefined) return v;
        return e.name.endsWith('$') ? '' : 0;
      }
      case 'idx': {
        const arr = this.array(e.name, e.args.length);
        return arr.data[this.offset(arr.dims, e.args)];
      }
      case 'un': {
        const a = this.eval(e.a);
        if (e.op === '-') return -num(a);
        return ~Math.trunc(num(a));
      }
      case 'bin': {
        const a = this.eval(e.a);
        const b = this.eval(e.b);
        switch (e.op) {
          case '+':
            if (typeof a === 'string' && typeof b === 'string') {
              if (a.length + b.length > 255) throw new BasicError('STRING TOO LONG');
              return a + b;
            }
            return num(a) + num(b);
          case '-':
            return num(a) - num(b);
          case '*':
            return num(a) * num(b);
          case '/': {
            const d = num(b);
            if (d === 0) throw new BasicError('DIVISION BY ZERO');
            return num(a) / d;
          }
          case 'MOD': {
            const d = Math.trunc(num(b));
            if (d === 0) throw new BasicError('DIVISION BY ZERO');
            return Math.trunc(num(a)) % d;
          }
          case '^': {
            const r = Math.pow(num(a), num(b));
            if (!Number.isFinite(r)) throw new BasicError('OVERFLOW');
            return r;
          }
          case 'AND':
            return Math.trunc(num(a)) & Math.trunc(num(b));
          case 'OR':
            return Math.trunc(num(a)) | Math.trunc(num(b));
          default: {
            if (typeof a !== typeof b) throw new BasicError('TYPE MISMATCH');
            const c = a < b ? -1 : a > b ? 1 : 0;
            const r =
              e.op === '='
                ? c === 0
                : e.op === '<>'
                  ? c !== 0
                  : e.op === '<'
                    ? c < 0
                    : e.op === '>'
                      ? c > 0
                      : e.op === '<='
                        ? c <= 0
                        : c >= 0;
            return r ? -1 : 0;
          }
        }
      }
      case 'fn':
        return this.call(e.name, e.args);
    }
  }

  private call(name: string, args: Expr[]): Value {
    const want = (lo: number, hi = lo) => {
      if (args.length < lo || args.length > hi) throw new BasicError('SYNTAX ERROR');
    };
    const n = (i: number) => num(this.eval(args[i]));
    const sv = (i: number) => str(this.eval(args[i]));
    switch (name) {
      case 'PI':
        want(0);
        return Math.PI;
      case 'TIME':
        want(0);
        return Math.floor(this.host.now() * 50);
      case 'INKEY$':
        want(0);
        return this.host.inkey();
      case 'FREE':
        want(0);
        return this.free;
      case 'RND': {
        want(0, 1);
        const r = this.rnd();
        if (!args.length) return r;
        const m = Math.floor(n(0));
        if (m <= 1) return r;
        return 1 + Math.floor(r * m);
      }
      case 'ABS':
        want(1);
        return Math.abs(n(0));
      case 'INT':
        want(1);
        return Math.floor(n(0));
      case 'SGN':
        want(1);
        return Math.sign(n(0));
      case 'SQR': {
        want(1);
        const v = n(0);
        if (v < 0) throw new BasicError('ILLEGAL QUANTITY');
        return Math.sqrt(v);
      }
      case 'SIN':
        want(1);
        return Math.sin(n(0));
      case 'COS':
        want(1);
        return Math.cos(n(0));
      case 'TAN':
        want(1);
        return Math.tan(n(0));
      case 'ATN':
        want(1);
        return Math.atan(n(0));
      case 'LOG': {
        want(1);
        const v = n(0);
        if (v <= 0) throw new BasicError('ILLEGAL QUANTITY');
        return Math.log(v);
      }
      case 'EXP':
        want(1);
        return Math.exp(n(0));
      case 'LEN':
        want(1);
        return sv(0).length;
      case 'LEFT$':
        want(2);
        return sv(0).slice(0, Math.max(0, Math.floor(n(1))));
      case 'RIGHT$': {
        want(2);
        const s = sv(0);
        const k = Math.max(0, Math.floor(n(1)));
        return k ? s.slice(-k) : '';
      }
      case 'MID$': {
        want(2, 3);
        const s = sv(0);
        const start = Math.floor(n(1));
        if (start < 1) throw new BasicError('ILLEGAL QUANTITY');
        const len = args.length > 2 ? Math.max(0, Math.floor(n(2))) : 255;
        return s.slice(start - 1, start - 1 + len);
      }
      case 'CHR$': {
        want(1);
        const c = Math.floor(n(0));
        if (c < 0 || c > 255) throw new BasicError('ILLEGAL QUANTITY');
        return String.fromCharCode(c);
      }
      case 'ASC': {
        want(1);
        const s = sv(0);
        if (!s) throw new BasicError('ILLEGAL QUANTITY');
        return s.charCodeAt(0);
      }
      case 'STR$':
        want(1);
        return fmt(n(0));
      case 'VAL': {
        want(1);
        const m = /^\s*[-+]?(\d+\.?\d*|\.\d+)(E[-+]?\d+)?/i.exec(sv(0));
        return m ? Number(m[0]) : 0;
      }
      case 'POINT':
        want(2);
        return this.screen.point(n(0), n(1));
    }
    throw new BasicError('SYNTAX ERROR');
  }
}

const HELP = `STATEMENTS:
PRINT INPUT LET IF THEN ELSE GOTO
GOSUB RETURN FOR TO STEP NEXT END
STOP REM DIM READ DATA RESTORE ON
GET CLS INK PAPER BORDER LOCATE
PLOT DRAW CIRCLE BOX FILL SOUND
PLAY PAUSE RANDOMIZE
COMMANDS:
LIST RUN NEW EDIT DELETE RENUM CONT
SAVE LOAD CAT
FUNCTIONS:
ABS INT RND SGN SQR SIN COS TAN ATN
LOG EXP LEN LEFT$ RIGHT$ MID$ CHR$
ASC STR$ VAL INKEY$ PI TIME POINT
FREE
`;

function truthy(v: Value): boolean {
  return typeof v === 'string' ? v !== '' : v !== 0;
}

function num(v: Value): number {
  if (typeof v !== 'number') throw new BasicError('TYPE MISMATCH');
  return v;
}

function str(v: Value): string {
  if (typeof v !== 'string') throw new BasicError('TYPE MISMATCH');
  return v;
}

function colour(v: number): number {
  const c = Math.floor(v);
  if (c < 0 || c > 15) throw new BasicError('ILLEGAL QUANTITY');
  return c;
}

function parseNumber(s: string): number {
  const t = s.trim();
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(E[-+]?\d+)?$/i.test(t)) return NaN;
  return Number(t);
}

/** Format a number the way PRINT shows it: nine significant figures, no trailing zeros. */
export function fmt(v: number): string {
  if (!Number.isFinite(v)) return v > 0 ? '1E+38' : '-1E+38';
  if (Number.isInteger(v) && Math.abs(v) < 1e9) return String(v);
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e9 || a < 1e-4)) {
    const [m, ex] = v.toExponential(8).split('e');
    const mant = m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m;
    const e = Number(ex);
    return `${mant}E${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
  }
  let s = v.toPrecision(9);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s.startsWith('0.')) s = s.slice(1);
  else if (s.startsWith('-0.')) s = '-' + s.slice(2);
  return s;
}

function splitData(raw: string): { v: string; quoted: boolean }[] {
  const out: { v: string; quoted: boolean }[] = [];
  let i = 0;
  const n = raw.length;
  for (;;) {
    while (i < n && raw[i] === ' ') i++;
    if (raw[i] === '"') {
      const j = raw.indexOf('"', i + 1);
      const end = j < 0 ? n : j;
      out.push({ v: raw.slice(i + 1, end), quoted: true });
      i = end + 1;
      while (i < n && raw[i] !== ',') i++;
    } else {
      let j = i;
      while (j < n && raw[j] !== ',') j++;
      out.push({ v: raw.slice(i, j).trim(), quoted: false });
      i = j;
    }
    if (i >= n) break;
    i++;
  }
  return out;
}

/** Renumber a program and every line number its statements refer to. */
export function renumber(program: Map<number, string>, start: number, step: number): string {
  const order = [...program.keys()].sort((a, b) => a - b);
  const map = new Map<number, number>();
  order.forEach((n, i) => map.set(n, start + i * step));
  const out: string[] = [];
  for (const n of order) {
    const text = program.get(n) ?? '';
    let toks: Tok[];
    try {
      toks = tokenize(text);
    } catch {
      out.push(`${map.get(n)} ${text}`);
      continue;
    }
    const edits: { s: number; e: number; v: string }[] = [];
    let refs = false;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.t === 'kw' && ['GOTO', 'GOSUB', 'THEN', 'ELSE', 'RESTORE', 'RUN', 'LIST', 'EDIT'].includes(t.v))
        refs = true;
      else if (t.t === 'num' && refs) {
        const m = map.get(t.v);
        if (m !== undefined) edits.push({ s: t.s, e: t.e, v: String(m) });
        if (toks[i + 1]?.t !== 'op' || toks[i + 1].v !== ',') refs = false;
      } else if (!(t.t === 'op' && t.v === ',' && refs)) refs = false;
    }
    let body = text;
    for (const ed of edits.reverse()) body = body.slice(0, ed.s) + ed.v + body.slice(ed.e);
    out.push(`${map.get(n)} ${body}`);
  }
  return out.join('\n');
}
