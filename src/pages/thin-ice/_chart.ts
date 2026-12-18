// The lake as it was all along: every centimetre of ice you could only hear.
import { NX, NZ, SHORE, SNOW, THICK, WORLD_X, WORLD_Z, sample, type Lake } from './_lake';
import { toneFor } from './_plate';

export interface Crossing {
  track: { x: number; z: number; ice: number }[];
  soundings: { x: number; z: number }[];
  swims: { x: number; z: number }[];
  seconds: number;
  thinnest: number;
  metres: number;
}

export interface Chart {
  draw(lake: Lake, crossing: Crossing): void;
  play(seconds: number, done: () => void): void;
  stop(): void;
  tick(): void;
}

/** Ice bands, thin to thick, in cm, with their ink. */
const BANDS: [number, [number, number, number]][] = [
  [0.9, [4, 8, 12]],
  [3.3, [14, 40, 54]],
  [5, [34, 78, 94]],
  [7, [86, 134, 148]],
  [9, [142, 180, 189]],
  [99, [188, 213, 217]],
];

/** Low notes are pale, high ones run to amber. */
export function noteInk(cm: number): string {
  const t = Math.min(Math.max((Math.log2(toneFor(cm)) - 8.4) / 1.5, 0), 1);
  return `rgb(${Math.round(255 - 15 * t)} ${Math.round(250 - 115 * t)} ${Math.round(238 - 190 * t)})`;
}

