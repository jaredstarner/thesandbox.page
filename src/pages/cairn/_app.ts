// /cairn/: a summit cairn everyone shares. The page keeps the hill (scene), the stones (seeded
// shapes at stored poses), the stone in your hand (physics), and the company (relay), and draws
// them each frame: sky and ridges live, the turf and the settled cairn from a cached layer that is
// only repainted when the view, the light, or the pile changes.

import { makeStone, freshSeed, hashSeed, KIND_NAMES, type Stone } from './_shape';
import { makeHill, KEEP_X } from './_hill';
import { Physics, type Pose } from './_physics';
import { Scene, toHex } from './_scene';
import { drawStone, thumbnail, stonePath, type View, type Light } from './_draw-stone';
import { skyAt, hex, type Sky, type Weather } from './_sky';
import { Relay, ROOM, randomId, type StoneRecord, type RelayState } from './_relay';
import { Sound } from './_sound';
import { FOOTING, FOOTING_SIZE } from './_footing';

type Phase = 'look' | 'choose' | 'hold' | 'fall';

interface Placed {
  rec: StoneRecord;
  stone: Stone;
  top: number;
  /** For stones that arrive while you watch: when the drop started and where from. */
  drop?: { from: number; start: number };
}

interface Peer {
  sid: string;
  pose: Pose;
  shown: Pose;
  seed: number;
  stone: Stone | null;
  held: boolean;
  seen: number;
}

const MAIN_ROOM = 'summit';
const DAY_MS = 86400000;

function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function store<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode: nothing to keep */
  }
}

function topOf(stone: Stone, pose: Pose): number {
  const c = Math.cos(pose.a);
  const s = Math.sin(pose.a);
  let top = -Infinity;
  for (const [x, y] of stone.verts) top = Math.max(top, pose.y + x * s + y * c);
  return top;
}

const ease = (t: number) => t * t;

