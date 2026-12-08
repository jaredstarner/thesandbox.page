// The census in a worker, so the page keeps moving while thousands of fonts are consulted.

import { Scanner, type ScanInput } from './_scan';

const post = (message: unknown, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

self.onmessage = (event: MessageEvent<ScanInput>) => {
  try {
    const scanner = new Scanner(event.data, new OffscreenCanvas(16, 16));
    const tick = () => {
      for (const m of scanner.step(40)) {
        if (m.type === 'chunk')
          post(m, [...m.levels.map((l) => l.buffer), m.ink.buffer, m.tofu.buffer, m.hashes.buffer]);
        else post(m);
      }
      if (!scanner.done) setTimeout(tick, 0);
    };
    tick();
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
};
