// The Linnet's sound chip: three pulse-wave voices and a noise voice, each
// with its own queue, plus the cassette's tones and a soft key click.
// Pitches are semitones from middle C; durations are fiftieths of a second.

const MIDDLE_C = 261.63;

interface Voice {
  /** Audio time the last queued note ends. */
  end: number;
  nodes: AudioScheduledSourceNode[];
  /** PLAY state that carries over between PLAY statements. */
  tempo: number;
  octave: number;
  length: number;
  volume: number;
}

export interface Note {
  pitch: number | null;
  seconds: number;
  volume: number;
}

/** Parse a PLAY string (the music macro language) into notes, updating the voice's state. */
export function parseMML(src: string, st: { tempo: number; octave: number; length: number; volume: number }): Note[] {
  const notes: Note[] = [];
  const s = src.toUpperCase();
  let i = 0;
  const number = (): number | null => {
    let j = i;
    while (j < s.length && s[j] >= '0' && s[j] <= '9') j++;
    if (j === i) return null;
    const v = Number(s.slice(i, j));
    i = j;
    return v;
  };
  const dots = (): number => {
    let m = 1;
    let add = 0.5;
    while (s[i] === '.') {
      m += add;
      add /= 2;
      i++;
    }
    return m;
  };
  const offsets: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  while (i < s.length) {
    const c = s[i++];
    if (c in offsets) {
      let p = offsets[c] + (st.octave - 4) * 12;
      if (s[i] === '#' || s[i] === '+') {
        p++;
        i++;
      } else if (s[i] === '-') {
        p--;
        i++;
      }
      const len = number() ?? st.length;
      const m = dots();
      notes.push({ pitch: p, seconds: (4 / Math.max(1, len)) * (60 / st.tempo) * m, volume: st.volume });
    } else if (c === 'R' || c === 'P') {
      const len = number() ?? st.length;
      const m = dots();
      notes.push({ pitch: null, seconds: (4 / Math.max(1, len)) * (60 / st.tempo) * m, volume: 0 });
    } else if (c === 'O') st.octave = Math.max(1, Math.min(7, number() ?? 4));
    else if (c === 'L') st.length = Math.max(1, Math.min(64, number() ?? 4));
    else if (c === 'T') st.tempo = Math.max(32, Math.min(255, number() ?? 120));
    else if (c === 'V') st.volume = Math.max(0, Math.min(15, number() ?? 12));
    else if (c === '>') st.octave = Math.min(7, st.octave + 1);
    else if (c === '<') st.octave = Math.max(1, st.octave - 1);
  }
  return notes;
}

export class SoundChip {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private wave: PeriodicWave | null = null;
  private noise: AudioBuffer | null = null;
  private voices: Voice[] = [0, 1, 2, 3].map(() => this.freshVoice());
  private tapeNode: AudioBufferSourceNode | null = null;
  muted = false;

  private freshVoice(): Voice {
    return { end: 0, nodes: [], tempo: 120, octave: 4, length: 4, volume: 12 };
  }

