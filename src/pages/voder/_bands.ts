// The Voder's controls: ten band filters under the fingers, a wrist bar that
// swaps the buzz for a hiss, three stop keys, and a pitch pedal.

/** Band edges in Hz: ten filters splitting 0 to 7,500 Hz, roughly logarithmically, after Dudley's patent. */
export const EDGES = [0, 225, 450, 700, 1000, 1400, 2000, 2700, 3800, 5400, 7500] as const;
export const BANDS = 10;

export const bandRange = (i: number): [number, number] => [EDGES[i], EDGES[i + 1]];

/** Physical key positions, little finger to little finger along the home row. */
export const KEY_CODES = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'] as const;
export const KEY_LABELS = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', ';'];

export type StopKind = 'p' | 't' | 'k';
export const STOPS: StopKind[] = ['p', 't', 'k'];
export const STOP_CODES: Record<string, StopKind> = { KeyR: 'p', KeyT: 't', KeyY: 'k' };
export const STOP_KEY_LABELS: Record<StopKind, string> = { p: 'R', t: 'T', k: 'Y' };
export const STOP_NAMES: Record<StopKind, string> = { p: 'p b', t: 't d', k: 'k g' };

export const BAR_CODE = 'Space';
export const PEDAL_UP = 'ArrowUp';
export const PEDAL_DOWN = 'ArrowDown';

/** Pedal travel 0..1 to the buzz's pitch: about 82 Hz to 217 Hz, more or less logarithmic, as in the patent. */
export const PITCH_LO = 82;
export const PITCH_OCTAVES = 1.4;
export const pitchFromPedal = (p: number): number =>
  PITCH_LO * Math.pow(2, Math.max(0, Math.min(1, p)) * PITCH_OCTAVES);
export const pedalFromPitch = (hz: number): number =>
  Math.max(0, Math.min(1, Math.log2(Math.max(1, hz) / PITCH_LO) / PITCH_OCTAVES));
/** Where the pedal springs back to: about 112 Hz. */
export const PEDAL_REST = 0.32;

export const formatHz = (hz: number): string => (hz >= 1000 ? `${(hz / 1000).toFixed(hz % 1000 ? 1 : 0)}k` : `${hz}`);
