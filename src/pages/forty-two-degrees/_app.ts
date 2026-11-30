// Wires up the scene and the figures. Figures start when they first near the screen.
import { BandsFigure, ColourFigure, ConeFigure, DropFigure, PileFigure, PolarFigure, SizeFigure } from './_figures';
import { Hero } from './_hero';

const FIGURES: Record<string, (el: HTMLElement) => unknown> = {
  drop: (el) => new DropFigure(el),
  pile: (el) => new PileFigure(el),
  colour: (el) => new ColourFigure(el),
  cone: (el) => new ConeFigure(el),
  bands: (el) => new BandsFigure(el),
  size: (el) => new SizeFigure(el),
  polar: (el) => new PolarFigure(el),
};

export function start(): void {
  const root = document.querySelector<HTMLElement>('.ftd');
  if (!root) return;
  const hero = root.querySelector<HTMLElement>('.hero');
  if (hero) new Hero(hero);
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        const el = e.target as HTMLElement;
        const make = FIGURES[el.dataset.fig ?? ''];
        if (make) make(el);
      }
    },
    { rootMargin: '600px 0px' },
  );
  root.querySelectorAll<HTMLElement>('[data-fig]').forEach((el) => io.observe(el));
}
