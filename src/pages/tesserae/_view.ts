// What both renderers are given.

import type { Laid } from './_lay';

export interface Mosaic {
  laid: Laid;
  /** Seconds after laying begins at which each tessera is pressed in. */
  born: Float32Array;
}

export interface Look {
  /** Linear RGB per tessera. */
  colour: Float32Array;
  /** Material per tessera: 0 stone, 1 glass, 2 gold. */
  material: Float32Array;
}

export interface DrawState {
  /** Seconds since laying began. */
  time: number;
  /** The lamp, in panel pixels; z is its height above the surface. */
  lamp: [number, number, number];
  /** Panel pixels to CSS pixels: css = panel * scale + (tx, ty). */
  scale: number;
  tx: number;
  ty: number;
  /** How much of the design on the setting bed still shows, 0 to 1. */
  sinopia: number;
}

export interface Renderer {
  readonly kind: 'gl' | 'flat';
  resize(cssW: number, cssH: number, dpr: number): void;
  setMosaic(m: Mosaic, look: Look): void;
  setLook(look: Look): void;
  draw(s: DrawState): void;
  /** The whole panel as a PNG, lit as it is now. */
  snapshot(s: DrawState, width: number): Promise<Blob | null>;
}
