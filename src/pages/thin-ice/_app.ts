import { makeLake } from './_lake';
import { View, type Camera, type Look } from './_view';

export function start(root: HTMLElement) {
  const view = new View(root.querySelector<HTMLCanvasElement>('[data-view]')!);
  const lake = makeLake(0);
  view.setLake(lake);
  const { start: from, end } = lake;
  const cam: Camera = {
    x: from.x - from.dx * 3.4,
    y: 2.1,
    z: from.z - from.dz * 3.4,
    heading: Math.atan2(end.z - from.z, end.x - from.x),
    pitch: -0.1,
    roll: 0,
    fov: 0.9,
  };
  const a = cam.heading + 0.3;
  const look: Look = {
    time: 0,
    night: 0.12,
    glow: 0,
    lamp: 1,
    sun: [Math.cos(a), Math.sin(a)],
    hole: [0, 0, 0],
    wet: 0,
  };
  const frame = (ms: number) => {
    look.time = ms / 1000;
    view.draw(cam, look, []);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { ice: { cam, look, lake, view } });
}
