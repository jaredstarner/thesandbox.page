// The synthesizer: renders the whole score into one stereo buffer ahead of
// time with an OfflineAudioContext, the way a demo precalculates its music.
// Playing a finished buffer keeps the picture locked to the sound and lets the
// timeline seek anywhere.

import { arrangement, BEAT, SONG_LENGTH, STEP, type Note } from './_song';

const RATE = 44100;

export type Stem = 'pad' | 'arp' | 'bass' | 'kick' | 'clap' | 'hat' | 'fx' | 'bell' | 'lead' | 'drone';

export interface RenderOptions {
  /** Render only these stems (for balancing); default all. */
  only?: Stem[];
  onProgress?: (fraction: number) => void;
}

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

function makeNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = buf.getChannelData(0);
  let s = 22222;
  for (let i = 0; i < d.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    d[i] = (s / 0x7fffffff) * 2 - 1;
  }
  return buf;
}

/** A hall: decaying stereo noise, darkened as it decays the way air absorbs highs. */
function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const n = Math.floor(seconds * ctx.sampleRate);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let s = c ? 98765 : 13579;
    let lp = 0;
    for (let i = 0; i < n; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const white = (s / 0x7fffffff) * 2 - 1;
      const x = i / n;
      // The one-pole low-pass closes as the tail goes on.
      const k = 0.65 - 0.55 * x;
      lp += k * (white - lp);
      const pre = Math.min(1, i / (0.012 * ctx.sampleRate));
      d[i] = lp * pre * Math.pow(1 - x, 2.2) * Math.exp(-x * 3.2);
    }
  }
  return buf;
}

