// How it's done, for anybody who would rather know.

import type { Side } from './_riffle';
import type { Card, Suit } from './_tricks';

export interface Played {
  story: number;
  royal: Suit;
  shuffle: { left: number; right: number; drops: Side[]; pack: Card[] } | null;
}

export function openNotes(dialog: HTMLDialogElement, played: Played) {
  dialog.textContent = played.royal ? '' : '';
  dialog.showModal();
}
