// The cassette recorder: the magazine's cover tape on one side, the
// visitor's own recordings (kept in this browser) on the other. Saving and
// loading take the time tape took, with the tones and the striped border.

import type { SoundChip } from './_sound';
import type { Screen } from './_screen';

const KEY = 'type-in:tape:';

export type TapeMode = 'idle' | 'search' | 'leader' | 'data';

export class TapeDeck {
  mode: TapeMode = 'idle';
  private until = 0;
  private phaseEnd = 0;
  private finish: (() => void) | null = null;
  private counter = 0;
  private counterEl: HTMLElement | null;
  private labelEl: HTMLElement | null;

  constructor(
    private root: HTMLElement,
    private chip: SoundChip,
    private screen: Screen,
    private cover: Map<string, string>,
  ) {
    this.counterEl = root.querySelector('[data-counter]');
    this.labelEl = root.querySelector('[data-tape-label]');
    this.showCounter();
  }

  /** Names on the cover tape and on the visitor's own tape. */
  catalog(): string[] {
    const out = ['COVER TAPE 14:', ...[...this.cover.keys()].map((n) => `  ${n}`)];
    const mine = this.saved();
    if (mine.length) out.push('YOUR TAPE:', ...mine.map((n) => `  ${n}`));
    return out;
  }

  saved(): string[] {
    const names: string[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(KEY)) names.push(k.slice(KEY.length));
      }
    } catch {}
    return names.sort();
  }

  private read(name: string): string | null {
    try {
      const v = localStorage.getItem(KEY + name);
      if (v !== null) return v;
    } catch {}
    return this.cover.get(name) ?? null;
  }

  get busy(): boolean {
    return this.mode !== 'idle';
  }

  /** Border stripes for the screen while the tape plays. */
  stripes(now: number): { phase: number; mode: 'leader' | 'data' } | null {
    if (this.mode === 'leader') return { phase: Math.floor(now * 60) % 18, mode: 'leader' };
    if (this.mode === 'data') return { phase: Math.floor(Math.random() * 6), mode: 'data' };
    return null;
  }

  load(name: string, now: number, done: (err?: string, text?: string) => void): void {
    const text = this.read(name);
    this.setLabel(this.cover.has(name) && !this.saved().includes(name) ? 'COVER TAPE 14' : 'MY PROGRAMS');
    this.screen.freshLine();
    this.screen.print('SEARCHING\n');
    this.mode = 'search';
    this.root.dataset.tape = 'play';
    this.until = now + (text === null ? 2.6 : 0.9);
    this.finish = () => {
      if (text === null) {
        this.stop();
        done('TAPE NOT FOUND');
        return;
      }
      this.screen.print(`FOUND ${name}\n`);
      this.play(text, now, () => done(undefined, text));
    };
  }

  save(name: string, text: string, now: number, done: (err?: string) => void): void {
    this.setLabel('MY PROGRAMS');
    this.screen.freshLine();
    this.screen.print(`SAVING ${name}\n`);
    this.root.dataset.tape = 'rec';
    this.play(text, now, () => {
      try {
        localStorage.setItem(KEY + name, text);
      } catch {
        done('TAPE FULL');
        return;
      }
      done();
    });
  }

  private play(text: string, _now: number, then: () => void): void {
    // Tape at 1200 baud would take a minute for a long listing; the leader and a
    // sample of the bytes give the sound of it in a few seconds.
    const all = new TextEncoder().encode(text);
    const want = Math.min(all.length, Math.round(120 * Math.min(4.2, 0.8 + all.length / 450)));
    const bytes = new Uint8Array(want);
    for (let i = 0; i < want; i++) bytes[i] = all[Math.floor((i * all.length) / want)];
    const leader = 1.4;
    const total = this.chip.tape(leader, bytes);
    const start = performance.now() / 1000;
    this.mode = 'leader';
    this.phaseEnd = start + leader;
    this.until = start + total;
    this.finish = () => {
      this.stop();
      then();
    };
  }

  tick(now: number): void {
    if (this.mode === 'idle') return;
    if (this.mode === 'leader' && now >= this.phaseEnd) this.mode = 'data';
    if (this.mode !== 'search') {
      this.counter += 0.035;
      this.showCounter();
    }
    if (now >= this.until && this.finish) {
      const f = this.finish;
      this.finish = null;
      f();
    }
  }

  stop(): void {
    this.chip.stopTape();
    this.mode = 'idle';
    this.finish = null;
    delete this.root.dataset.tape;
  }

  private setLabel(text: string): void {
    if (this.labelEl) this.labelEl.textContent = text;
  }

  private showCounter(): void {
    if (this.counterEl) this.counterEl.textContent = String(Math.floor(this.counter) % 1000).padStart(3, '0');
  }
}
