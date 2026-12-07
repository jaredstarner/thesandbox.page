// The dial, the rosettes, and the pattern book. Pure geometry, shared by the
// page build (thumbnails, the rosette drawing) and the browser (the shader's
// uniforms, the proof, the cutter's path). Every length is in millimetres.

/** A 36 mm dial: centre hole, turned boss, engine-turned field, turned border, grained chapter ring, bevel. */
export const DIAL = {
  radius: 18,
  hole: 0.85,
  fieldIn: 2.4,
  fieldOut: 14.6,
  ringIn: 15.3,
  ringOut: 17.3,
} as const;

export type Family = 'rose' | 'line' | 'ray';
export type Shape = 'round' | 'pointed' | 'flat';

export interface Rosette {
  /** Bumps per turn on a rosette; waves across the dial on a pattern bar; waves along each ray for a sunray. */
  lobes: number;
  shape: Shape;
}

/** The rack of rosettes the engine can take. Index 0 is a plain wheel. */
export const ROSETTES: Rosette[] = [
  { lobes: 0, shape: 'round' },
  { lobes: 6, shape: 'round' },
  { lobes: 12, shape: 'round' },
  { lobes: 12, shape: 'pointed' },
  { lobes: 18, shape: 'round' },
  { lobes: 18, shape: 'pointed' },
  { lobes: 24, shape: 'round' },
  { lobes: 24, shape: 'flat' },
  { lobes: 36, shape: 'round' },
  { lobes: 48, shape: 'round' },
  { lobes: 72, shape: 'round' },
  { lobes: 96, shape: 'round' },
];

export const rosetteName = (r: Rosette, family: Family): string => {
  if (r.lobes === 0) return family === 'rose' ? 'Plain wheel' : 'Straight bar';
  const unit = family === 'rose' ? 'bumps' : 'waves';
  const shape = r.shape === 'round' ? '' : r.shape === 'pointed' ? ', pointed' : ', flat-topped';
  return `${r.lobes} ${unit}${shape}`;
};

/** Clicks of the worm in one bump of the rosette. */
export const WORM_CLICKS = 40;

export interface Settings {
  rosette: number;
  /** How far the rubber rocks the work, mm (at the rim, for a sunray's waves). */
  rock: number;
  /** Phase added between cuts, in worm clicks. */
  worm: number;
  /** Distance between cuts, mm (at the rim, for a sunray). */
  pitch: number;
}

export interface Pattern {
  id: string;
  name: string;
  /** How it is cut, in a few words. */
  how: string;
  family: Family;
  /** Line passes, by angle in degrees; one entry for rose and ray patterns. */
  angles: number[];
  settings: Settings;
}

export const PATTERNS: Pattern[] = [
  {
    id: 'barleycorn',
    name: 'Barleycorn',
    how: 'half a bump each cut',
    family: 'rose',
    angles: [0],
    settings: { rosette: 8, rock: 0.12, worm: 20, pitch: 0.22 },
  },
  {
    id: 'moire',
    name: 'Moiré',
    how: 'two clicks each cut',
    family: 'rose',
    angles: [0],
    settings: { rosette: 6, rock: 0.3, worm: 2, pitch: 0.2 },
  },
  {
    id: 'wave',
    name: 'Wave',
    how: 'no shift',
    family: 'rose',
    angles: [0],
    settings: { rosette: 2, rock: 0.55, worm: 0, pitch: 0.24 },
  },
  {
    id: 'flame',
    name: 'Flame',
    how: 'pointed rosette',
    family: 'rose',
    angles: [0],
    settings: { rosette: 5, rock: 0.5, worm: 1, pitch: 0.22 },
  },
  {
    id: 'sunray',
    name: 'Sunray',
    how: 'dividing plate',
    family: 'ray',
    angles: [0],
    settings: { rosette: 0, rock: 0, worm: 0, pitch: 0.24 },
  },
  {
    id: 'ripple',
    name: 'Ripple',
    how: 'waved rays',
    family: 'ray',
    angles: [0],
    settings: { rosette: 1, rock: 0.5, worm: 0, pitch: 0.3 },
  },
  {
    id: 'clous',
    name: 'Clous de Paris',
    how: 'crossed straight cuts',
    family: 'line',
    angles: [45, -45],
    settings: { rosette: 0, rock: 0, worm: 0, pitch: 0.4 },
  },
  {
    id: 'basket',
    name: 'Basket',
    how: 'pattern bar',
    family: 'line',
    angles: [0],
    settings: { rosette: 7, rock: 0.22, worm: 20, pitch: 0.3 },
  },
];

