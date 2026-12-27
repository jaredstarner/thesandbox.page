// The passport's emblem: a fingerprint whorl, drawn as broken ridge lines so it
// reads as a print rather than a target. Runs at build time; the result is one
// SVG path (many subpaths) for the cover, the inside cover, and the watermarks.

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pt = [number, number];

/** Split a polyline into ridge segments with short gaps, the way real ridges end and restart. */
function breakRidge(pts: Pt[], rnd: () => number, minRun: number, maxRun: number): Pt[][] {
  const out: Pt[][] = [];
  let run: Pt[] = [];
  let left = minRun + rnd() * (maxRun - minRun);
  let gap = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const d = Math.hypot(x1 - x0, y1 - y0);
    if (gap > 0) {
      gap -= d;
      if (gap <= 0) run = [pts[i]];
      continue;
    }
    if (run.length === 0) run.push(pts[i - 1]);
    run.push(pts[i]);
    left -= d;
    if (left <= 0) {
      if (run.length > 1) out.push(run);
      run = [];
      gap = 0.028 + rnd() * 0.03;
      left = minRun + rnd() * (maxRun - minRun);
    }
  }
  if (run.length > 1) out.push(run);
  return out;
}

/** Keep only the parts of a polyline inside the unit disc of radius r. */
function clipDisc(pts: Pt[], r: number): Pt[][] {
  const out: Pt[][] = [];
  let run: Pt[] = [];
  for (const p of pts) {
    if (Math.hypot(p[0], p[1]) <= r) run.push(p);
    else if (run.length) {
      if (run.length > 1) out.push(run);
      run = [];
    }
  }
  if (run.length > 1) out.push(run);
  return out;
}

/**
 * The whorl as SVG path data, centred on (cx, cy) with radius R in the caller's units.
 * `seed` changes where the ridges break; the shape stays the same.
 */
export function fingerprintD(cx: number, cy: number, R: number, seed = 11): string {
  const rnd = mulberry32(seed);
  const ridges: Pt[][] = [];
  const pitch = 0.066;
  const edge = 0.96;

  // The core: a spiral, a little taller than wide, wobbling as real ridges do.
  const turns = 6;
  const core: Pt[] = [];
  for (let t = 0.6; t <= turns * Math.PI * 2; t += 0.05) {
    const r = 0.03 + (pitch * t) / (Math.PI * 2);
    const wob = 1 + 0.045 * Math.sin(2 * t + 0.7) + 0.02 * Math.sin(5 * t);
    core.push([Math.cos(t) * r * 0.84 * wob, Math.sin(t) * r * wob + 0.08]);
  }
  ridges.push(core);
  const coreR = 0.03 + pitch * turns;

  // Loops over the top of the core, opening downwards into the flow below.
  for (let k = 1; k <= 9; k++) {
    const r = coreR + pitch * k;
    const pts: Pt[] = [];
    const spread = 0.32 + k * 0.035;
    for (let a = -spread; a <= Math.PI + spread; a += 0.03) {
      const wob = 1 + 0.03 * Math.sin(3 * a + k);
      pts.push([Math.cos(a) * r * 0.86 * wob, Math.sin(a) * r * wob + 0.08]);
    }
    ridges.push(pts);
  }

  // The flow under the whorl: shallow waves running edge to edge.
  for (let j = 0; j < 9; j++) {
    const y = 0.08 - coreR * 0.55 - j * pitch;
    const pts: Pt[] = [];
    for (let x = -1; x <= 1; x += 0.02) {
      const sag = 0.18 * Math.exp(-x * x * 3) * (1 - j / 10);
      pts.push([x, y - sag + 0.018 * Math.sin(x * 7 + j * 1.3)]);
    }
    ridges.push(pts);
  }

  const parts: string[] = [];
  for (const ridge of ridges) {
    for (const clipped of clipDisc(ridge, edge)) {
      for (const seg of breakRidge(clipped, rnd, 0.35, 1.3)) {
        let d = '';
        seg.forEach(([x, y], i) => {
          // SVG y runs down, so flip.
          const px = (cx + x * R).toFixed(1);
          const py = (cy - y * R).toFixed(1);
          d += `${i === 0 ? 'M' : 'L'}${px} ${py}`;
        });
        parts.push(d);
      }
    }
  }
  return parts.join('');
}
