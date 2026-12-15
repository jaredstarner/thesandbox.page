// The performer. It looks at whatever is going on, and shuts when it has promised not to look.

const NS = 'http://www.w3.org/2000/svg';
const LASHES = 7;

export class Eye {
  private open = 1;
  private goal = 1;
  private gx = 0;
  private gy = 0;
  private tx = 0;
  private ty = 0;
  private blink = 2600;
  private shutting = 0;
  /** When set, the eye watches this instead of the pointer. */
  private fixed: { x: number; y: number } | null = null;
  private readonly lid: SVGPathElement;
  private readonly white: SVGPathElement;
  private readonly clip: SVGPathElement;
  private readonly iris: SVGGElement;
  private readonly lashes: SVGLineElement[] = [];
  private drawn = '';

  constructor(private readonly svg: SVGSVGElement) {
    const make = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      return el;
    };
    const clip = make('clipPath', { id: 'sleeve-eye' });
    this.clip = make('path', {});
    clip.append(this.clip);
    this.white = make('path', { class: 'white' });
    const inside = make('g', { 'clip-path': 'url(#sleeve-eye)' });
    this.iris = make('g', {});
    this.iris.append(
      make('circle', { r: 16.5, class: 'iris' }),
      make('circle', { r: 8, class: 'pupil' }),
      make('circle', { cx: -5, cy: -6, r: 3.2, class: 'spark' }),
    );
    inside.append(this.iris);
    this.lid = make('path', { class: 'lid' });
    svg.append(clip, this.white, inside);
    for (let i = 0; i < LASHES; i++) {
      const l = make('line', { class: 'lash' });
      this.lashes.push(l);
      svg.append(l);
    }
    svg.append(this.lid);
    addEventListener(
      'pointermove',
      (e) => {
        if (!this.fixed) this.aim(e.clientX, e.clientY);
      },
      { passive: true },
    );
    this.draw();
  }

  private aim(x: number, y: number) {
    const b = this.svg.getBoundingClientRect();
    const dx = x - (b.left + b.width / 2);
    const dy = y - (b.top + b.height / 2);
    const d = Math.hypot(dx, dy) || 1;
    const reach = Math.min(1, d / 260);
    this.tx = (dx / d) * reach;
    this.ty = (dy / d) * reach;
  }

  shut() {
    this.goal = 0;
  }

  wake() {
    this.goal = 1;
    this.blink = 2400;
  }

  get isShut() {
    return this.goal === 0;
  }

  /** Look at a point on the page, or go back to watching the pointer. */
  watch(at: { x: number; y: number } | null) {
    this.fixed = at;
    if (at) this.aim(at.x, at.y);
  }

  step(dt: number) {
    this.blink -= dt;
    if (this.goal === 1 && this.blink < 0) {
      this.shutting = 130;
      this.blink = 2600 + Math.random() * 4200;
    }
    this.shutting -= dt;
    const want = this.shutting > 0 ? 0 : this.goal;
    this.open += (want - this.open) * Math.min(1, dt / (want ? 70 : 45));
    const k = Math.min(1, dt / 90);
    this.gx += (this.tx - this.gx) * k;
    this.gy += (this.ty - this.gy) * k;
    this.draw();
  }

  private draw() {
    const t = Math.abs(this.open) < 0.004 ? 0 : this.open > 0.996 ? 1 : this.open;
    const key = `${t.toFixed(3)} ${this.gx.toFixed(2)} ${this.gy.toFixed(2)}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const up = 32 + (-50 - 32) * t;
    const almond = `M-47 0 Q0 ${up.toFixed(2)} 47 0 Q0 32 -47 0 Z`;
    this.white.setAttribute('d', almond);
    this.clip.setAttribute('d', almond);
    this.lid.setAttribute('d', `M-47 0 Q0 ${up.toFixed(2)} 47 0`);
    this.iris.setAttribute('transform', `translate(${(this.gx * 17).toFixed(2)} ${(this.gy * 7 - 4).toFixed(2)})`);
    this.lashes.forEach((l, i) => {
      const u = (i + 0.5) / LASHES;
      const x = -47 + 94 * u;
      const y = 2 * u * (1 - u) * up;
      const a = ((i - 3) / 3) * 0.95;
      const len = (14 - Math.abs(i - 3) * 0.8) * (1 - 2 * t);
      l.setAttribute('x1', x.toFixed(2));
      l.setAttribute('y1', y.toFixed(2));
      l.setAttribute('x2', (x + Math.sin(a) * Math.abs(len)).toFixed(2));
      l.setAttribute('y2', (y + Math.cos(a) * len).toFixed(2));
    });
  }
}