export async function renderSong(opts: RenderOptions = {}): Promise<AudioBuffer> {
  const length = Math.ceil(SONG_LENGTH * RATE);
  const ctx = new OfflineAudioContext(2, length, RATE);
  const want = (s: Stem) => !opts.only || opts.only.includes(s);
  const a = arrangement();
  const noise = makeNoise(ctx, 2);

  // Nodes are made just ahead of the render, a second at a time, so the graph
  // only ever holds the notes that are sounding.
  const queue: { t: number; fn: () => void }[] = [];
  const later = (t: number, fn: () => void) => queue.push({ t, fn });

  // Mix bus -----------------------------------------------------------------
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 8;
  comp.ratio.value = 3;
  comp.attack.value = 0.008;
  comp.release.value = 0.22;
  const master = ctx.createGain();
  master.gain.value = 0.6;
  // A gentle tanh clipper after the compressor catches the transients it lets
  // through. The input is halved so the curve covers twice full scale, and the
  // curve doubles it back, so quiet passages pass at unity gain.
  const pre = ctx.createGain();
  pre.gain.value = 0.5;
  const clip = ctx.createWaveShaper();
  const curve = new Float32Array(2048);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / (curve.length - 1)) * 2 - 1) * 2);
  clip.curve = curve;
  clip.oversample = '2x';
  master.connect(comp).connect(pre).connect(clip).connect(ctx.destination);

  const verb = ctx.createConvolver();
  verb.buffer = makeImpulse(ctx, 3.4);
  const verbReturn = ctx.createGain();
  verbReturn.gain.value = 0.42;
  verb.connect(verbReturn).connect(master);

  // Ping-pong delay at a dotted eighth.
  const dIn = ctx.createGain();
  const dL = ctx.createDelay(2);
  const dR = ctx.createDelay(2);
  dL.delayTime.value = BEAT * 0.75;
  dR.delayTime.value = BEAT * 0.75;
  const fb = ctx.createGain();
  fb.gain.value = 0.38;
  const dTone = ctx.createBiquadFilter();
  dTone.type = 'lowpass';
  dTone.frequency.value = 3200;
  const merge = ctx.createChannelMerger(2);
  const dOut = ctx.createGain();
  dOut.gain.value = 0.3;
  dIn.connect(dL);
  dL.connect(dTone).connect(dR);
  dR.connect(fb).connect(dL);
  dL.connect(merge, 0, 0);
  dR.connect(merge, 0, 1);
  merge.connect(dOut).connect(master);
  dOut.connect(verb);

  // The duck bus pumps under every kick, the way a side-chained compressor would.
  const duck = ctx.createGain();
  duck.connect(master);
  duck.gain.setValueAtTime(1, 0);
  for (const k of a.kicks) {
    duck.gain.setValueAtTime(1, k.t);
    duck.gain.linearRampToValueAtTime(1 - 0.45 * k.vel, k.t + 0.012);
    duck.gain.setTargetAtTime(1, k.t + 0.03, 0.09);
  }

  const send = (node: AudioNode, dry: AudioNode, verbAmt: number, delayAmt = 0) => {
    node.connect(dry);
    if (verbAmt > 0) {
      const g = ctx.createGain();
      g.gain.value = verbAmt;
      node.connect(g).connect(verb);
    }
    if (delayAmt > 0) {
      const g = ctx.createGain();
      g.gain.value = delayAmt;
      node.connect(g).connect(dIn);
    }
  };

  const noiseSource = (t: number, dur: number) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const offset = (t * 7.31) % 1.5;
    src.start(t, offset, dur + 0.05);
    return src;
  };

  // Pads --------------------------------------------------------------------
  if (want('pad')) {
    const padBus = ctx.createGain();
    padBus.gain.value = 0.07;
    send(padBus, duck, 0.55);
    for (const ch of a.pads)
      later(ch.t, () => {
        const end = ch.t + ch.dur;
        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.Q.value = 0.9;
        filt.frequency.setValueAtTime(ch.cut0, ch.t);
        filt.frequency.linearRampToValueAtTime(ch.cut1, end);
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.13;
        const lfoAmt = ctx.createGain();
        lfoAmt.gain.value = Math.min(ch.cut0, ch.cut1) * 0.18;
        lfo.connect(lfoAmt).connect(filt.frequency);
        lfo.start(ch.t);
        lfo.stop(end + 1.6);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, ch.t);
        env.gain.linearRampToValueAtTime(ch.vel, ch.t + 0.7);
        env.gain.setValueAtTime(ch.vel, end);
        env.gain.linearRampToValueAtTime(0, end + 1.5);
        filt.connect(env).connect(padBus);
        ch.notes.forEach((m, i) => {
          for (const side of [-1, 1]) {
            const osc = ctx.createOscillator();
            osc.type = 'sawtooth';
            osc.frequency.value = hz(m);
            osc.detune.value = side * (6 + i * 1.3);
            const pan = ctx.createStereoPanner();
            pan.pan.value = side * (0.35 + 0.1 * i);
            osc.connect(pan).connect(filt);
            osc.start(ch.t);
            osc.stop(end + 1.6);
          }
        });
      });
  }

  // Drone under the opening ----------------------------------------------------
  if (want('drone'))
    later(a.drone.t, () => {
      const g = ctx.createGain();
      const { t, dur } = a.drone;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.075, t + 5);
      g.gain.setValueAtTime(0.075, t + dur - 3);
      g.gain.linearRampToValueAtTime(0, t + dur);
      g.connect(master);
      for (const [m, amp] of [
        [29, 1],
        [41, 0.45],
        [48, 0.12],
      ]) {
        const o = ctx.createOscillator();
        o.frequency.value = hz(m);
        const og = ctx.createGain();
        og.gain.value = amp;
        o.connect(og).connect(g);
        o.start(t);
        o.stop(t + dur + 0.1);
      }
    });

  // Arpeggio ------------------------------------------------------------------
  if (want('arp')) {
    const arpBus = ctx.createGain();
    arpBus.gain.value = 0.55;
    send(arpBus, duck, 0.3, 0.55);
    a.arp.forEach((n, i) =>
      later(n.t, () => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = hz(n.midi);
        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.Q.value = 5;
        // The arp opens up through the engine and the climax.
        const bar = n.t / (BEAT * 4);
        const base = bar < 8 ? 700 : bar < 16 ? 1100 : bar < 32 ? 1500 + (bar - 16) * 60 : bar < 56 ? 2600 : 1400;
        filt.frequency.setValueAtTime(base * 3.2, n.t);
        filt.frequency.exponentialRampToValueAtTime(base * 0.6, n.t + 0.16);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, n.t);
        env.gain.linearRampToValueAtTime(n.vel, n.t + 0.004);
        env.gain.exponentialRampToValueAtTime(0.001, n.t + 0.22);
        const pan = ctx.createStereoPanner();
        pan.pan.value = i % 2 ? 0.28 : -0.28;
        osc.connect(filt).connect(env).connect(pan).connect(arpBus);
        osc.start(n.t);
        osc.stop(n.t + 0.25);
      }),
    );
  }

  // Bass ----------------------------------------------------------------------
  if (want('bass')) {
    const bassBus = ctx.createGain();
    bassBus.gain.value = 0.3;
    bassBus.connect(duck);
    for (const n of a.bass)
      later(n.t, () => {
        const f = hz(n.midi);
        const saw = ctx.createOscillator();
        saw.type = 'sawtooth';
        saw.frequency.value = f;
        const sub = ctx.createOscillator();
        sub.frequency.value = f / 2;
        const subG = ctx.createGain();
        subG.gain.value = 0.8;
        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.Q.value = 3;
        filt.frequency.setValueAtTime(160, n.t);
        filt.frequency.linearRampToValueAtTime(900 * n.vel, n.t + 0.012);
        filt.frequency.exponentialRampToValueAtTime(200, n.t + 0.16);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, n.t);
        env.gain.linearRampToValueAtTime(n.vel, n.t + 0.006);
        env.gain.setValueAtTime(n.vel * 0.85, n.t + n.dur);
        env.gain.linearRampToValueAtTime(0, n.t + n.dur + 0.05);
        saw.connect(filt);
        sub.connect(subG).connect(filt);
        filt.connect(env).connect(bassBus);
        saw.start(n.t);
        sub.start(n.t);
        saw.stop(n.t + n.dur + 0.08);
        sub.stop(n.t + n.dur + 0.08);
      });
  }

  // Drums ---------------------------------------------------------------------
  if (want('kick')) {
    const kickBus = ctx.createGain();
    kickBus.gain.value = 0.9;
    kickBus.connect(master);
    for (const k of a.kicks)
      later(k.t, () => {
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(150, k.t);
        o.frequency.exponentialRampToValueAtTime(46, k.t + 0.09);
        o.frequency.exponentialRampToValueAtTime(38, k.t + 0.4);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, k.t);
        g.gain.linearRampToValueAtTime(k.vel, k.t + 0.002);
        g.gain.setValueAtTime(k.vel, k.t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, k.t + 0.42);
        o.connect(g).connect(kickBus);
        o.start(k.t);
        o.stop(k.t + 0.45);
        // A short click for the beater.
        const c = noiseSource(k.t, 0.01);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2500;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.18 * k.vel, k.t);
        cg.gain.exponentialRampToValueAtTime(0.001, k.t + 0.008);
        c.connect(hp).connect(cg).connect(kickBus);
      });
  }

  if (want('clap')) {
    const clapBus = ctx.createGain();
    clapBus.gain.value = 1.2;
    send(clapBus, master, 0.35);
    for (const c of a.claps)
      later(c.t, () => {
        const src = noiseSource(c.t, 0.25);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1350;
        bp.Q.value = 0.9;
        const g = ctx.createGain();
        // Three quick slaps and a short tail.
        g.gain.setValueAtTime(0, c.t);
        for (let k = 0; k < 3; k++) {
          const t0 = c.t + k * 0.011;
          g.gain.setValueAtTime(c.vel, t0);
          g.gain.exponentialRampToValueAtTime(0.12 * c.vel, t0 + 0.009);
        }
        g.gain.setValueAtTime(0.7 * c.vel, c.t + 0.034);
        g.gain.exponentialRampToValueAtTime(0.001, c.t + 0.2);
        src.connect(bp).connect(g).connect(clapBus);
        const body = ctx.createOscillator();
        body.type = 'triangle';
        body.frequency.setValueAtTime(210, c.t);
        body.frequency.exponentialRampToValueAtTime(160, c.t + 0.06);
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.35 * c.vel, c.t);
        bg.gain.exponentialRampToValueAtTime(0.001, c.t + 0.08);
        body.connect(bg).connect(clapBus);
        body.start(c.t);
        body.stop(c.t + 0.1);
      });
  }

  if (want('hat')) {
    const hatBus = ctx.createGain();
    hatBus.gain.value = 0.32;
    send(hatBus, master, 0.12);
    a.hats.forEach((h, i) =>
      later(h.t, () => {
        const len = h.open ? 0.11 : 0.035;
        const src = noiseSource(h.t, len + 0.02);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = h.open ? 7200 : 8600;
        const pk = ctx.createBiquadFilter();
        pk.type = 'peaking';
        pk.frequency.value = 10500;
        pk.gain.value = 6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(h.vel, h.t);
        g.gain.exponentialRampToValueAtTime(0.001, h.t + len);
        const pan = ctx.createStereoPanner();
        pan.pan.value = i % 2 ? 0.18 : -0.12;
        src.connect(hp).connect(pk).connect(g).connect(pan).connect(hatBus);
      }),
    );
  }

  // Effects: crashes, a low boom, and a tonal riser into the climax ---------------
  if (want('fx')) {
    const fxBus = ctx.createGain();
    fxBus.gain.value = 0.22;
    send(fxBus, master, 0.5);
    for (const c of a.crashes)
      later(c.t, () => {
        const src = noiseSource(c.t, 2.2);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 3800;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(14000, c.t);
        lp.frequency.exponentialRampToValueAtTime(5000, c.t + 1.8);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.55 * c.vel, c.t);
        g.gain.exponentialRampToValueAtTime(0.001, c.t + 2.1);
        src.connect(hp).connect(lp).connect(g).connect(fxBus);
      });
    for (const b of a.booms)
      later(b.t, () => {
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(72, b.t);
        o.frequency.exponentialRampToValueAtTime(31, b.t + 1.6);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, b.t);
        g.gain.linearRampToValueAtTime(0.9 * b.vel, b.t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, b.t + 2.4);
        o.connect(g).connect(master);
        o.start(b.t);
        o.stop(b.t + 2.5);
      });
    later(a.riser.t, () => {
      const { t, dur } = a.riser;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.Q.value = 6;
      filt.frequency.setValueAtTime(300, t);
      filt.frequency.exponentialRampToValueAtTime(5200, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.25, t + dur * 0.6);
      g.gain.linearRampToValueAtTime(0.6, t + dur - 0.02);
      g.gain.linearRampToValueAtTime(0, t + dur);
      filt.connect(g).connect(fxBus);
      for (const [m, det] of [
        [53, -9],
        [53, 9],
        [60, 0],
      ]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = det;
        o.frequency.setValueAtTime(hz(m), t);
        o.frequency.exponentialRampToValueAtTime(hz(m + 24), t + dur);
        o.connect(filt);
        o.start(t);
        o.stop(t + dur + 0.02);
      }
    });
  }

  // Bell: two-operator FM, struck and left to ring ---------------------------------
  if (want('bell')) {
    const bellBus = ctx.createGain();
    bellBus.gain.value = 0.2;
    send(bellBus, master, 0.7, 0.45);
    for (const n of a.bell)
      later(n.t, () => {
        const f = hz(n.midi);
        const ring = Math.max(2.4, n.dur + 1.2);
        const car = ctx.createOscillator();
        car.frequency.value = f;
        const mod = ctx.createOscillator();
        mod.frequency.value = f * 3.5;
        const idx = ctx.createGain();
        idx.gain.setValueAtTime(f * 2.2, n.t);
        idx.gain.exponentialRampToValueAtTime(f * 0.15, n.t + 1.4);
        mod.connect(idx).connect(car.frequency);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, n.t);
        g.gain.linearRampToValueAtTime(n.vel, n.t + 0.003);
        g.gain.exponentialRampToValueAtTime(0.001, n.t + ring);
        car.connect(g).connect(bellBus);
        car.start(n.t);
        mod.start(n.t);
        car.stop(n.t + ring + 0.05);
        mod.stop(n.t + ring + 0.05);
      });
  }

  // Lead: one voice for the whole line, gliding between notes -------------------
  if (want('lead') && a.lead.length) {
    later(a.lead[0].t, () => leadVoice(ctx, a.lead, (node) => send(node, duck, 0.35, 0.4)));
  }

  // Schedule: everything up front where the browser can't suspend an offline
  // render, otherwise a second at a time just ahead of it.
  queue.sort((x, y) => x.t - y.t);
  let next = 0;
  const pump = (until: number) => {
    while (next < queue.length && queue[next].t < until) queue[next++].fn();
  };
  const LOOK = 1.5;
  const canSuspend = typeof (ctx as { suspend?: unknown }).suspend === 'function';
  if (!canSuspend) pump(Infinity);
  else {
    pump(LOOK);
    for (let s = 1; s < SONG_LENGTH; s += 1) {
      ctx
        .suspend(s)
        .then(() => {
          pump(s + LOOK);
          opts.onProgress?.(s / SONG_LENGTH);
          return ctx.resume();
        })
        .catch(() => pump(Infinity));
    }
  }
  const out = await ctx.startRendering();
  opts.onProgress?.(1);
  return out;
}