export const patternById = (id: string): Pattern => PATTERNS.find((p) => p.id === id) ?? PATTERNS[0];

/** Slope of the cutter's flanks: a shallow V, so each facet throws the light back over a narrow angle. */
export const FLANK = Math.tan((19 * Math.PI) / 180);

/** One pass of the cutter over the dial, as the shader and the proof need it. */
export interface Pass {
  family: Family;
  shape: Shape;
  lobes: number;
  rock: number;
  pitch: number;
  /** Phase added per cut, radians of the wave. */
  phaseStep: number;
  /** Line passes only, radians. */
  angle: number;
  /** Groove depth, mm. */
  depth: number;
  /** Where cut 0 sits: radius for rose, offset for line, unused for ray. */
  start: number;
  cuts: number;
}

/** Waves per millimetre-radian factor for line and ray waves, so `lobes` reads as waves across the field. */
export const lineWaveK = (lobes: number) => (lobes * Math.PI) / DIAL.fieldOut;
export const rayWaveK = (lobes: number) => (lobes * 2 * Math.PI) / (DIAL.fieldOut - DIAL.fieldIn);

export const passesFor = (pattern: Pattern, s: Settings): Pass[] => {
  const ros = ROSETTES[s.rosette] ?? ROSETTES[0];
  const rock = ros.lobes === 0 ? 0 : s.rock;
  const phaseStep = (s.worm / WORM_CLICKS) * 2 * Math.PI;
  // Deep enough that neighbouring grooves meet in a ridge wherever they wander apart: by up to
  // 2 rock sin(shift / 2) between one cut and the next, a little more for pointed and flat rosettes.
  const wander = rock * (Math.abs(Math.sin(phaseStep / 2)) + (ros.shape === 'round' ? 0 : 0.2));
  const depth = FLANK * (s.pitch / 2 + wander) * 1.1;
  if (pattern.family === 'rose') {
    const start = DIAL.fieldIn + rock;
    const cuts = Math.max(1, Math.floor((DIAL.fieldOut - rock - start) / s.pitch) + 1);
    return [
      {
        family: 'rose',
        shape: ros.shape,
        lobes: ros.lobes,
        rock,
        pitch: s.pitch,
        phaseStep,
        angle: 0,
        depth,
        start,
        cuts,
      },
    ];
  }
  if (pattern.family === 'ray') {
    const cuts = Math.max(12, Math.round((2 * Math.PI * DIAL.fieldOut) / s.pitch));
    const rayDepth = depth;
    return [
      {
        family: 'ray',
        shape: ros.shape,
        lobes: ros.lobes,
        rock,
        pitch: s.pitch,
        phaseStep,
        angle: 0,
        depth: rayDepth,
        start: 0,
        cuts,
      },
    ];
  }
  const start = -DIAL.fieldOut - rock;
  const cuts = Math.floor((2 * DIAL.fieldOut + 2 * rock) / s.pitch) + 1;
  return pattern.angles.map((a) => ({
    family: 'line' as const,
    shape: ros.shape,
    lobes: ros.lobes,
    rock,
    pitch: s.pitch,
    phaseStep,
    angle: (a * Math.PI) / 180,
    depth,
    start,
    cuts,
  }));
};

export const totalCuts = (passes: Pass[]) => passes.reduce((n, p) => n + p.cuts, 0);

