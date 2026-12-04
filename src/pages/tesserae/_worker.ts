// Tesserae: the layout runs here, off the page's thread.

import { lay, type LayRequest, type Laid } from './_lay';

type Message = LayRequest & { job: number };
type Reply =
  | { job: number; type: 'stage'; label: string }
  | { job: number; type: 'done'; laid: Laid; ms: number }
  | { job: number; type: 'error'; message: string };

const post = (reply: Reply, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: Reply, t: Transferable[]): void }).postMessage(reply, transfer);

self.onmessage = (event: MessageEvent<Message>) => {
  const req = event.data;
  const t0 = performance.now();
  try {
    const laid = lay(req, (label) => post({ job: req.job, type: 'stage', label }));
    post({ job: req.job, type: 'done', laid, ms: performance.now() - t0 }, [
      laid.poly.buffer,
      laid.sides.buffer,
      laid.centre.buffer,
      laid.size.buffer,
      laid.swatch.buffer,
      laid.jitter.buffer,
      laid.rand.buffer,
      laid.phase.buffer,
      laid.sinopia.buffer,
    ]);
  } catch (err) {
    post({ job: req.job, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
