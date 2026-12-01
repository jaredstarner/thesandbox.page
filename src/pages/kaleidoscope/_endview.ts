// The end view: the tube seen end on, with its mirrors, the blackened side, and the eye. With
// two mirrors, the loose one has a handle to drag, and ticks mark the angles where the seams
// close (180° over a whole number).

import { DETENTS, type Settings, type Tube } from './_mirrors';

const NS = 'http://www.w3.org/2000/svg';

export interface Endview {
  draw(tube: Tube, s: Settings): void;
}

export function createEndview(svg: SVGSVGElement, onAngle: (deg: number) => void): Endview {
  const aperture = svg.querySelector<SVGPolygonElement>('[data-ev-aperture]')!;
  const sidesG = svg.querySelector<SVGGElement>('[data-ev-sides]')!;
  const eye = svg.querySelector<SVGCircleElement>('[data-ev-eye]')!;
  const handle = svg.querySelector<SVGGElement>('[data-ev-handle]')!;
  const caption = svg.parentElement?.querySelector<HTMLElement>('[data-ev-caption]') ?? null;

  const ticks = document.createElementNS(NS, 'g');
  svg.insertBefore(ticks, aperture);
  for (const d of DETENTS) {
    // The loose mirror sits at -90° + angle/2 in the tube's frame; SVG's y runs downward.
    const a = ((-90 + d / 2) * Math.PI) / 180;
    const l = document.createElementNS(NS, 'line');
    l.setAttribute('class', 'detent');
    l.setAttribute('x1', String(Math.cos(a) * 1.02));
    l.setAttribute('y1', String(-Math.sin(a) * 1.02));
    l.setAttribute('x2', String(Math.cos(a) * 1.1));
    l.setAttribute('y2', String(-Math.sin(a) * 1.1));
    ticks.appendChild(l);
  }

  let dragging = false;
  const angleAt = (e: PointerEvent): number => {
    const r = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const x = vb.x + ((e.clientX - r.left) / r.width) * vb.width;
    const y = -(vb.y + ((e.clientY - r.top) / r.height) * vb.height);
    const phi = (Math.atan2(y, x) * 180) / Math.PI;
    // Measured from straight down, the handle is at half the angle.
    let off = phi + 90;
    if (off > 180) off -= 360;
    return Math.max(12, Math.min(90, off * 2));
  };
  handle.addEventListener('pointerdown', (e) => {
    dragging = true;
    handle.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  handle.addEventListener('pointermove', (e) => {
    if (dragging) onAngle(angleAt(e));
  });
  const end = () => {
    dragging = false;
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);

  return {
    draw(tube, s) {
      const pts = tube.sides.map((sd) => sd.a);
      aperture.setAttribute('points', pts.map((p) => `${p[0].toFixed(4)},${(-p[1]).toFixed(4)}`).join(' '));
      sidesG.replaceChildren(
        ...tube.sides.map((sd) => {
          const l = document.createElementNS(NS, 'line');
          l.setAttribute('class', sd.mirror ? 'mirror' : 'blind');
          l.setAttribute('x1', sd.a[0].toFixed(4));
          l.setAttribute('y1', (-sd.a[1]).toFixed(4));
          l.setAttribute('x2', sd.b[0].toFixed(4));
          l.setAttribute('y2', (-sd.b[1]).toFixed(4));
          return l;
        }),
      );
      eye.setAttribute('cx', tube.eye[0].toFixed(4));
      eye.setAttribute('cy', (-tube.eye[1]).toFixed(4));
      const two = s.system === 'two';
      handle.style.display = two ? '' : 'none';
      ticks.style.display = two ? '' : 'none';
      if (two) {
        const a = ((-90 + s.angle / 2) * Math.PI) / 180;
        handle.setAttribute(
          'transform',
          `translate(${(Math.cos(a) * 0.97).toFixed(4)} ${(-Math.sin(a) * 0.97).toFixed(4)})`,
        );
      }
      if (caption) {
        caption.textContent =
          s.system === 'two'
            ? 'End of the tube. Drag the loose mirror; the ticks mark where the seams meet.'
            : s.system === 'taper'
              ? 'End of the tube. The three mirrors lean in as they run toward the cell.'
              : 'End of the tube, with the mirrors and the eye.';
      }
    },
  };
}