/** The rosette's profile: value in [-1, 1] and its slope, for a phase in radians. */
export const wave = (x: number, shape: Shape): [number, number] => {
  if (shape === 'round') return [Math.cos(x), -Math.sin(x)];
  if (shape === 'pointed') {
    const s = Math.sin(x / 2);
    return [1 - 2 * Math.abs(s), -Math.sign(s) * Math.cos(x / 2)];
  }
  const c = 1.6 * Math.cos(x);
  return Math.abs(c) < 1 ? [c, -1.6 * Math.sin(x)] : [Math.sign(c), 0];
};

/** Polyline of groove `i` of a pass, in mm, y up. Used for the proof drawing and thumbnails. */
export const groovePath = (pass: Pass, i: number, steps = 360): [number, number][] => {
  const pts: [number, number][] = [];
  if (pass.family === 'rose') {
    for (let k = 0; k <= steps; k++) {
      const th = (k / steps) * 2 * Math.PI;
      const r = pass.start + i * pass.pitch + pass.rock * wave(pass.lobes * th + i * pass.phaseStep, pass.shape)[0];
      pts.push([r * Math.cos(th), r * Math.sin(th)]);
    }
  } else if (pass.family === 'line') {
    const kx = lineWaveK(pass.lobes);
    const ca = Math.cos(pass.angle);
    const sa = Math.sin(pass.angle);
    for (let k = 0; k <= steps; k++) {
      const x = -DIAL.fieldOut + (k / steps) * 2 * DIAL.fieldOut;
      const y = pass.start + i * pass.pitch + pass.rock * wave(kx * x + i * pass.phaseStep, pass.shape)[0];
      pts.push([ca * x - sa * y, sa * x + ca * y]);
    }
  } else {
    const kr = rayWaveK(pass.lobes);
    const base = (i / pass.cuts) * 2 * Math.PI;
    for (let k = 0; k <= steps; k++) {
      const r = DIAL.fieldIn + (k / steps) * (DIAL.fieldOut - DIAL.fieldIn);
      const th = base + (pass.rock * wave(kr * (r - DIAL.fieldIn) + i * pass.phaseStep, pass.shape)[0]) / DIAL.fieldOut;
      pts.push([r * Math.cos(th), r * Math.sin(th)]);
    }
  }
  return pts;
};

/**
 * SVG path data for a proof drawing of a pattern: every groove's centreline, clipped
 * to the engine-turned field by the caller. `scale` maps mm to SVG units, y down.
 */
export const proofPath = (passes: Pass[], scale: number, every = 1, steps = 240): string => {
  const parts: string[] = [];
  for (const pass of passes) {
    for (let i = 0; i < pass.cuts; i += every) {
      const pts = groovePath(pass, i, steps);
      let d = '';
      let pen = false;
      for (const [x, y] of pts) {
        const r = Math.hypot(x, y);
        const inside = r >= DIAL.fieldIn && r <= DIAL.fieldOut;
        if (!inside) {
          pen = false;
          continue;
        }
        d += `${pen ? 'L' : 'M'}${(x * scale).toFixed(2)} ${(-y * scale).toFixed(2)}`;
        pen = true;
      }
      if (d) parts.push(d);
    }
  }
  return parts.join('');
};

/** A thumbnail's coarse version of a pattern: the same shape, about a dozen cuts across the field. */
export const thumbPasses = (pattern: Pattern): Pass[] => {
  const s = pattern.settings;
  const coarse = pattern.family === 'ray' ? 1.4 : (DIAL.fieldOut - DIAL.fieldIn) / 11;
  const k = coarse / s.pitch;
  // Keep a half-bump alternation as it is, and stretch any drift so the whole twist still shows in fewer cuts.
  const half = WORM_CLICKS / 2;
  const base = half * Math.round(s.worm / half);
  const worm = base + (s.worm - base) * k;
  return passesFor(pattern, { ...s, pitch: s.pitch * k, rock: s.rock * k, worm });
};