function leadVoice(ctx: OfflineAudioContext, notes: Note[], out: (n: AudioNode) => void) {
  const t0 = notes[0].t;
  const last = notes[notes.length - 1];
  const t1 = last.t + last.dur + 0.4;
  const freq = ctx.createConstantSource();
  freq.offset.setValueAtTime(hz(notes[0].midi), t0);
  const vib = ctx.createOscillator();
  vib.frequency.value = 5.4;
  const vibAmt = ctx.createGain();
  vibAmt.gain.setValueAtTime(0, t0);
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.Q.value = 1.6;
  filt.frequency.setValueAtTime(2200, t0);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, t0);
  const bus = ctx.createGain();
  bus.gain.value = 0.17;
  const oscs: OscillatorNode[] = [];
  for (const [type, det, amp] of [
    ['sawtooth', -7, 1],
    ['sawtooth', 7, 1],
    ['square', 1200, 0.25],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = 0;
    o.detune.value = det;
    freq.connect(o.frequency);
    vib.connect(vibAmt).connect(o.detune);
    const g = ctx.createGain();
    g.gain.value = amp;
    o.connect(g).connect(filt);
    oscs.push(o);
  }
  filt.connect(env).connect(bus);
  out(bus);

  // Steps of a third or less slur into each other; wider leaps re-strike.
  const slurs = (x: Note | undefined, y: Note | undefined) =>
    !!x && !!y && Math.abs(x.t + x.dur - y.t) < 1e-3 && Math.abs(x.midi - y.midi) <= 3;

  notes.forEach((n, i) => {
    const f = hz(n.midi);
    const legato = slurs(notes[i - 1], n);
    if (legato) freq.offset.setTargetAtTime(f, n.t, 0.025);
    else freq.offset.setValueAtTime(f, n.t);
    if (!legato) {
      env.gain.setValueAtTime(0, n.t);
      env.gain.linearRampToValueAtTime(1, n.t + 0.02);
    } else {
      env.gain.setValueAtTime(0.8, n.t);
      env.gain.linearRampToValueAtTime(1, n.t + 0.03);
    }
    env.gain.setTargetAtTime(0.72, n.t + 0.04, 0.2);
    // Vibrato blooms on held notes.
    vibAmt.gain.setValueAtTime(0, n.t);
    if (n.dur > STEP * 5) vibAmt.gain.linearRampToValueAtTime(14, n.t + Math.min(n.dur, 1.2));
    filt.frequency.setValueAtTime(3400, n.t);
    filt.frequency.setTargetAtTime(1900, n.t + 0.02, 0.25);
    if (!slurs(n, notes[i + 1])) {
      const end = n.t + n.dur;
      const gap = notes[i + 1] && Math.abs(end - notes[i + 1].t) < 1e-3;
      env.gain.setValueAtTime(0.72, end - (gap ? 0.07 : 0.01));
      env.gain.linearRampToValueAtTime(0, gap ? end - 0.004 : end + 0.18);
    }
  });

  freq.start(t0);
  vib.start(t0);
  for (const o of oscs) o.start(t0);
  freq.stop(t1);
  vib.stop(t1);
  for (const o of oscs) o.stop(t1);
}
