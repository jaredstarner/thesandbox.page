import { BOARD_H, BOARD_W, MARGIN, THICK, fit, type Layout } from './_layout';
import { outline, paintBoard, wallTexture } from './_paint';

const q = <T extends Element>(root: Element, sel: string) => root.querySelector<T>(sel)!;

/** Builds the box's walls along every edge of the outline, facing out. */
function buildWalls(root: HTMLElement, l: Layout) {
  const walls = q<HTMLElement>(root, '[data-walls]');
  walls.replaceChildren();
  const u = l.u;
  const tex = wallTexture(u * Math.min(2, window.devicePixelRatio || 1), THICK);
  const pts = outline();
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    // Outward normal, and how squarely it faces the lamp.
    const ox = uy;
    const oy = -ux;
    const facing = Math.max(0, -(ox * l.light.x + oy * l.light.y));
    const dark = 0.62 - facing * 0.42;
    const wall = document.createElement('div');
    wall.className = 'wall';
    Object.assign(wall.style, {
      width: `${len * u}px`,
      height: `${THICK * u}px`,
      backgroundImage: `linear-gradient(rgba(8, 5, 3, ${dark}), rgba(4, 2, 1, ${Math.min(0.92, dark + 0.25)})), url(${tex})`,
      backgroundSize: `auto, ${u}px ${THICK * u}px`,
      transform: `matrix3d(${-ux}, ${-uy}, 0, 0, 0, 0, -1, 0, ${ox}, ${oy}, 0, 0, ${bx * u}, ${by * u}, ${THICK * u}, 1)`,
    });
    walls.append(wall);
  }
}

/** Soft shadows on the table under the two blocks and the bridge. */
function buildShadow(root: HTMLElement, l: Layout) {
  const shadow = q<HTMLElement>(root, '.board-shadow');
  shadow.replaceChildren();
  const M = MARGIN;
  const rects = [
    [0, 0, 4 + 2 * M, 3 + 2 * M],
    [4 + 2 * M, 1, 6, 2 + 2 * M],
    [6, 0, 8 + 2 * M, 3 + 2 * M],
  ];
  const off = 0.16 * l.u;
  for (const [x0, y0, x1, y1] of rects) {
    const s = document.createElement('i');
    Object.assign(s.style, {
      left: `${x0 * l.u}px`,
      top: `${y0 * l.u}px`,
      width: `${(x1 - x0) * l.u}px`,
      height: `${(y1 - y0) * l.u}px`,
      transform: `translate(${l.light.x * off}px, ${l.light.y * off}px)`,
    });
    shadow.append(s);
  }
}

function place(root: HTMLElement, l: Layout) {
  const room = q<HTMLElement>(root, '[data-room]');
  const table = q<HTMLElement>(root, '[data-table]');
  const frame = q<HTMLElement>(root, '[data-frame]');
  const top = q<HTMLCanvasElement>(root, '[data-top]');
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
  paintBoard(top, l.light);
  buildWalls(root, l);
  buildShadow(root, l);
}

function start(root: HTMLElement) {
  const masthead = q<HTMLElement>(root, '.masthead');
  const hud = q<HTMLElement>(root, '.hud');
  let last = '';
  const relayout = () => {
    const w = root.clientWidth;
    const h = root.clientHeight;
    const topEdge = masthead.offsetTop + masthead.offsetHeight + 12;
    const bottomEdge = h - hud.offsetTop + 12;
    const key = `${w}x${h}`;
    if (key === last) return;
    last = key;
    place(root, fit(w, h, topEdge, bottomEdge));
  };
  relayout();
  new ResizeObserver(relayout).observe(root);
  root.dataset.phase = 'ready';
}

const root = document.querySelector<HTMLElement>('[data-ts]');
if (root) start(root);