export function start(root: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  const asked = (params.get('cairn') ?? '').toLowerCase();
  const room = ROOM.test(asked) ? asked : MAIN_ROOM;
  const debug = params.has('debug');
  const offline = debug && params.has('offline');
  const forced: { hour?: number; weather?: Weather; doy?: number } = {};
  if (debug) {
    if (params.has('hour')) forced.hour = Number(params.get('hour'));
    if (params.has('weather')) forced.weather = params.get('weather') as Weather;
    if (params.has('doy')) forced.doy = Number(params.get('doy'));
  }

  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const canvas = $<HTMLCanvasElement>('[data-view]');
  const ctx = canvas.getContext('2d')!;
  const layer = document.createElement('canvas');
  const lctx = layer.getContext('2d')!;

  const hillSeed = hashSeed(room === MAIN_ROOM ? 'summit' : 'cairn-' + room);
  const hill = makeHill(room === MAIN_ROOM ? hashSeed('summit') : hillSeed);
  const scene = new Scene(hill, hillSeed);
  const physics = new Physics(hill);
  const sound = new Sound();
  let sky: Sky = skyAt(new Date(), forced);

  const footing = FOOTING.map((f, i) => {
    const stone = makeStone(f.seed, { size: FOOTING_SIZE, lichen: true });
    const pose = { x: f.x, y: f.y, a: f.a };
    physics.addStatic('footing-' + i, stone, pose);
    return { stone, pose, top: topOf(stone, pose) };
  });

  // Stones packed into a mound behind the footing, so the cairn has a body and not just a face.
  // They are drawn only, never collided with.
  const mound: { stone: Stone; pose: Pose }[] = [];
  {
    let r = 4242;
    const rand = () => {
      r = (r * 16807) % 2147483647;
      return r / 2147483647;
    };
    const fTop = Math.max(...footing.map((f) => f.top));
    for (let gy = 0.14; gy < fTop - 0.08; gy += 0.12) {
      for (let gx = -1.15; gx <= 1.15; gx += 0.14) {
        const x = gx + (rand() - 0.5) * 0.12 + (Math.round(gy / 0.12) % 2) * 0.07;
        const y = gy + (rand() - 0.5) * 0.08;
        // A cone with a rounded top, the shape cairns settle into.
        const h = Math.max(0, Math.min(1, (y - 0.1) / (fTop - 0.1)));
        const reach = 1.12 * Math.pow(1 - h, 0.75);
        if (Math.abs(x) > reach) continue;
        const stone = makeStone(Math.floor(rand() * 2 ** 31), { size: [0.16, 0.3], lichen: rand() < 0.5 });
        mound.push({ stone, pose: { x, y, a: (rand() - 0.5) * 0.8 } });
      }
    }
  }

  const placed = new Map<string, Placed>();
  let order: Placed[] = [];
  const peers = new Map<string, Peer>();
  const mine = new Set<string>(store<string[]>('cairn:mine:' + room, []));

  let phase: Phase = 'look';
  let tray: Stone[] = [];
  let held: Stone | null = null;
  let target: Pose = { x: 0, y: 1.5, a: 0 };
  let lit: string | null = null;
  let litUntil = 0;
  let hover: string | null = null;
  let loaded = false;
  let relayState: RelayState = 'connecting';
  let fellAt = 0;
  const fallText = $<HTMLElement>('[data-fall-text]');

  // Camera, in CSS pixels per metre and the screen position of the world origin.
  let W = 0;
  let H = 0;
  let dpr = 1;
  const cam = { x: 0, y: 0.4, s: 160 };
  let camTarget = { ...cam };
  let layerKey = '';
  let paths: { id: string; path: Path2D }[] = [];

  // ---- Sizing -------------------------------------------------------------------------------
  function resize(): void {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    layer.width = canvas.width;
    layer.height = canvas.height;
    layerKey = '';
    frameCamera(true);
  }

  // The pile's extent, counting only stones that rest within reach of what is below them, so a
  // stone someone posts hanging in mid-air can't pull everyone's view out to frame it.
  let boundsCache: { n: number; b: { top: number; minX: number; maxX: number } } | null = null;
  function pileBounds() {
    if (boundsCache && boundsCache.n === order.length) return boundsCache.b;
    let top = 0;
    let minX = -1.2;
    let maxX = 1.2;
    for (const f of footing) top = Math.max(top, f.top);
    const near = order
      .filter((p) => Math.abs(p.rec.x) <= 2.6)
      .map((p) => ({ p, bottom: p.rec.y - (p.top - p.rec.y) }))
      .sort((a, b) => a.bottom - b.bottom);
    for (const { p, bottom } of near) {
      if (bottom > top + 0.5) break;
      top = Math.max(top, p.top);
      minX = Math.min(minX, p.rec.x - p.stone.r);
      maxX = Math.max(maxX, p.rec.x + p.stone.r);
    }
    const b = { top, minX, maxX };
    boundsCache = { n: order.length, b };
    return b;
  }

  function cairnHeight(): number {
    return pileBounds().top - hill.groundY(0);
  }

  function frameCamera(snap = false): void {
    const b = pileBounds();
    const phone = W < 720;
    if (phase === 'hold' || phase === 'fall') {
      const pose = physics.pose ?? target;
      const s = Math.max(120, Math.min(H / 2.4, W / (phone ? 1.8 : 2.6), 400));
      const cx = pose.x * 0.6 + ((b.minX + b.maxX) / 2) * 0.4;
      const cy = Math.max(pose.y - 0.4, (b.top + pose.y) / 2 - 0.15);
      camTarget = { x: cx, y: cy, s };
    } else {
      // The cairn stands on the skyline a little below the middle, with room above it for the title
      // on phones and the trig pillar in frame beside it.
      const skyline = H * (phone ? 0.73 : 0.72);
      const topRoom = phone ? H * 0.33 : H * 0.2;
      const sH = (skyline - topRoom) / (b.top + 0.2);
      // On a phone the cairn gets the width, and the pillar may run off the edge.
      const left = Math.min(b.minX, -1.3) - (phone ? 0.25 : 0);
      const right = phone ? Math.max(b.maxX, 1.3) + 0.25 : Math.max(b.maxX, hill.pillar.x + 0.45);
      const sW = (W * (phone ? 0.92 : 0.62)) / (right - left);
      const s = Math.max(40, Math.min(sH, sW, 330));
      const mid = (left + right) / 2;
      const cx = phone ? mid : mid - (W * 0.04) / s;
      camTarget = { x: cx, y: (skyline - H / 2) / s, s };
    }
    if (snap) Object.assign(cam, camTarget);
  }

  function view(): View {
    return {
      s: cam.s * dpr,
      ox: (W / 2 - cam.x * cam.s) * dpr,
      oy: (H / 2 + cam.y * cam.s) * dpr,
    };
  }

  // ---- Light ----------------------------------------------------------------------------------
  function light(): Light {
    return sky.light;
  }

  function tintFor(): { color: string; alpha: number } {
    const m = hex(toHex(sky.ambient));
    const lum = (m[0] * 0.3 + m[1] * 0.55 + m[2] * 0.15) / 255;
    const alpha = Math.max(0, Math.min(0.86, (1 - lum) * 1.18));
    const c = m.map((v) => Math.round(v * 0.26));
    return { color: `rgba(${c[0]},${c[1]},${c[2]},${alpha})`, alpha };
  }

  function tintPath(c: CanvasRenderingContext2D, path: Path2D): void {
    const t = tintFor();
    if (t.alpha < 0.01) return;
    c.fillStyle = t.color;
    c.fill(path);
  }

  // ---- The cached layer: turf, footing, settled stones -----------------------------------------
  function paintLayer(): void {
    const v = view();
    const key = [
      v.s.toFixed(2),
      v.ox.toFixed(1),
      v.oy.toFixed(1),
      order.length,
      sky.ambient,
      sky.snow.toFixed(2),
      sky.light.dx.toFixed(2),
      W,
      H,
    ].join('|');
    if (key === layerKey) return;
    layerKey = key;
    const c = lctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, layer.width, layer.height);
    scene.drawGround(c, v, layer.width, layer.height, sky, light());
    const L = light();
    // The body of the cairn, behind its front face, in its own shade.
    for (const m of mound) {
      const path = drawStone(c, m.stone, m.pose, v, L, { shadow: false, snow: sky.snow });
      c.fillStyle = 'rgba(24,26,34,0.5)';
      c.fill(path);
    }
    for (const f of footing) drawStone(c, f.stone, f.pose, v, L, { snow: sky.snow });
    paths = [];
    for (const p of order) {
      if (p.drop) continue;
      const path = drawStone(c, p.stone, p.rec, v, L, { snow: sky.snow * 0.8 });
      paths.push({ id: p.rec.id, path });
    }
    const t = tintFor();
    if (t.alpha > 0.01) {
      c.save();
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = t.color;
      c.fillRect(0, 0, layer.width, layer.height);
      c.restore();
    }
  }

  // ---- Drawing each frame ------------------------------------------------------------------------
  let last = performance.now();
  let clock = 0;
  let presenceAt = 0;
  let lastSent = '';
  let skyAt20 = 0;

  function frame(now: number): void {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;

    if (clock - skyAt20 > 20) {
      skyAt20 = clock;
      sky = skyAt(new Date(), forced);
      root.dataset.ink = sky.ink;
    }

    // Physics.
    if (phase === 'hold') physics.steer(target);
    const result = physics.step(dt);
    if (phase === 'fall') {
      if (result) settled(result);
      else if (now - fellAt > 2600) fallText.textContent = 'Still rolling…';
    }

    // Camera.
    frameCamera();
    const k = 1 - Math.exp(-dt * 3.2);
    cam.x += (camTarget.x - cam.x) * k;
    cam.y += (camTarget.y - cam.y) * k;
    cam.s += (camTarget.s - cam.s) * k;

    if (lit && now > litUntil) {
      lit = null;
      litList();
    }

    const v = view();
    const Wd = canvas.width;
    const Hd = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    scene.drawBackdrop(ctx, Wd, Hd, v, cam.x, sky, clock, dpr);
    paintLayer();
    ctx.drawImage(layer, 0, 0);

    const L = light();
    // Highlight, drawn over the cached layer.
    const ringId = lit ?? hover;
    if (ringId) {
      const p = placed.get(ringId);
      if (p && !p.drop) {
        const path = stonePath(p.stone, p.rec, v);
        ctx.save();
        ctx.shadowColor = 'rgba(240,182,83,0.9)';
        ctx.shadowBlur = 12 * dpr;
        ctx.strokeStyle = 'rgba(246,196,104,0.95)';
        ctx.lineWidth = 2.2 * dpr;
        ctx.stroke(path);
        ctx.restore();
      }
    }

    // Stones arriving from other people.
    for (const p of order) {
      if (!p.drop) continue;
      const t = (now - p.drop.start) / 650;
      if (t >= 1) {
        p.drop = undefined;
        layerKey = '';
        sound.knock(1.2, p.stone.area * 2650);
        continue;
      }
      const y = p.drop.from + (p.rec.y - p.drop.from) * ease(Math.max(0, t));
      const path = drawStone(ctx, p.stone, { x: p.rec.x, y, a: p.rec.a }, v, L, {});
      tintPath(ctx, path);
    }

    // Other people's stones in their hands.
    for (const peer of peers.values()) {
      if (now - peer.seen > 15000) {
        peers.delete(peer.sid);
        updateLive();
        continue;
      }
      if (!peer.held || !peer.stone) continue;
      const kk = 1 - Math.exp(-dt * 10);
      peer.shown.x += (peer.pose.x - peer.shown.x) * kk;
      peer.shown.y += (peer.pose.y - peer.shown.y) * kk;
      let da = peer.pose.a - peer.shown.a;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      peer.shown.a += da * kk;
      const path = drawStone(ctx, peer.stone, peer.shown, v, L, { alpha: 0.92 });
      tintPath(ctx, path);
      ctx.save();
      ctx.setLineDash([3 * dpr, 4 * dpr]);
      ctx.strokeStyle = 'rgba(255,250,235,0.75)';
      ctx.lineWidth = 1.3 * dpr;
      ctx.stroke(path);
      // Whose it is.
      const lx = v.ox + peer.shown.x * v.s;
      const ly = v.oy - (peer.shown.y - peer.stone.r) * v.s + 16 * dpr;
      ctx.setLineDash([]);
      ctx.font = `italic ${14 * dpr}px ${labelFont}`;
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(10,12,18,0.7)';
      ctx.shadowBlur = 6 * dpr;
      ctx.fillStyle = 'rgba(255,250,238,0.95)';
      ctx.fillText('another walker', lx, ly);
      ctx.restore();
    }

    // Your stone, with a shadow on whatever is below it.
    const pose = physics.pose;
    if (held && pose) {
      if (phase === 'hold') {
        const below = physics.surfaceBelow(pose.x, pose.y - held.r * 0.5);
        const gap = Math.max(0, pose.y - held.r - below);
        const sx = v.ox + pose.x * v.s;
        const sy = v.oy - below * v.s;
        const spread = held.len * 0.5 * v.s * (1 + gap * 0.6);
        const alpha = Math.max(0.08, 0.42 - gap * 0.25);
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, spread);
        g.addColorStop(0, `rgba(10,10,14,${alpha})`);
        g.addColorStop(1, 'rgba(10,10,14,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(sx, sy, spread, spread * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
        if (gap > 0.05) {
          ctx.save();
          ctx.setLineDash([2 * dpr, 5 * dpr]);
          ctx.strokeStyle = 'rgba(255,250,235,0.35)';
          ctx.lineWidth = 1 * dpr;
          ctx.beginPath();
          ctx.moveTo(sx, v.oy - (pose.y - held.r * 0.6) * v.s);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          ctx.restore();
        }
      }
      const path = drawStone(ctx, held, pose, v, L, { shadow: phase === 'fall' });
      tintPath(ctx, path);
      // After dark, a head torch: a warm pool of light where you are working.
      if (sky.night > 0.3) {
        // Aimed at where the stone will land, as you would look.
        const below = physics.surfaceBelow(pose.x, pose.y - held.r * 0.5);
        const sx = v.ox + pose.x * v.s;
        const sy = v.oy - (below * 0.7 + pose.y * 0.3) * v.s;
        const rad = 1.5 * v.s;
        const a = Math.min(1, (sky.night - 0.3) / 0.4);
        const torch = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad);
        torch.addColorStop(0, `rgba(255,226,180,${0.28 * a})`);
        torch.addColorStop(0.45, `rgba(255,214,160,${0.1 * a})`);
        torch.addColorStop(1, 'rgba(255,214,160,0)');
        const bite = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad * 0.7);
        bite.addColorStop(0, `rgba(255,236,200,${0.6 * a})`);
        bite.addColorStop(1, 'rgba(255,236,200,0)');
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = torch;
        ctx.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
        // Contrast in the pool, so the light falls on stones rather than hanging in the air.
        ctx.globalCompositeOperation = 'soft-light';
        ctx.fillStyle = bite;
        ctx.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
        ctx.restore();
      }
    }

    scene.drawFront(ctx, Wd, Hd, sky, clock, dpr);

    // Tell anyone else on the hill where we are.
    if (relayState === 'open' && !document.hidden && now - presenceAt > 110) {
      const p = pose && held ? pose : { x: 0, y: 0, a: 0 };
      const msg = held && pose ? `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.a.toFixed(2)},${held.seed}` : 'idle';
      if (msg !== lastSent || now - presenceAt > 5000) {
        relay?.presence({ x: p.x, y: p.y, a: p.a, seed: held?.seed ?? 0, held: !!held && phase === 'hold' });
        lastSent = msg;
        presenceAt = now;
      }
    }

    requestAnimationFrame(frame);
  }

  // ---- Stones ------------------------------------------------------------------------------------
  function addPlaced(rec: StoneRecord, live: boolean): void {
    if (placed.has(rec.id)) return;
    const stone = makeStone(rec.seed);
    const p: Placed = { rec, stone, top: topOf(stone, rec) };
    if (live && document.visibilityState === 'visible') {
      const peer = [...peers.values()].find((q) => q.seed === rec.seed);
      p.drop = { from: peer ? peer.shown.y : rec.y + 1.2, start: performance.now() };
      if (peer) peer.held = false;
    }
    placed.set(rec.id, p);
    physics.addStatic(rec.id, stone, rec);
    order = [...placed.values()].sort((a, b) => a.rec.t - b.rec.t || (a.rec.id < b.rec.id ? -1 : 1));
    layerKey = '';
    scheduleList();
    updateTally();
  }

  /** On the cairn, or lying on the turf beside it. */
  function onCairn(p: Placed): boolean {
    return Math.abs(p.rec.x) <= 1.35 || p.top - hill.groundY(p.rec.x) > 0.5;
  }

  function numberOf(id: string): number {
    return order.findIndex((p) => p.rec.id === id) + 1;
  }

  // ---- Relay -------------------------------------------------------------------------------------
  let relay: Relay | null = null;
  if (!offline) {
    relay = new Relay(room, {
      onStone: (rec, live) => addPlaced(rec, live && loaded),
      onPeer: (u) => {
        let peer = peers.get(u.sid);
        if (!peer) {
          peer = {
            sid: u.sid,
            pose: { x: u.x, y: u.y, a: u.a },
            shown: { x: u.x, y: u.y, a: u.a },
            seed: u.seed,
            stone: null,
            held: u.held,
            seen: performance.now(),
          };
          peers.set(u.sid, peer);
          updateLive();
        }
        if (u.held && (!peer.stone || peer.seed !== u.seed)) {
          peer.stone = makeStone(u.seed);
          peer.shown = { x: u.x, y: u.y, a: u.a };
        }
        peer.seed = u.seed;
        peer.pose = { x: u.x, y: u.y, a: u.a };
        peer.held = u.held;
        peer.seen = performance.now();
      },
      onPeerGone: (sid) => {
        peers.delete(sid);
        updateLive();
      },
      onState: (s) => {
        relayState = s;
        const el = $<HTMLElement>('[data-relay]');
        el.dataset.state = s;
        $<HTMLElement>('[data-relay-text]').textContent =
          s === 'open'
            ? 'Shared live with the hill'
            : s === 'connecting'
              ? 'Reaching the hill…'
              : 'Not connected; a stone you add waits here until it can be';
      },
      onLoaded: () => {
        loaded = true;
        for (const rec of relay!.readQueue()) addPlaced(rec, false);
        updateTally();
        scheduleList();
      },
    });
    relay.start();
    window.addEventListener('pagehide', () => relay?.stop());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) relay?.leave();
    });
  } else {
    loaded = true;
    relayState = 'down';
    $<HTMLElement>('[data-relay]').dataset.state = 'down';
    $<HTMLElement>('[data-relay-text]').textContent = 'Offline test hill';
  }

  // ---- Tally, register, live ------------------------------------------------------------------------
  const nf = new Intl.NumberFormat();
  function updateTally(): void {
    const n = order.length;
    $<HTMLElement>('[data-count]').textContent = loaded || n ? nf.format(n) : '…';
    $<HTMLElement>('[data-count-word]').textContent = n === 1 ? 'stone added' : 'stones added';
    $<HTMLElement>('[data-height]').textContent = cairnHeight().toFixed(2) + ' m';
    canvas.setAttribute(
      'aria-label',
      `A stone cairn on a hilltop, ${cairnHeight().toFixed(2)} metres high, with ${n} stones added by visitors`,
    );
  }

  function updateLive(): void {
    const n = peers.size;
    const el = $<HTMLElement>('[data-live]');
    el.hidden = n === 0;
    $<HTMLElement>('[data-live-count]').textContent = String(n);
    el.lastChild!.textContent = n === 1 ? ' other person on the hill now' : ' others on the hill now';
  }

  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const tf = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  const df = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  function when(t: number): string {
    const d = new Date(t);
    const days = Math.round((new Date(localDay()).getTime() - new Date(localDay(d)).getTime()) / DAY_MS);
    if (days <= 0) return `today, ${tf.format(d)}`;
    if (days === 1) return `yesterday, ${tf.format(d)}`;
    if (days < 7) return rtf.format(-days, 'day');
    return df.format(d);
  }

  let listTimer = 0;
  function scheduleList(): void {
    clearTimeout(listTimer);
    listTimer = window.setTimeout(renderList, 150);
  }

  const entries = $<HTMLOListElement>('[data-entries]');
  function renderList(): void {
    const frag = document.createDocumentFragment();
    const newest = [...order].reverse().slice(0, 400);
    for (const p of newest) {
      const li = document.createElement('li');
      li.dataset.id = p.rec.id;
      const no = document.createElement('span');
      no.className = 'no';
      no.textContent = String(numberOf(p.rec.id));
      const what = document.createElement('span');
      what.className = 'what';
      const ground = hill.groundY(p.rec.x);
      const up = p.top - ground;
      what.textContent = `${KIND_NAMES[p.stone.kind]}, ${Math.round(p.stone.len * 100)} cm`;
      const small = document.createElement('small');
      small.textContent = `${when(p.rec.t)} · ${onCairn(p) ? `${up.toFixed(2)} m up` : 'beside the cairn'}`;
      what.append(small);
      li.append(no, what);
      if (mine.has(p.rec.id)) {
        const m = document.createElement('span');
        m.className = 'mine';
        m.textContent = 'yours';
        li.append(m);
      }
      if (p.rec.id === lit) li.classList.add('lit');
      frag.append(li);
    }
    entries.replaceChildren(frag);
    $<HTMLElement>('[data-register-empty]').hidden = order.length > 0 || !loaded;
    const sub = $<HTMLElement>('[data-register-sub]');
    sub.textContent =
      order.length > 400
        ? `The newest 400 of ${nf.format(order.length)} stones.`
        : order.length
          ? 'Every stone added to this cairn, newest first.'
          : room === MAIN_ROOM
            ? 'Stones added to this cairn, newest first.'
            : 'A cairn of your own. Share this page’s address and others can add to it.';
  }

  function litList(): void {
    for (const li of entries.children) li.classList.toggle('lit', (li as HTMLElement).dataset.id === lit);
  }

  function spotlight(id: string, ms = 3200): void {
    lit = id;
    litUntil = performance.now() + ms;
    layerKey = '';
    litList();
  }

  entries.addEventListener('pointerover', (e) => {
    const li = (e.target as HTMLElement).closest('li');
    if (li?.dataset.id) {
      hover = li.dataset.id;
    }
  });
  entries.addEventListener('pointerleave', () => (hover = null));
  entries.addEventListener('click', (e) => {
    const li = (e.target as HTMLElement).closest('li');
    if (li?.dataset.id) spotlight(li.dataset.id, 4000);
  });

  // ---- Phases and controls ------------------------------------------------------------------------
  const dayKey = 'cairn:day:' + room;
  const limited = room === MAIN_ROOM;
  function doneToday(): boolean {
    return limited && store<string>(dayKey, '') === localDay();
  }

  function setPhase(p: Phase): void {
    phase = p;
    root.dataset.phase = p;
    for (const el of root.querySelectorAll<HTMLElement>('[data-step]')) el.hidden = el.dataset.step !== p;
    const done = doneToday();
    $<HTMLElement>('[data-begin]').hidden = p !== 'look' || done;
    $<HTMLElement>('[data-done-today]').hidden = p !== 'look' || !done;
  }

  function note(text: string, ms = 4200): void {
    const el = $<HTMLElement>('[data-note]');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(Number(el.dataset.timer));
    el.dataset.timer = String(window.setTimeout(() => (el.hidden = true), ms));
  }

  function fillTray(): void {
    if (!tray.length) tray = Array.from({ length: 5 }, () => makeStone(freshSeed()));
    const box = $<HTMLElement>('[data-tray]');
    box.replaceChildren();
    tray.forEach((stone, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'stone-pick';
      b.setAttribute('role', 'listitem');
      const phone = W < 720;
      const pic = thumbnail(stone, phone ? 56 : 80, phone ? 48 : 64, dpr);
      const label = document.createElement('span');
      label.textContent = KIND_NAMES[stone.kind];
      const size = document.createElement('small');
      size.textContent = `${Math.round(stone.len * 100)} cm`;
      b.append(pic, label, size);
      b.setAttribute('aria-label', `${KIND_NAMES[stone.kind]}, ${Math.round(stone.len * 100)} centimetres`);
      b.addEventListener('click', () => pick(i));
      box.append(b);
    });
  }

  function begin(): void {
    if (doneToday()) return;
    setPhase('choose');
    fillTray();
    (root.querySelector<HTMLElement>('.stone-pick') ?? $<HTMLElement>('[data-cancel]')).focus();
  }

  function pick(i: number): void {
    held = tray[i];
    tray.splice(i, 1);
    const b = pileBounds();
    const x = (b.minX + b.maxX) / 2 + (Math.random() - 0.5) * 0.3;
    target = { x, y: b.top + held.r + 0.35, a: 0 };
    physics.pickUp(held, target);
    setPhase('hold');
    $<HTMLElement>('[data-drop]').focus();
  }

  function putBack(): void {
    if (held) tray.unshift(held);
    held = null;
    physics.drop();
    setPhase('choose');
    fillTray();
  }

  function letGo(): void {
    if (!held || phase !== 'hold') return;
    physics.letGo();
    setPhase('fall');
    fellAt = performance.now();
    fallText.textContent = 'Settling…';
  }

  function settled(result: 'rest' | 'lost'): void {
    const pose = physics.pose;
    const stone = held;
    physics.drop();
    held = null;
    if (!stone || !pose) {
      setPhase('look');
      return;
    }
    if (result === 'lost' || Math.abs(pose.x) > KEEP_X) {
      note('It rolled away down the hill. Choose another.');
      setPhase('choose');
      fillTray();
      return;
    }
    const rec: StoneRecord = {
      id: randomId(10),
      seed: stone.seed,
      x: +pose.x.toFixed(4),
      y: +pose.y.toFixed(4),
      a: +pose.a.toFixed(4),
      t: Date.now(),
    };
    addPlaced(rec, false);
    mine.add(rec.id);
    save('cairn:mine:' + room, [...mine].slice(-200));
    if (limited) save(dayKey, localDay());
    relay?.place(rec);
    const p = placed.get(rec.id)!;
    const up = p.top - hill.groundY(rec.x);
    note(
      onCairn(p)
        ? `Stone ${numberOf(rec.id)} is on the cairn, ${up.toFixed(2)} m up.`
        : `Stone ${numberOf(rec.id)} lies beside the cairn, where it will stay.`,
      6000,
    );
    spotlight(rec.id, 5000);
    setPhase('look');
    scheduleList();
  }

  $<HTMLElement>('[data-begin]').addEventListener('click', () => {
    if (!sound.enabled && store<boolean>('cairn:sound', true)) toggleSound(true);
    begin();
  });
  $<HTMLElement>('[data-cancel]').addEventListener('click', () => setPhase('look'));
  $<HTMLElement>('[data-putback]').addEventListener('click', putBack);
  $<HTMLElement>('[data-drop]').addEventListener('click', letGo);
  for (const b of root.querySelectorAll<HTMLElement>('[data-turn]')) {
    b.addEventListener('click', () => {
      target.a += Number(b.dataset.turn) * (Math.PI / 12);
    });
  }

  function toggleSound(on = !sound.enabled): void {
    if (on) sound.enable();
    else sound.disable();
    save('cairn:sound', on);
    const b = $<HTMLElement>('[data-sound]');
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
  }
  $<HTMLElement>('[data-sound]').addEventListener('click', () => toggleSound());
  physics.onImpact = (hit) => sound.knock(hit.speed, hit.mass);

  // Panels.
  function panel(name: 'register' | 'about', open?: boolean): void {
    const el = $<HTMLElement>(`[data-${name}]`);
    const btn = $<HTMLElement>(`[data-open-${name}]`);
    const show = open ?? el.hidden;
    el.hidden = !show;
    btn.setAttribute('aria-expanded', String(show));
    if (show && name === 'register') renderList();
  }
  $<HTMLElement>('[data-open-register]').addEventListener('click', () => panel('register'));
  $<HTMLElement>('[data-close-register]').addEventListener('click', () => panel('register', false));
  $<HTMLElement>('[data-open-about]').addEventListener('click', () => panel('about'));
  $<HTMLElement>('[data-close-about]').addEventListener('click', () => panel('about', false));

  const own = $<HTMLElement>('[data-own]');
  if (room === MAIN_ROOM) {
    $<HTMLAnchorElement>('[data-own-link]').href = '?cairn=' + randomId(8);
  } else {
    own.replaceChildren();
    own.append('This is a cairn of its own: share this page’s address and others can add to it. ');
    const a = document.createElement('a');
    a.href = location.pathname;
    a.textContent = 'Back to the summit cairn';
    own.append(a);
  }

  // ---- Pointer and keys ----------------------------------------------------------------------------
  const pointers = new Map<number, { x: number; y: number }>();
  let twist: number | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (phase !== 'hold') return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
    root.dataset.dragging = '';
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      twist = Math.atan2(b.y - a.y, b.x - a.x);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (phase === 'hold' && prev) {
      const cur = { x: e.clientX, y: e.clientY };
      if (pointers.size === 2 && twist !== null) {
        pointers.set(e.pointerId, cur);
        const [a, b] = [...pointers.values()];
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        let d = ang - twist;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        target.a -= d;
        twist = ang;
        return;
      }
      pointers.set(e.pointerId, cur);
      moveBy((cur.x - prev.x) / cam.s, -(cur.y - prev.y) / cam.s);
      return;
    }
    if (phase === 'look' || phase === 'choose') hoverAt(e.clientX, e.clientY);
  });
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) twist = null;
    if (!pointers.size) delete root.dataset.dragging;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => {
    if (phase !== 'hold') hover = null;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (phase !== 'hold') return;
      e.preventDefault();
      target.a -= Math.sign(e.deltaY) * (e.shiftKey ? 0.02 : 0.1);
    },
    { passive: false },
  );
  canvas.addEventListener('click', (e) => {
    if (phase !== 'look' && phase !== 'choose') return;
    const id = hitTest(e.clientX, e.clientY);
    if (id) {
      spotlight(id, 4000);
      const p = placed.get(id)!;
      note(
        `Stone ${numberOf(id)}: ${KIND_NAMES[p.stone.kind]}, added ${when(p.rec.t)}${mine.has(id) ? '. Yours.' : '.'}`,
        3500,
      );
    }
  });

  function hitTest(cx: number, cy: number): string | null {
    for (let i = paths.length - 1; i >= 0; i--) {
      if (lctx.isPointInPath(paths[i].path, cx * dpr, cy * dpr)) return paths[i].id;
    }
    return null;
  }

  function hoverAt(cx: number, cy: number): void {
    const id = hitTest(cx, cy);
    if (id !== hover) {
      hover = id;
      canvas.style.cursor = id ? 'pointer' : 'default';
    }
  }

  function moveBy(dx: number, dy: number): void {
    if (!held) return;
    const b = pileBounds();
    target.x = Math.max(-4, Math.min(4, target.x + dx));
    target.y = Math.max(hill.groundY(target.x) + held.r * 0.4, Math.min(b.top + 2.2, target.y + dy));
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$<HTMLElement>('[data-about]').hidden) panel('about', false);
      else if (!$<HTMLElement>('[data-register]').hidden) panel('register', false);
      else if (phase === 'hold') putBack();
      else if (phase === 'choose') setPhase('look');
      return;
    }
    if (phase !== 'hold') return;
    const onButton = (e.target as HTMLElement)?.tagName === 'BUTTON';
    const step = e.shiftKey ? 0.005 : 0.02;
    switch (e.key) {
      case 'ArrowLeft':
        moveBy(-step, 0);
        break;
      case 'ArrowRight':
        moveBy(step, 0);
        break;
      case 'ArrowUp':
        moveBy(0, step);
        break;
      case 'ArrowDown':
        moveBy(0, -step);
        break;
      case 'q':
      case 'Q':
      case '[':
        target.a += e.shiftKey ? 0.02 : 0.1;
        break;
      case 'e':
      case 'E':
      case ']':
        target.a -= e.shiftKey ? 0.02 : 0.1;
        break;
      case ' ':
      case 'Enter':
        if (onButton) return;
        letGo();
        break;
      default:
        return;
    }
    e.preventDefault();
  });

  // ---- Debug handle --------------------------------------------------------------------------------
  if (debug) {
    (window as unknown as { __cairn: unknown }).__cairn = {
      get phase() {
        return phase;
      },
      get stones() {
        return order.length;
      },
      get relay() {
        return relayState;
      },
      get brokers() {
        return relay?.states() ?? [];
      },
      get peers() {
        return peers.size;
      },
      get loaded() {
        return loaded;
      },
      note: () => $<HTMLElement>('[data-note]').textContent,
      arrive: (rec: StoneRecord) => addPlaced(rec, true),
      get sky() {
        return sky;
      },
      get cam() {
        return { ...cam };
      },
      get target() {
        return { ...target };
      },
      height: () => cairnHeight(),
      setSky(f: { hour?: number; weather?: Weather; doy?: number }) {
        Object.assign(forced, f);
        sky = skyAt(new Date(), forced);
        root.dataset.ink = sky.ink;
        layerKey = '';
      },
      /** Build a test cairn locally: only on an offline test hill, so nothing is published. */
      build(n: number, seed = 1) {
        if (!offline) return 'only with ?offline';
        let r = seed;
        const rand = () => {
          r = (r * 16807) % 2147483647;
          return r / 2147483647;
        };
        let added = 0;
        for (let i = 0; i < n; i++) {
          const stone = makeStone(Math.floor(rand() * 2 ** 31));
          const b = pileBounds();
          const x = (rand() - 0.5) * Math.min(2.2, b.maxX - b.minX) + (b.minX + b.maxX) / 2;
          const yTop = physics.surfaceBelow(x, b.top + 3);
          physics.pickUp(stone, { x, y: yTop + stone.r + 0.04, a: (rand() - 0.5) * 0.6 });
          physics.letGo();
          const res = physics.settleNow(12);
          const pose = physics.pose!;
          physics.drop();
          if (res !== 'rest' || Math.abs(pose.x) > KEEP_X) continue;
          addPlaced(
            {
              id: randomId(10),
              seed: stone.seed,
              x: +pose.x.toFixed(4),
              y: +pose.y.toFixed(4),
              a: +pose.a.toFixed(4),
              t: Date.now() - (n - i) * 3600000,
            },
            false,
          );
          added++;
        }
        return added;
      },
      pick: (i: number) => {
        if (phase === 'look') begin();
        pick(i);
      },
      begin,
      letGo,
      moveTo(x: number, y: number, a?: number) {
        target = { x, y, a: a ?? target.a };
      },
      peer(u: { sid: string; x: number; y: number; a: number; seed: number; held: boolean }) {
        const peer: Peer = {
          ...u,
          pose: { x: u.x, y: u.y, a: u.a },
          shown: { x: u.x, y: u.y, a: u.a },
          stone: makeStone(u.seed),
          seen: performance.now() + 3600000,
        };
        peers.set(u.sid, peer);
        updateLive();
      },
      light: (id: string) => spotlight(id, 60000),
      sound: {
        knock: (speed: number, mass: number) => sound.knock(speed, mass),
        plover: () => sound.ploverCall(),
        get on() {
          return sound.enabled;
        },
      },
      ids: () => order.map((p) => p.rec.id),
      panel,
    };
  }

  // ---- Go --------------------------------------------------------------------------------------------
  // Canvas text can't read a CSS variable, so resolve the page's serif first.
  const labelFont = getComputedStyle(root).getPropertyValue('--font-cairn').trim() || 'Georgia, serif';
  root.dataset.ink = sky.ink;
  new ResizeObserver(resize).observe(canvas);
  resize();
  setPhase('look');
  updateTally();
  requestAnimationFrame(frame);
}
