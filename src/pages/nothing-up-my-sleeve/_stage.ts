// What the performer says and what the visitor can do about it: the patter, the buttons, and places on the table.

import type { Table } from './_table';

export interface Choice {
  text: string;
  main?: boolean;
  off?: boolean;
}

export interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  /** Outline a whole card instead of marking a gap. */
  whole?: boolean;
}

export class Stage {
  private keyboard = false;
  private readonly sayEl: HTMLElement;
  private readonly smallEl: HTMLElement;
  readonly act: HTMLElement;

  constructor(
    root: HTMLElement,
    private readonly table: Table,
  ) {
    this.sayEl = root.querySelector('.say')!;
    this.smallEl = root.querySelector('.small')!;
    this.act = root.querySelector('.act')!;
    addEventListener('keydown', () => (this.keyboard = true), true);
    addEventListener('pointerdown', () => (this.keyboard = false), true);
  }

  say(text: string, small: string | Node = '') {
    this.sayEl.replaceChildren(
      ...text.split(' ').flatMap((word, i) => {
        const s = document.createElement('span');
        s.textContent = word;
        s.style.setProperty('--i', String(i));
        return i ? [' ', s] : [s];
      }),
    );
    this.small(small);
  }

  small(text: string | Node) {
    this.smallEl.replaceChildren(text);
  }

  hush() {
    this.sayEl.replaceChildren();
    this.smallEl.replaceChildren();
  }

  button(c: Choice, press: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c.text;
    b.disabled = !!c.off;
    if (c.main) b.className = 'main';
    b.addEventListener('click', press);
    return b;
  }

  /** Show controls, and hand back a function that clears them. */
  show(...els: HTMLElement[]): () => void {
    this.act.replaceChildren(...els);
    if (this.keyboard) (els.find((e) => e.classList.contains('main')) ?? els[0])?.focus({ preventScroll: true });
    return () => {
      if (els[0]?.parentElement === this.act) this.act.replaceChildren();
    };
  }

  /** Wait for a button. A bare string is the main choice when it comes first. */
  ask(...choices: (Choice | string)[]): Promise<number> {
    return this.table.until<number>((go) =>
      this.show(
        ...choices.map((c, i) => this.button(typeof c === 'string' ? { text: c, main: i === 0 } : c, () => go(i))),
      ),
    );
  }

  /** Lay real buttons over places on the table. `plan` runs again when the window changes size. */
  lay(plan: () => Place[], press: (i: number) => void): () => void {
    const els = plan().map((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = p.whole ? 'slot whole' : 'slot';
      b.setAttribute('aria-label', p.label);
      b.addEventListener('click', () => press(i));
      return b;
    });
    const set = () =>
      plan().forEach((p, i) => {
        const s = els[i].style;
        s.left = `${this.table.w / 2 + p.x - p.w / 2}px`;
        s.top = `${this.table.h / 2 + p.y - p.h / 2}px`;
        s.width = `${p.w}px`;
        s.height = `${p.h}px`;
      });
    set();
    this.table.felt.append(...els);
    this.table.resized.add(set);
    if (this.keyboard) els[0]?.focus({ preventScroll: true });
    return () => {
      this.table.resized.delete(set);
      for (const e of els) e.remove();
    };
  }

  /** Wait for one of several places on the table to be chosen. */
  pick(plan: () => Place[]): Promise<number> {
    return this.table.until<number>((go) => this.lay(plan, go));
  }

  /** Something written on the cloth. */
  mark(el: HTMLElement, at: () => { x: number; y: number }): () => void {
    const set = () => {
      const p = at();
      el.style.left = `${this.table.w / 2 + p.x}px`;
      el.style.top = `${this.table.h / 2 + p.y}px`;
    };
    el.classList.add('mark');
    set();
    this.table.felt.append(el);
    this.table.resized.add(set);
    return () => {
      this.table.resized.delete(set);
      el.remove();
    };
  }
}