  /** Make or wake the audio context; only works inside a user gesture the first time. */
  wake(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      const out = ctx.createGain();
      out.gain.value = this.muted ? 0 : 0.5;
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'lowpass';
      shelf.frequency.value = 5200;
      shelf.Q.value = 0.4;
      out.connect(shelf).connect(ctx.destination);
      this.out = out;
      // A pulse wave with its top harmonics rolled off, like a small speaker in a television.
      const n = 40;
      const real = new Float32Array(n);
      const imag = new Float32Array(n);
      for (let k = 1; k < n; k++) {
        const duty = 0.42;
        imag[k] = ((2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty) * Math.exp(-k / 14));
      }
      this.wave = ctx.createPeriodicWave(real, imag);
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let seed = 1;
      for (let i = 0; i < d.length; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        d[i] = (seed / 0x3fffffff - 1) * 0.8;
      }
      this.noise = buf;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.02);
  }

  /**
   * The queues keep time on the audio clock once sound is running. Until a
   * tap or key press lets it start, that clock stands still, so they keep
   * time on the wall clock instead and the notes go unheard; programs that
   * wait for the chip still move on.
   */
  private base: 'audio' | 'wall' = 'wall';
  private clock(): number {
    const b = this.ready ? 'audio' : 'wall';
    if (b !== this.base) {
      this.base = b;
      for (const v of this.voices) v.end = 0;
    }
    return b === 'audio' ? this.ctx!.currentTime : performance.now() / 1000;
  }

  /** Seconds of sound already queued ahead on a voice (or the longest of all for -1). */
  backlog(voice: number): number {
    const now = this.clock();
    if (voice < 0) return Math.max(0, ...this.voices.slice(0, 3).map((v) => v.end - now));
    return Math.max(0, this.voices[voice].end - now);
  }

  sound(voice: number, pitch: number, frames: number, volume: number): void {
    const now = this.clock();
    const v = this.voices[voice];
    const start = Math.max(now + 0.03, v.end);
    const dur = frames / 50;
    v.end = start + dur;
    if (!this.ready || volume <= 0 || dur <= 0) return;
    if (voice === 3) this.noiseNote(v, start, dur, pitch, volume);
    else this.toneNote(v, start, dur, pitch, volume);
  }

  play(parts: string[]): void {
    const now = this.clock();
    const lists = parts.slice(0, 3).map((p, i) => parseMML(p, this.voices[i]));
    let start = now + 0.05;
    for (let i = 0; i < lists.length; i++) start = Math.max(start, this.voices[i].end);
    lists.forEach((notes, i) => {
      const v = this.voices[i];
      let t = start;
      for (const n of notes) {
        if (this.ready && n.pitch !== null && n.volume > 0) this.toneNote(v, t, n.seconds * 0.92, n.pitch, n.volume);
        t += n.seconds;
      }
      v.end = t;
    });
  }

  private toneNote(v: Voice, start: number, dur: number, pitch: number, volume: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(this.wave!);
    osc.frequency.value = MIDDLE_C * Math.pow(2, pitch / 12);
    const g = ctx.createGain();
    const peak = Math.pow(volume / 15, 1.6) * 0.32;
    const a = Math.min(0.006, dur / 4);
    const rel = Math.min(0.04, dur / 3);
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(peak, start + a);
    g.gain.setValueAtTime(peak * 0.85, start + Math.max(a, dur - rel));
    g.gain.linearRampToValueAtTime(0, start + dur);
    osc.connect(g).connect(this.out!);
    osc.start(start);
    osc.stop(start + dur + 0.02);
    this.track(v, osc);
  }

  private noiseNote(v: Voice, start: number, dur: number, pitch: number, volume: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = Math.min(9000, Math.max(80, 1200 * Math.pow(2, pitch / 12)));
    f.Q.value = 0.9;
    const g = ctx.createGain();
    const peak = Math.pow(volume / 15, 1.6) * 0.5;
    g.gain.setValueAtTime(peak, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);
    src.connect(f).connect(g).connect(this.out!);
    src.start(start, Math.random());
    src.stop(start + dur + 0.02);
    this.track(v, src);
  }

  private track(v: Voice, node: AudioScheduledSourceNode): void {
    v.nodes.push(node);
    node.onended = () => {
      const i = v.nodes.indexOf(node);
      if (i >= 0) v.nodes.splice(i, 1);
    };
  }

  /** Stop every voice and forget PLAY state, as BREAK and RUN do. */
  silence(): void {
    for (let i = 0; i < this.voices.length; i++) {
      for (const n of this.voices[i].nodes) {
        try {
          n.stop();
        } catch {}
      }
      this.voices[i] = this.freshVoice();
    }
  }

  /** The keyboard's click: a few milliseconds of filtered noise. */
  click(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2400 + Math.random() * 600;
    f.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.018);
    src.connect(f).connect(g).connect(this.out!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.03);
  }

  /**
   * Cassette tones: a steady leader, then data as frequency-shift keying,
   * one cycle of 1200 Hz for a nought and two of 2400 Hz for a one.
   */
  tape(leader: number, bytes: Uint8Array): number {
    const ctx = this.ctx;
    if (!ctx) return leader + bytes.length * 10 * (1 / 1200);
    this.stopTape();
    const rate = ctx.sampleRate;
    const bitTime = 1 / 1200;
    const total = leader + 0.05 + bytes.length * 10 * bitTime + 0.15;
    const buf = ctx.createBuffer(1, Math.ceil(total * rate), rate);
    const d = buf.getChannelData(0);
    let phase = 0;
    let i = 0;
    const tone = (freq: number, secs: number) => {
      const n = Math.round(secs * rate);
      for (let k = 0; k < n && i < d.length; k++, i++) {
        phase += freq / rate;
        // A rounded square, as it comes off a worn tape head.
        d[i] = Math.tanh(Math.sin(2 * Math.PI * phase) * 2.2) * 0.5;
      }
    };
    tone(1000, leader);
    tone(2400, 0.05);
    for (const b of bytes) {
      const bits = [0, ...Array.from({ length: 8 }, (_, k) => (b >> k) & 1), 1];
      for (const bit of bits) tone(bit ? 2400 : 1200, bitTime);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 3200;
    const g = ctx.createGain();
    g.gain.value = 0.11;
    src.connect(f).connect(g).connect(this.out!);
    src.start(ctx.currentTime + 0.02);
    this.tapeNode = src;
    return total;
  }

  stopTape(): void {
    if (this.tapeNode) {
      try {
        this.tapeNode.stop();
      } catch {}
      this.tapeNode = null;
    }
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }
}