export function drawChart(canvas: HTMLCanvasElement): Chart {
  const ctx = canvas.getContext('2d')!;
  const still = document.createElement('canvas');
  let shown: { lake: Lake; crossing: Crossing } | null = null;
  let frame = { x: 0, z: 0, w: WORLD_X, h: WORLD_Z, k: 1 };
  let began = 0;
  let long = 0;
  let finish: (() => void) | null = null;

  function base(lake: Lake, crossing: Crossing) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = still.width = Math.max(Math.round(w * dpr), 1);
    canvas.height = still.height = Math.max(Math.round(h * dpr), 1);

    // Frame the water, with room for the woods round it.
    let x0 = WORLD_X;
    let x1 = 0;
    let z0 = WORLD_Z;
    let z1 = 0;
    for (let j = 0; j < NZ; j += 2)
      for (let i = 0; i < NX; i += 2)
        if (lake.field[(j * NX + i) * 4 + SHORE] > 0) {
          x0 = Math.min(x0, (i / NX) * WORLD_X);
          x1 = Math.max(x1, (i / NX) * WORLD_X);
          z0 = Math.min(z0, (j / NZ) * WORLD_Z);
          z1 = Math.max(z1, (j / NZ) * WORLD_Z);
        }
    const pad = 34;
    const k = Math.min(still.width / (x1 - x0 + pad * 2), still.height / (z1 - z0 + pad * 2));
    frame = {
      k,
      w: still.width / k,
      h: still.height / k,
      x: (x0 + x1) / 2 - still.width / k / 2,
      z: (z0 + z1) / 2 - still.height / k / 2,
    };

    const c = still.getContext('2d')!;
    // Coarse screens get four samples a pixel, so the bands have clean edges.
    const fine = document.createElement('canvas');
    const more = dpr < 1.5 ? 2 : 1;
    fine.width = still.width * more;
    fine.height = still.height * more;
    const f = fine.getContext('2d')!;
    const image = f.createImageData(fine.width, fine.height);
    const { data } = image;
    const edge = 1.1 * dpr;
    for (let py = 0; py < fine.height; py++)
      for (let px = 0; px < fine.width; px++) {
        const x = frame.x + (px + 0.5) / k / more;
        const z = frame.z + (py + 0.5) / k / more;
        const o = (py * fine.width + px) * 4;
        const shore = sample(lake.field, x, z, SHORE);
        if (shore < 0) {
          // A halo of fine lines along the shore, as on an old chart.
          const line = -shore * k < edge ? 1 : 0;
          data.set(line ? [222, 232, 233, 255] : [0, 0, 0, 0], o);
          continue;
        }
        const ice = sample(lake.field, x, z, THICK);
        let b = 0;
        while (ice > BANDS[b][0]) b++;
        const ink = BANDS[b][1];
        const snow =
          sample(lake.field, x, z, SNOW) > 0.45 && (px + py) % Math.round(5 * dpr * more) < dpr * more ? 34 : 0;
        data.set([ink[0] + snow, ink[1] + snow, ink[2] + snow, 255], o);
      }
    f.putImageData(image, 0, 0);
    c.drawImage(fine, 0, 0, still.width, still.height);

    const at = (p: { x: number; z: number }): [number, number] => [(p.x - frame.x) * k, (p.z - frame.z) * k];
    c.fillStyle = 'rgb(170 196 196 / 0.4)';
    for (const t of lake.trees) {
      if (t.kind === 7) continue;
      const [x, y] = at(t);
      c.fillRect(x, y - dpr * 1.2, dpr * 0.8, dpr * 2.4);
    }
    // The way that would have held.
    c.setLineDash([dpr, dpr * 5]);
    c.lineWidth = dpr * 1.4;
    c.lineCap = 'round';
    c.strokeStyle = 'rgb(10 22 30 / 0.75)';
    c.beginPath();
    lake.route.forEach((p, i) => (i ? c.lineTo(...at(p)) : c.moveTo(...at(p))));
    c.stroke();
    c.setLineDash([]);

    c.lineJoin = 'round';
    const { track } = crossing;
    const pass = (width: number, ink: ((cm: number) => string) | string) => {
      c.lineWidth = width;
      for (let i = 1; i < track.length; i++) {
        if (Math.hypot(track[i].x - track[i - 1].x, track[i].z - track[i - 1].z) > 12) continue;
        c.strokeStyle = typeof ink === 'string' ? ink : ink(track[i].ice);
        c.beginPath();
        c.moveTo(...at(track[i - 1]));
        c.lineTo(...at(track[i]));
        c.stroke();
      }
    };
    pass(dpr * 5, 'rgb(6 14 20 / 0.85)');
    pass(dpr * 2.4, noteInk);
    c.fillStyle = '#f0b36a';
    for (const s of crossing.soundings) {
      const [x, y] = at(s);
      c.beginPath();
      c.arc(x, y, dpr * 1.5, 0, 7);
      c.fill();
    }
    for (const s of crossing.swims) {
      const [x, y] = at(s);
      c.lineWidth = dpr * 2;
      c.strokeStyle = '#ff8f5a';
      c.beginPath();
      c.arc(x, y, dpr * 6, 0, 7);
      c.stroke();
    }
    c.font = `${13 * dpr}px ${getComputedStyle(canvas).fontFamily}`;
    c.textBaseline = 'middle';
    for (const [mark, name, side] of [
      [lake.start, 'jetty', 1],
      [lake.end, 'lamp', -1],
    ] as const) {
      const [x, y] = at({ x: mark.x - mark.dx * 13, z: mark.z - mark.dz * 13 });
      c.fillStyle = '#e9eef0';
      c.beginPath();
      c.arc(x, y, dpr * 3.4, 0, 7);
      c.fill();
      c.textAlign = side > 0 ? 'left' : 'right';
      const tx = x - (side * still.width) / 1e9;
      const inside = side > 0 ? Math.max(tx - 8 * dpr, 4 * dpr) : Math.min(tx + 8 * dpr, still.width - 4 * dpr);
      c.lineWidth = dpr * 4;
      c.strokeStyle = '#0a1216';
      c.strokeText(name, inside, y - 14 * dpr);
      c.fillText(name, inside, y - 14 * dpr);
    }
  }

  const paint = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(still, 0, 0);
  };

  return {
    draw(lake, crossing) {
      shown = { lake, crossing };
      base(lake, crossing);
      paint();
    },
    play(seconds, done) {
      began = performance.now();
      long = seconds;
      finish = done;
    },
    stop() {
      long = 0;
      finish = null;
      paint();
    },
    tick() {
      if (
        shown &&
        canvas.clientWidth &&
        Math.abs(canvas.width / canvas.clientWidth - Math.min(devicePixelRatio || 1, 2)) > 0.02
      ) {
        base(shown.lake, shown.crossing);
        paint();
      }
      if (!long || !shown) return;
      const t = (performance.now() - began) / 1000 / long;
      paint();
      if (t >= 1) {
        long = 0;
        finish?.();
        finish = null;
        return;
      }
      const { track } = shown.crossing;
      const i = t * (track.length - 1);
      const a = track[Math.floor(i)];
      const b = track[Math.min(Math.floor(i) + 1, track.length - 1)];
      const u = i % 1;
      const x = (a.x + (b.x - a.x) * u - frame.x) * frame.k;
      const y = (a.z + (b.z - a.z) * u - frame.z) * frame.k;
      const r = canvas.width / canvas.clientWidth;
      ctx.fillStyle = noteInk(a.ice);
      ctx.strokeStyle = '#060e14';
      ctx.lineWidth = 3 * r;
      ctx.beginPath();
      ctx.arc(x, y, 8 * r, 0, 7);
      ctx.stroke();
      ctx.fill();
    },
  };
}
