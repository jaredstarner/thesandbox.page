// Second contact: wiring for the sky, the globe, and the timeline.

export function start(root: HTMLElement) {
  const sky = root.querySelector<HTMLCanvasElement>('[data-sky]');
  if (!sky || !sky.getContext('webgl2')) {
    root.querySelector<HTMLElement>('[data-nogl]')?.removeAttribute('hidden');
  }
}
