// A handful of sounds and no background bed: the tannoy's two-note chime before each call, a tick when
// somebody's found, the lifeguard's whistle, and the ice cream van's tune if you tap the van.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let pa: AudioNode | null = null;
let enabled = true;

function audio(): AudioContext | null {
  if (!enabled) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
    master = ctx.createGain();
    master.gain.value = 0.42;
    master.connect(ctx.destination);
    // The tannoy: a band-limited horn with a slap of echo off the promenade.
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 380;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3600;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.17;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    hp.connect(lp);
    lp.connect(master);
    lp.connect(delay);
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(wet);
    wet.connect(master);
    pa = hp;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export function setSound(on: boolean): void {
  enabled = on;
  if (!on && ctx && ctx.state === 'running') void ctx.suspend();
  if (on) audio();
}

export function soundOn(): boolean {
  return enabled;
}

/** Call from a user gesture so later sounds can play. */
export function unlock(): void {
  audio();
}

/** Pause with the page so nothing rings out over another tab. */
export function suspend(): void {
  if (ctx && ctx.state === 'running') void ctx.suspend();
}

export function resume(): void {
  if (enabled && ctx && ctx.state === 'suspended') void ctx.resume();
}

function bell(c: AudioContext, out: AudioNode, f: number, at: number, dur: number, level: number): void {
  const partials: [number, number][] = [
    [1, 1],
    [2.01, 0.32],
    [3.0, 0.12],
    [4.2, 0.05],
  ];
  for (const [m, a] of partials) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f * m;
    const g = c.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level * a, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur / (0.6 + m * 0.4));
    o.connect(g);
    g.connect(out);
    o.start(at);
    o.stop(at + dur + 0.05);
  }
}

/** Bing-bong. */
export function chime(): void {
  const c = audio();
  if (!c || !pa) return;
  const t = c.currentTime + 0.03;
  bell(c, pa, 659.25, t, 1.4, 0.32);
  bell(c, pa, 523.25, t + 0.42, 1.8, 0.32);
}

export function tick(): void {
  const c = audio();
  if (!c || !master) return;
  const t = c.currentTime + 0.01;
  for (const [f, dt] of [
    [784, 0],
    [1175, 0.07],
  ] as const) {
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t + dt);
    g.gain.linearRampToValueAtTime(0.35, t + dt + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.32);
    o.connect(g);
    g.connect(master);
    o.start(t + dt);
    o.stop(t + dt + 0.35);
  }
}

/** Two blasts on a pea whistle: a high tone with the pea rattling it. */
export function whistle(): void {
  const c = audio();
  if (!c || !master) return;
  const t0 = c.currentTime + 0.02;
  for (const [start, len] of [
    [0, 0.32],
    [0.45, 0.6],
  ] as const) {
    const t = t0 + start;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = 2850;
    const trill = c.createOscillator();
    trill.frequency.value = 34;
    const depth = c.createGain();
    depth.gain.value = 140;
    trill.connect(depth);
    depth.connect(o.frequency);
    const am = c.createGain();
    am.gain.value = 0;
    const amDepth = c.createGain();
    amDepth.gain.value = 0.35;
    trill.connect(amDepth);
    amDepth.connect(am.gain);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.13, t + 0.02);
    g.gain.setValueAtTime(0.13, t + len - 0.05);
    g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(am);
    am.connect(g);
    const base = c.createGain();
    base.gain.value = 0.65;
    o.connect(base);
    base.connect(g);
    g.connect(master);
    o.start(t);
    trill.start(t);
    o.stop(t + len + 0.02);
    trill.stop(t + len + 0.02);
  }
}

// "Pop Goes the Weasel", traditional, as an ice cream van's chime box plays it: semitones above G4.
const TUNE: [number, number][] = [
  [0, 1],
  [0, 0.5],
  [2, 1],
  [2, 0.5],
  [4, 0.5],
  [7, 0.5],
  [4, 0.5],
  [0, 1.5],
  [-5, 1],
  [0, 0.5],
  [0, 1],
  [2, 0.5],
  [2, 0.5],
  [4, 1],
  [0, 1.5],
  [0, 1],
  [0, 0.5],
  [2, 1],
  [2, 0.5],
  [4, 0.5],
  [7, 0.5],
  [4, 0.5],
  [0, 1.5],
  [9, 1.5],
  [2, 1],
  [5, 0.5],
  [4, 1.5],
  [0, 1.5],
];

let tunePlaying = false;

export function vanTune(): void {
  const c = audio();
  if (!c || !master || tunePlaying) return;
  tunePlaying = true;
  const beat = 0.26;
  let t = c.currentTime + 0.05;
  const out = c.createGain();
  out.gain.value = 0.5;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2400;
  out.connect(lp);
  lp.connect(master);
  for (const [semi, len] of TUNE) {
    const f = 392 * Math.pow(2, semi / 12) * 2;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    const o2 = c.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f * 2;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + beat * len * 1.6);
    o.connect(g);
    o2.connect(g);
    g.connect(out);
    o.start(t);
    o2.start(t);
    o.stop(t + beat * len * 1.7);
    o2.stop(t + beat * len * 1.7);
    t += beat * len;
  }
  window.setTimeout(() => (tunePlaying = false), (t - c.currentTime) * 1000);
}
