// Blackout: sets the day's paper and hands over the marker.

import { type Edition, frontPageDate, loadEdition } from './_edition';
import { FALLBACK } from './_fallback';
import { longDate, setPaper } from './_set';

const $ = <T extends Element>(root: ParentNode, sel: string) => root.querySelector<T>(sel);

export function start(root: HTMLElement) {
  const sheet = $<HTMLElement>(root, '[data-sheet]');
  const credits = $<HTMLElement>(root, '[data-credits]');
  const dateEl = $<HTMLElement>(root, '[data-date]');
  const sourceEl = $<HTMLElement>(root, '[data-source]');
  const editionEl = $<HTMLElement>(root, '[data-edition]');
  if (!sheet || !credits || !dateEl || !sourceEl || !editionEl) return;

  const print = (ed: Edition, label: string, note?: string) => {
    setPaper(sheet, ed, credits);
    dateEl.textContent = longDate(ed.date);
    editionEl.textContent = label;
    sourceEl.textContent = note ?? 'Set from the front page of the English Wikipedia';
    root.dataset.state = 'marking';
  };

  const today = frontPageDate();
  loadEdition(today)
    .then((ed) => print(ed, 'Late edition'))
    .catch(() =>
      print(FALLBACK, 'From the files', "Wikipedia couldn't be reached, so this is an earlier front page"),
    );
}
