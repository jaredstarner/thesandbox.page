// The bench: wires the pattern book, the engine, the dial, and the kiln together.

import { Dial, type Frame } from './_dial';
import { patternById, passesFor } from './_patterns';

const SILVER: [number, number, number] = [0.97, 0.96, 0.93];

export const start = (root: HTMLElement): void => {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.dial')!;
  const dial = Dial.create(canvas);
  if (!dial) {
    root.querySelector<HTMLElement>('.nogl')!.hidden = false;
    return;
  }
  const pattern = patternById(new URLSearchParams(location.search).get('p') ?? 'barleycorn');
  const passes = passesFor(pattern, pattern.settings);
  let lamp: [number, number, number] = [-0.5, 0.45, 0.74];
  const frame = (): Frame => ({
    passes,
    done: passes.map((p) => p.cuts),
    metal: SILVER,
    lamp,
    spin: 0,
    cutter: null,
    loupe: null,
    coats: [],
    follow: 0,
    glassRough: 0.02,
    frit: 0,
    fritColor: [1, 1, 1],
    heat: 0,
    samples: 4,
  });
  const draw = () => {
    dial.resize();
    dial.draw(frame());
  };
  draw();
  new ResizeObserver(draw).observe(canvas);
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left - dial.layout.cx) / (dial.layout.d / 2);
    const y = -(e.clientY - r.top - dial.layout.cy) / (dial.layout.d / 2);
    const len = Math.min(Math.hypot(x, y), 1.4);
    const az = Math.atan2(y, x);
    const el = ((80 - (len / 1.4) * 60) * Math.PI) / 180;
    lamp = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
    draw();
  });
  (window as unknown as { roseDebug: unknown }).roseDebug = {
    setLamp: (l: [number, number, number]) => {
      lamp = l;
      draw();
    },
  };
  root.dataset.ready = 'true';
};
