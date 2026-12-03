import { BOARD_H, BOARD_W, THICK, fit, type Layout } from './_layout';

function place(root: HTMLElement, l: Layout) {
  const room = root.querySelector<HTMLElement>('[data-room]')!;
  const table = root.querySelector<HTMLElement>('[data-table]')!;
  const frame = root.querySelector<HTMLElement>('[data-frame]')!;
  const top = root.querySelector<HTMLCanvasElement>('[data-top]')!;
  root.style.setProperty('--u', `${l.u}px`);
  root.style.setProperty('--thick', `${THICK * l.u}px`);
  room.style.perspectiveOrigin = `50% ${(l.originY * 100).toFixed(2)}%`;
  Object.assign(table.style, {
    width: `${l.table.w}px`,
    height: `${l.table.h}px`,
    left: `${l.table.x}px`,
    top: `${l.table.y}px`,
    transform: `rotateX(${l.tilt}deg)`,
  });
  const fw = BOARD_W * l.u;
  const fh = BOARD_H * l.u;
  Object.assign(frame.style, {
    width: `${fw}px`,
    height: `${fh}px`,
    left: `${l.frame.cx - fw / 2}px`,
    top: `${l.frame.cy - fh / 2}px`,
    transform: `rotate(${l.frame.turn}deg)`,
  });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  top.width = Math.round(fw * dpr);
  top.height = Math.round(fh * dpr);
  top.style.width = `${fw}px`;
  top.style.height = `${fh}px`;
  const ctx = top.getContext('2d')!;
  ctx.fillStyle = '#d9cdb2';
  ctx.fillRect(0, 0, top.width, top.height);
}

function start(root: HTMLElement) {
  const masthead = root.querySelector<HTMLElement>('.masthead')!;
  const hud = root.querySelector<HTMLElement>('.hud')!;
  const relayout = () => {
    const w = root.clientWidth;
    const h = root.clientHeight;
    const topEdge = masthead.offsetTop + masthead.offsetHeight + 12;
    const bottomEdge = h - hud.offsetTop + 12;
    place(root, fit(w, h, topEdge, bottomEdge));
  };
  relayout();
  new ResizeObserver(relayout).observe(root);
}

const root = document.querySelector<HTMLElement>('[data-ts]');
if (root) start(root);
