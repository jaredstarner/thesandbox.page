// Wires every MIDI player strip on the page to one shared synth. Only one song
// plays at a time, and it stops when the page is hidden or left.

import { Player } from './_midi';
import { SONGS } from './_songs';

let ctx: AudioContext | null = null;
let player: Player | null = null;
let current: HTMLElement | null = null;
let frame = 0;

function mark(el: HTMLElement | null, on: boolean): void {
  el?.querySelector('[data-play]')?.setAttribute('aria-pressed', String(on));
  const bar = el?.querySelector<HTMLElement>('.track i');
  if (bar && !on) bar.style.width = '0';
}

function tick(): void {
  if (!player?.playing || !current) return;
  const bar = current.querySelector<HTMLElement>('.track i');
  if (bar) bar.style.width = `${(player.progress * 100).toFixed(1)}%`;
  frame = requestAnimationFrame(tick);
}

export function stopAll(): void {
  player?.stop();
  cancelAnimationFrame(frame);
  mark(current, false);
  current = null;
}

export async function playSong(el: HTMLElement): Promise<void> {
  const song = SONGS[el.dataset.song ?? ''];
  if (!song) return;
  ctx ??= new AudioContext();
  if (ctx.state !== 'running') await ctx.resume();
  player ??= new Player(ctx);
  stopAll();
  player.play(song);
  current = el;
  mark(el, true);
  frame = requestAnimationFrame(tick);
}

for (const el of document.querySelectorAll<HTMLElement>('.ll-midi')) {
  if (el.dataset.wired) continue;
  el.dataset.wired = '1';
  el.querySelector('[data-play]')?.addEventListener('click', () => void playSong(el));
  el.querySelector('[data-stop]')?.addEventListener('click', stopAll);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopAll();
});
window.addEventListener('pagehide', stopAll);
