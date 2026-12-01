// The glass, heard. Every hard knock in the cell rings the lighter piece: a few inharmonic
// partials, like a small glass bar's, high for small pieces and lower for big ones, gone in a
// fraction of a second. A tick of filtered noise marks the strike itself. Nothing plays while
// the glass is still, and glass in oil is cushioned, so it barely sounds at all.

import type { Hit } from './_cell';

// Free-bar modes: the overtones of a small piece of glass are not a harmonic series.
const MODES = [1, 2.76, 5.4, 8.93];
const MODE_GAIN = [1, 0.5, 0.26, 0.12];
/** Master level: a handful of knocks sits well below a typical page's media. */
const LEVEL = 0.24;

export interface Sound {
  play(hits: Hit[], muffled: boolean): void;
  setOn(on: boolean): void;
  wake(): void;
  suspend(): void;
}

export function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let out: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let on = true;
  let budget = 0;
  let last = 0;

  const ensure = () => {
    if (ctx) return ctx;
    const AC = window.AudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 4;
    comp.attack.value = 0.002;
    comp.release.value = 0.12;
    out = ctx.createGain();
    out.gain.value = LEVEL;
    out.connect(comp).connect(ctx.destination);
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.03), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.002));
    return ctx;
  };

  const ring = (h: Hit, muffled: boolean, when: number) => {
    if (!ctx || !out) return;
    const loud = Math.min(1, (h.dv - 1.6) / 26) * (muffled ? 0.18 : 1);
    if (loud <= 0.01) return;
    // Small pieces ring high: pitch goes about as one over size.
    const f0 = Math.min(6800, Math.max(1500, 2900 * Math.pow(1.1 / h.r, 0.85))) * (0.94 + Math.random() * 0.12);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.8, Math.min(0.8, h.x * 0.8));
    const bus = ctx.createGain();
    bus.gain.value = loud * 0.5;
    if (muffled) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      bus.connect(lp).connect(pan).connect(out);
    } else {
      bus.connect(pan).connect(out);
    }
    const decay = (muffled ? 0.05 : 0.2) * Math.pow(h.r, 0.4);
    MODES.forEach((m, i) => {
      const f = f0 * m;
      if (f > 16000) return;
      const osc = ctx!.createOscillator();
      osc.frequency.value = f;
      const g = ctx!.createGain();
      const t = decay / (1 + i * 0.9);
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(MODE_GAIN[i], when + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, when + t * 6);
      osc.connect(g).connect(bus);
      osc.start(when);
      osc.stop(when + t * 6 + 0.02);
    });
    if (noise && !muffled) {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3500;
      const g = ctx.createGain();
      g.gain.value = 0.35;
      src.connect(hp).connect(g).connect(bus);
      src.start(when);
    }
  };

  return {
    play(hits, muffled) {
      if (!on || !ctx || ctx.state !== 'running' || !hits.length) return;
      const now = ctx.currentTime;
      // At most a few dozen strikes a second, however hard the glass is thrown about.
      budget = Math.min(6, budget + (now - last) * 36);
      last = now;
      const loudest = hits.slice().sort((a, b) => b.dv - a.dv);
      for (const h of loudest) {
        if (budget < 1) break;
        budget -= 1;
        ring(h, muffled, now + Math.random() * 0.012);
      }
    },
    setOn(v) {
      on = v;
      if (out && ctx) out.gain.setTargetAtTime(v ? LEVEL : 0, ctx.currentTime, 0.03);
    },
    wake() {
      const c = ensure();
      if (c && c.state !== 'running') void c.resume();
    },
    suspend() {
      if (ctx && ctx.state === 'running') void ctx.suspend();
    },
  };
}
