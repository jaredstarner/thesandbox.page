// Why the ice sings: one slider, one curve, and a crack heard from three distances.
import { arrivals, noteName, toneFor } from './_plate';
import type { Sound } from './_sound';

export function explain(dialog: HTMLDialogElement, sound: Sound) {
  const $ = <T extends HTMLElement>(name: string) => dialog.querySelector<T>(`[data-${name}]`)!;
  const canvas = $<HTMLCanvasElement>('curve');
  const slider = $<HTMLInputElement>('cm');
  const ctx = canvas.getContext('2d')!;
  let heard: number | null = null;
  let last = 0;

  const size = (): [number, number] => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `13px ${getComputedStyle(canvas).fontFamily}`;
    return [w, h];
  };
  const INK = '#12262e';
  const left = 46;
  const floor = 26;

  function draw() {
    const [w, h] = size();
    if (!w) return;
    const cm = Number(slider.value);
    const hz = toneFor(cm);
    $('read').textContent = `${cm.toFixed(1)} cm sings ${noteName(hz)}, ${Math.round(hz)} Hz`;
    const right = w - 10;
    const lo = Math.log2(heard ? 60 : 130);
    const hi = Math.log2(heard ? 9000 : 1900);
    const y = (f: number) => 8 + (1 - (Math.log2(f) - lo) / (hi - lo)) * (h - floor - 8);
    ctx.strokeStyle = 'rgb(18 38 46 / 0.18)';
    ctx.fillStyle = 'rgb(18 38 46 / 0.75)';
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const f of heard ? [100, 400, 1600, 6400] : [200, 400, 800, 1600]) {
      ctx.beginPath();
      ctx.moveTo(left, y(f));
      ctx.lineTo(right, y(f));
      ctx.stroke();
      ctx.fillText(String(f), left - 8, y(f));
    }
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';

    if (heard) {
      // What a crack that far off sounds like, pitch against time.
      const path = arrivals(heard, cm, 8500, 70);
      const first = path[0].t;
      const span = path[path.length - 1].t - first;
      const x = (t: number) => left + ((t - first) / span) * (right - left);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      path.forEach((p, i) => (i ? ctx.lineTo(x(p.t), y(p.f)) : ctx.moveTo(x(p.t), y(p.f))));
      ctx.stroke();
      ctx.fillStyle = 'rgb(18 38 46 / 0.75)';
      ctx.textAlign = 'left';
      ctx.fillText('first to arrive', left, h - 6);
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(span * 1000)} ms later`, right, h - 6);
      return;
    }
    const x = (c: number) => left + ((c - 2) / 18) * (right - left);
    ctx.textAlign = 'center';
    for (const c of [5, 10, 15, 20]) ctx.fillText(`${c} cm`, Math.min(x(c), right - 16), h - 6);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let c = 2; c <= 20; c += 0.1) ctx.lineTo(x(c), y(toneFor(c)));
    ctx.stroke();
    ctx.fillStyle = '#d9682b';
    ctx.beginPath();
    ctx.arc(x(cm), y(hz), 8, 0, 7);
    ctx.fill();
  }

  slider.addEventListener('input', () => {
    heard = null;
    draw();
    const now = performance.now();
    if (now - last > 90) {
      last = now;
      sound.wake();
      sound.note(Number(slider.value));
    }
  });
  for (const b of dialog.querySelectorAll<HTMLButtonElement>('[data-from]'))
    b.addEventListener('click', () => {
      heard = Number(b.dataset.from);
      sound.wake();
      sound.crack(heard, Number(slider.value), 0.5, 0);
      draw();
    });
  $('close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    heard = null;
  });
  addEventListener('resize', () => dialog.open && draw());
  return { draw };
}
