// /cairn/: the page's entry point. Filled in by the scene, stones, physics, and relay modules.

export function start(root: HTMLElement): void {
  root.dataset.phase = 'look';
}
