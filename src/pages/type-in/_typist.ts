// Someone at the keyboard with the magazine propped up beside them: about
// eight keys a second, a glance back at the page after every line, the odd
// slip caught at once, and one that only the proofreader catches.

import { KEY_FOR_CHAR, NEIGHBOURS } from './_keys';

export type Action =
  | { kind: 'key'; key: string; delay: number }
  | { kind: 'mark'; line: number; delay: number }
  | { kind: 'until'; test: () => boolean; delay: number };

export interface TypistHooks {
  /** Press a key by name: a character, or Enter, Backspace, Escape. */
  press(key: string): void;
  /** True when the Linnet is at the prompt and waiting for a line. */
  idle(): boolean;
  /** True while the Linnet is running something. */
  busy(): boolean;
  /** The line of the listing being typed, or -1 when done. */
  onLine(line: number): void;
  onDone(finished: boolean): void;
}

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

export class Typist {
  queue: Action[] = [];
  private due = 0;
  speed = 1;
  active = false;
  constructor(private hooks: TypistHooks) {}

  /** Type whole lines, each followed by RETURN, the way a person reads them off the page. */
  plan(lines: string[], opts: { human: boolean; listing: boolean; breakFirst: boolean; after?: string[] }): void {
    const q: Action[] = [];
    const human = opts.human;
    if (opts.breakFirst) {
      q.push({ kind: 'key', key: 'Escape', delay: 400 });
      q.push({ kind: 'until', test: () => this.hooks.idle(), delay: 300 });
    }
    const typeLine = (text: string, slips: boolean, miss: boolean) => {
      const chars = [...text];
      let missed = false;
      for (let i = 0; i < chars.length; i++) {
        const c = chars[i];
        const prev = chars[i - 1] ?? ' ';
        let d = human ? rand(70, 150) : 22;
        if (human && (prev === ' ' || prev === ':' || prev === ',')) d += rand(40, 160);
        if (human && i > 0 && Math.random() < 0.025) d += rand(250, 700);
        const near = NEIGHBOURS.get(c);
        if (human && slips && near && i > 2 && Math.random() < 0.018) {
          // A slip, noticed a key or two later and put right.
          const wrong = near[Math.floor(Math.random() * near.length)];
          q.push({ kind: 'key', key: wrong, delay: d });
          const run = Math.min(chars.length - 1 - i, Math.floor(rand(0, 2.6)));
          for (let k = 1; k <= run; k++) q.push({ kind: 'key', key: chars[i + k], delay: rand(70, 140) });
          for (let k = 0; k <= run; k++)
            q.push({ kind: 'key', key: 'Backspace', delay: k === 0 ? rand(280, 520) : rand(90, 140) });
          q.push({ kind: 'key', key: c, delay: rand(120, 220) });
          continue;
        }
        if (miss && !missed && near && i > chars.length / 2) {
          // A slip that gets past them.
          q.push({ kind: 'key', key: near[0], delay: d });
          missed = true;
          continue;
        }
        q.push({ kind: 'key', key: c, delay: d });
      }
      q.push({ kind: 'key', key: 'Enter', delay: human ? rand(120, 260) : 30 });
      return missed;
    };
    if (opts.listing) {
      q.push({ kind: 'until', test: () => this.hooks.idle(), delay: 100 });
      typeLine('NEW', false, false);
      q.push({ kind: 'until', test: () => this.hooks.idle(), delay: human ? 700 : 60 });
    }
    const missAt = human && lines.length > 8 ? 3 + Math.floor(Math.random() * (lines.length - 5)) : -1;
    lines.forEach((line, i) => {
      if (opts.listing) q.push({ kind: 'mark', line: i, delay: 0 });
      q.push({ kind: 'until', test: () => this.hooks.idle(), delay: 0 });
      const missed = typeLine(line, true, i === missAt);
      if (missed) {
        // The two letters on the screen don't match the magazine: a long look, then the line again.
        q.push({ kind: 'until', test: () => this.hooks.idle(), delay: rand(1500, 2200) });
        typeLine(line, false, false);
      }
      q.push({ kind: 'until', test: () => this.hooks.idle(), delay: human ? rand(450, 1100) : 40 });
    });
    if (opts.listing) q.push({ kind: 'mark', line: -1, delay: 0 });
    for (const a of opts.after ?? []) {
      q.push({ kind: 'until', test: () => this.hooks.idle(), delay: human ? 700 : 200 });
      typeLine(a, false, false);
    }
    this.queue = q;
    this.due = 0;
    this.active = true;
  }

  stop(finished = false): void {
    if (!this.active) return;
    this.queue = [];
    this.active = false;
    this.hooks.onLine(-1);
    this.hooks.onDone(finished);
  }

  tick(now: number): void {
    if (!this.active) return;
    if (!this.due) this.due = now;
    let guard = 0;
    while (this.queue.length && now >= this.due && guard++ < 50) {
      const a = this.queue[0];
      if (a.kind === 'until') {
        if (!a.test()) return;
        this.queue.shift();
        this.due = now + a.delay / this.speed;
        continue;
      }
      if (a.kind === 'mark') {
        this.queue.shift();
        this.hooks.onLine(a.line);
        continue;
      }
      // Keys wait for the prompt, except BREAK, which is for stopping what's running.
      if (a.key !== 'Escape' && !this.hooks.idle()) return;
      this.queue.shift();
      this.hooks.press(a.key);
      const next = this.queue[0];
      this.due = now + (next && next.kind === 'key' ? next.delay : 0) / this.speed;
    }
    if (!this.queue.length) this.stop(true);
  }
}

/** Whether typing a character needs SHIFT on the Linnet. */
export function needsShift(c: string): boolean {
  return KEY_FOR_CHAR.get(c)?.shift ?? false;
}
