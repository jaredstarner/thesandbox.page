// Wires up the scene and the figures.
import { Hero } from './_hero';

export function start(): void {
  const root = document.querySelector<HTMLElement>('.ftd');
  if (!root) return;
  const hero = root.querySelector<HTMLElement>('.hero');
  if (hero) new Hero(hero);
}
