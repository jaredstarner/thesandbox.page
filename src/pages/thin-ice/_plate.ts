// A sheet of ice afloat on water, as an elastic plate. Everything the page
// sings comes from here: which note a thickness rings at, and how a crack's
// sound is pulled apart on its way across the lake.
//
// Bending waves in a floating plate obey
//   w^2 (k h rhoI/rhoW + coth(k H)) = D k^5 / rhoW + g k,  D = E h^3 / 12(1 - v^2)
// (Romeyn et al., The Cryosphere 15, 2021). The lake sings at the pitch where
// those waves cross the ice exactly as fast as sound crosses the air above it.

const YOUNG = 8.5e9;
const POISSON = 0.33;
const ICE = 917;
const WATER = 1000;
const GRAVITY = 9.81;
const DEPTH = 8;
/** Speed of sound in air a few degrees below freezing, m/s. */
export const AIR = 329;

const stiffness = (h: number) => (YOUNG * h ** 3) / (12 * (1 - POISSON ** 2));

/** Angular frequency of a bending wave with wavenumber k in ice h metres thick. */
export function omega(k: number, h: number): number {
  const push = (stiffness(h) * k ** 5) / WATER + GRAVITY * k;
  return Math.sqrt(push / ((k * h * ICE) / WATER + 1 / Math.tanh(Math.min(k * DEPTH, 40))));
}

function solveTone(h: number): number {
  // Phase speed falls to a minimum, then climbs with k; the air's speed is met on the climb.
  let lo = 0.4;
  let hi = 400;
  for (let i = 0; i < 60; i++) {
    const mid = Math.sqrt(lo * hi);
    if (omega(mid, h) / mid < AIR) lo = mid;
    else hi = mid;
  }
  return (AIR * lo) / (2 * Math.PI);
}

const TONES = Float64Array.from({ length: 301 }, (_, mm) => solveTone(Math.max(mm, 8) / 1000));

/** The note, in hertz, that ice `cm` centimetres thick sings under a blade. */
export function toneFor(cm: number): number {
  const mm = Math.min(Math.max(cm * 10, 8), 299.99);
  const i = Math.floor(mm);
  return TONES[i] + (TONES[i + 1] - TONES[i]) * (mm - i);
}

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/** Nearest note name, for example "F♯5". */
export function noteName(hz: number): string {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export interface Arrival {
  /** Seconds after the crack. */
  t: number;
  /** Hertz arriving then. */
  f: number;
}

/**
 * When each pitch of a sharp crack arrives `r` metres away through ice `cm`
 * thick. High notes travel faster in a plate, so the list runs high to low:
 * the falling "pew" of a frozen lake.
 */
export function arrivals(r: number, cm: number, top = 9000, bottom = 70): Arrival[] {
  const h = cm / 100;
  const out: Arrival[] = [];
  const steps = 72;
  let k = 1;
  for (let i = 0; i <= steps; i++) {
    const f = top * (bottom / top) ** (i / steps);
    const target = 2 * Math.PI * f;
    let lo = 0.05;
    let hi = 900;
    for (let n = 0; n < 44; n++) {
      k = Math.sqrt(lo * hi);
      if (omega(k, h) < target) lo = k;
      else hi = k;
    }
    const dk = k * 1e-3;
    const group = (omega(k + dk, h) - omega(k - dk, h)) / (2 * dk);
    const t = r / group;
    // Below the slowest group speed the order turns round again; stop there.
    if (out.length && t <= out[out.length - 1].t) break;
    out.push({ t, f });
  }
  return out;
}
