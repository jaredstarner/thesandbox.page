// The night: who is where, what the ice is doing, and what the page says about it.
import { drawChart, type Crossing } from './_chart';
import { SHORE, THICK, makeLake, sample, type Lake } from './_lake';
import { toneFor } from './_plate';
import { SIDEWAYS, ZIPPER, makeSkater, recover, step, throwStone, type Input, type Skater } from './_skate';
import { Sound } from './_sound';
import { Trace } from './_trace';
import { View, type Camera, type Look, type Sprite } from './_view';
import { explain } from './_why';

type State = 'intro' | 'down' | 'skate' | 'under' | 'edge' | 'arrived' | 'chart' | 'error';

interface Flight {
  x: number;
  z: number;
  heading: number;
  born: number;
  hops: { r: number; t: number }[];
}

const EYE = 1.62;
const STONES = 12;
const PULLS = 5;

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const smooth = (a: number, b: number, v: number) => ease(clamp((v - a) / (b - a), 0, 1));
const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function start(root: HTMLElement) {
  const $ = <T extends HTMLElement = HTMLElement>(name: string) => root.querySelector<T>(`[data-${name}]`)!;
  let state: State = 'intro';
  const go = (next: State) => {
    state = next;
    root.dataset.state = next;
  };

  let view: View;
  try {
    view = new View($<HTMLCanvasElement>('view'));
  } catch (error) {
    go('error');
    $('error').textContent = error instanceof Error ? error.message : String(error);
    return;
  }

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const sound = new Sound();
  const trace = new Trace($<HTMLCanvasElement>('note'));
  const cam: Camera = { x: 0, y: 2.1, z: 0, heading: 0, pitch: -0.1, roll: 0, fov: 0.9 };
  const look: Look = { time: 0, night: 0.3, glow: 0, lamp: 0.3, sun: [1, 0], hole: [0, 0, 0], wet: 0 };
  const input: Input = { push: false, brake: false, steer: 0 };
  const keys = new Set<string>();
  const pointer = { down: false, steer: 0, live: false };

  // Nobody has crossed tonight's lake. Tomorrow there is another.
  let number = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  let lake: Lake;
  let me: Skater;
  let crossing: Crossing;
  let clock = 0;
  let since = 0;
  let began = 0;
  let late = 0;
  let stones = STONES;
  let flights: Flight[] = [];
  let resting: { x: number; z: number }[] = [];
  let blade: { x: number; z: number; foot: number; u: number } | null = null;
  let nextTick = 0;
  let nextBoom = 0;
  let nextOwl = 0;
  let nextScrape = 0;
  let pulls = 0;
  let pullAt = 0;
  let from: Camera = { ...cam };
  let finished = false;
  const said = new Set<string>();

  // ---- words ---------------------------------------------------------------

  let quiet = 0;
  const say = (text: string, hold = 5, once = '') => {
    if (once) {
      if (said.has(once)) return;
      if (clock < quiet) return;
      said.add(once);
    }
    const line = $('say');
    line.textContent = text;
    line.classList.add('on');
    quiet = clock + hold;
  };

  // ---- cracks --------------------------------------------------------------

  /** Run a crack out from a point; it wanders, and stops at the shore or the water. */
  function runCrack(
    x: number,
    z: number,
    heading: number,
    length: number,
    o: { step: number; wander: number; speed: number; flash: number; bright: number; delay?: number; fork?: number },
  ) {
    let a = heading;
    let drift = 0;
    let u = 0;
    let ax = x;
    let az = z;
    const born = clock + (o.delay ?? 0);
    while (u < length) {
      const l = Math.min(o.step * (0.6 + Math.random() * 0.8), length - u + 0.01);
      drift = drift * 0.7 + (Math.random() - 0.5) * o.wander;
      a += drift * 0.5;
      const kink = a + (Math.random() - 0.5) * o.wander * 1.6;
      const bx = ax + Math.cos(kink) * l;
      const bz = az + Math.sin(kink) * l;
      const ice = sample(lake.field, bx, bz, THICK);
      if (ice < 1 || sample(lake.field, bx, bz, SHORE) < 1) break;
      const taper = smooth(length, length * 0.6, u);
      view.addRibbon({
        ax,
        az,
        bx,
        bz,
        u0: u,
        u1: u + l,
        born,
        speed: calm.matches ? 1e5 : o.speed,
        depth: (ice / 100) * (0.35 + 0.6 * taper),
        bright: o.bright * (0.3 + 0.7 * taper),
        flash: calm.matches ? 0 : o.flash,
        width: 0.0025,
      });
      if (o.fork && Math.random() < o.fork)
        runCrack(bx, bz, a + (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.5), (length - u) * 0.35, {
          ...o,
          delay: (o.delay ?? 0) + u / o.speed,
          fork: 0,
        });
      u += l;
      ax = bx;
      az = bz;
    }
  }

  const bearing = (x: number, z: number) => Math.sin(turn(me.heading, Math.atan2(z - me.z, x - me.x)));

  function iceUnderfoot(dt: number) {
    if (clock < nextTick || me.speed < 0.15) return;
    const danger = smooth(ZIPPER + 0.4, 3, me.ice);
    if (danger <= 0) {
      nextTick = clock + 0.2;
      return;
    }
    nextTick = clock + mix(0.62, 0.11, danger) * (0.5 + Math.random()) + dt;
    const side = me.ice < SIDEWAYS && Math.random() < 0.7;
    const a = side
      ? me.heading + (Math.random() < 0.5 ? -1 : 1) * (Math.PI / 2 - 0.7 * Math.random())
      : me.heading + (Math.random() < 0.6 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.5;
    const ahead = 0.8 + Math.random() * 2.2 + me.speed * 0.25;
    const x = me.x + Math.cos(me.heading) * ahead;
    const z = me.z + Math.sin(me.heading) * ahead;
    runCrack(x, z, a, (side ? 3 : 2) + Math.random() * 6 * (0.4 + danger), {
      step: 0.3,
      wander: 0.5,
      speed: 46,
      flash: 0.5,
      bright: 0.85,
      fork: side ? 0.2 : 0.08,
    });
    sound.tick(me.ice, 0.05 + 0.09 * danger);
    if (side) say('Cracks to the sides now. Turn round.', 3.5, 'side');
    else say('Cracks running ahead of you: the ice is getting thin.', 4.5, 'zipper');
  }

  /** The cold shrinks the whole sheet until it splits somewhere. */
  function settle() {
    if (clock < nextBoom) return;
    nextBoom = clock + 13 + Math.random() * 20;
    for (let i = 0; i < 12; i++) {
      const a = me.heading + (Math.random() - 0.5) * 1.1;
      const r = 14 + Math.random() * 70;
      const x = me.x + Math.cos(a) * r;
      const z = me.z + Math.sin(a) * r;
      if (sample(lake.field, x, z, SHORE) < 12) continue;
      const ice = sample(lake.field, x, z, THICK);
      if (ice < 4) continue;
      const along = me.heading + Math.PI / 2 + (Math.random() - 0.5) * 1.5;
      for (const way of [along, along + Math.PI])
        runCrack(x, z, way, 60 + Math.random() * 130, {
          step: 1.7,
          wander: 0.34,
          speed: 230,
          flash: 1.1,
          bright: 0.9,
          fork: 0.05,
        });
      sound.boom(60 + r * 3.2, ice, bearing(x, z) * 0.8);
      say('That was the whole lake. Cold ice shrinks until it splits. It sounds worse than it is.', 6, 'boom');
      return;
    }
  }

  // ---- blades and stones ---------------------------------------------------

  function scratch() {
    const foot = Math.floor(me.stride / Math.PI) % 2 ? 1 : -1;
    const across = foot * (0.1 + 0.07 * Math.abs(Math.sin(me.stride)) * (input.push ? 1 : 0));
    const x = me.x - Math.sin(me.heading) * across;
    const z = me.z + Math.cos(me.heading) * across;
    if (blade && blade.foot === foot) {
      const l = Math.hypot(x - blade.x, z - blade.z);
      if (l < 0.42) return;
      if (l < 3)
        view.addRibbon({
          ax: blade.x,
          az: blade.z,
          bx: x,
          bz: z,
          u0: blade.u,
          u1: blade.u + l,
          born: clock - 1,
          speed: 1e6,
          depth: 0,
          bright: 0.5,
          flash: 0,
          width: me.snow > 0.5 ? 0.01 : 0.0018,
        });
      blade = { x, z, foot, u: blade.u + l };
    } else blade = { x, z, foot, u: me.travelled };
  }

  function toss() {
    if (state !== 'skate') return;
    sound.wake();
    if (stones <= 0) {
      say('No stones left. Listen to your skates.', 3.5);
      return;
    }
    stones--;
    $('stones').textContent = String(stones);
    const hops = throwStone(me.x, me.z, me.heading, lake);
    flights.push({ x: me.x, z: me.z, heading: me.heading, born: clock, hops });
    for (const hop of hops) {
      const pan = bearing(hop.x, hop.z) * 0.6;
      if (hop.sounds) {
        sound.crack(hop.r + 3, hop.ice, 0.42 / (1 + hop.r / 45), pan, hop.t);
        for (let i = 0; i < 6; i++)
          runCrack(hop.x, hop.z, (i / 6) * 6.28 + Math.random() * 0.7, 0.16 + Math.random() * 0.5, {
            step: 0.16,
            wander: 0.5,
            speed: 30,
            flash: 2.2,
            bright: 0.9,
            delay: hop.t,
          });
        trace.mark(me.travelled + hop.r, toneFor(hop.ice), clock + hop.t);
        crossing.soundings.push({ x: hop.x, z: hop.z });
      } else if (sample(lake.field, hop.x, hop.z, SHORE) > 0) {
        sound.plop(hop.t);
        trace.mark(me.travelled + hop.r, 0, clock + hop.t);
      }
    }
    said.add('stone');
  }

  // ---- going through -------------------------------------------------------

  function fallIn() {
    crossing.swims.push({ x: me.x, z: me.z });
    look.hole = [me.x, me.z, 0.95];
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * 6.28 + Math.random() * 0.4;
      runCrack(me.x + Math.cos(a) * 0.95, me.z + Math.sin(a) * 0.95, a, 1.6 + Math.random() * 5, {
        step: 0.26,
        wander: 0.5,
        speed: 40,
        flash: 1,
        bright: 0.9,
        fork: 0.1,
      });
    }
    sound.rest();
    sound.splash();
    sound.setUnder(true);
    from = { ...cam };
    since = clock;
    pulls = 0;
    input.push = false;
    $('say').classList.remove('on');
    $('depth').textContent = `${Math.max(me.ice, 0.5).toFixed(1)} centimetres.`;
    go('under');
  }

  function pull() {
    if (state !== 'edge' || clock - pullAt < 0.28) return;
    sound.wake();
    pulls++;
    pullAt = clock;
    sound.claw();
    const back = Math.atan2(me.safe.z - me.z, me.safe.x - me.x);
    const reach = 0.7 + pulls * 0.36;
    for (const s of [-0.22, 0.22]) {
      const x = me.x + Math.cos(back) * (reach + 0.55) - Math.sin(back) * s;
      const z = me.z + Math.sin(back) * (reach + 0.55) + Math.cos(back) * s;
      runCrack(x, z, back + Math.PI, 0.3, { step: 0.1, wander: 0.2, speed: 10, flash: 1.4, bright: 1 });
    }
    $('pulls').style.setProperty('--done', String(pulls / PULLS));
    if (pulls >= PULLS) {
      from = { ...cam };
      recover(me, lake);
      since = clock;
      blade = null;
      trace.jump(me.travelled);
      go('down');
      say('Out. Roll, do not stand, and go back the way you came: that ice held you.', 6);
    }
  }

  // ---- a night -------------------------------------------------------------

  function setLake(n: number) {
    number = n;
    lake = makeLake(n);
    view.setLake(lake);
    me = makeSkater(lake);
    crossing = { track: [], soundings: [], swims: [], seconds: 0, thinnest: 99, metres: 0 };
    stones = STONES;
    $('stones').textContent = String(STONES);
    flights = [];
    resting = [];
    blade = null;
    late = 0;
    finished = false;
    delete root.dataset.crossed;
    look.hole = [0, 0, 0];
    trace.clear();
    const { start: a, end: b } = lake;
    const to = Math.atan2(b.z - a.z, b.x - a.x);
    look.sun = [Math.cos(to + 0.3), Math.sin(to + 0.3)];
    Object.assign(cam, onJetty());
  }

  function onJetty(): Camera {
    const { start: a, end: b } = lake;
    const x = a.x - a.dx * 0.2;
    const z = a.z - a.dz * 0.2;
    const narrow = innerWidth < innerHeight;
    return {
      x,
      z,
      y: 2.15,
      heading: Math.atan2(b.z - z, b.x - x) + (narrow ? 0.02 : -0.06),
      pitch: narrow ? -0.16 : -0.1,
      roll: 0,
      fov: fov(),
    };
  }

  const fov = () => mix(1.12, 0.88, smooth(0.6, 1.5, innerWidth / Math.max(innerHeight, 1)));

  function standing(): Camera {
    return { x: me.x, z: me.z, y: EYE, heading: me.heading, pitch: -0.15, roll: 0, fov: fov() };
  }

  const blend = (a: Camera, b: Camera, t: number) => {
    const k = ease(clamp(t, 0, 1));
    cam.x = mix(a.x, b.x, k);
    cam.y = mix(a.y, b.y, k);
    cam.z = mix(a.z, b.z, k);
    cam.heading = a.heading + turn(a.heading, b.heading) * k;
    cam.pitch = mix(a.pitch, b.pitch, k);
    cam.roll = mix(a.roll, b.roll, k);
    cam.fov = mix(a.fov, b.fov, k);
  };

  function setOff() {
    sound.wake();
    said.clear();
    from = { ...cam };
    since = clock;
    began = clock;
    nextBoom = clock + 17;
    nextOwl = clock + 26;
    go('down');
    root.focus({ preventScroll: true });
  }

  function arrive() {
    finished = true;
    root.dataset.crossed = '';
    crossing.seconds = clock - began;
    crossing.metres = me.travelled;
    sound.rest();
    input.push = false;
    from = { ...cam };
    since = clock;
    $('say').classList.remove('on');
    go('arrived');
  }

  function showChart() {
    const { seconds, thinnest, metres, swims } = crossing;
    $('verdict').textContent = swims.length ? 'Across, and wet.' : 'Across, and dry.';
    $('time').textContent = `${Math.floor(seconds / 60)} min ${String(Math.round(seconds % 60)).padStart(2, '0')} s`;
    $('metres').textContent = `${Math.round(metres).toLocaleString('en')} m`;
    $('thinnest').textContent = `${thinnest.toFixed(1)} cm, ${Math.round(toneFor(thinnest))} Hz`;
    $('swims').textContent = swims.length === 0 ? 'never' : swims.length === 1 ? 'once' : `${swims.length} times`;
    go('chart');
    chart.draw(lake, crossing);
    $<HTMLButtonElement>('hear').focus({ preventScroll: true });
  }

  const chart = drawChart($<HTMLCanvasElement>('chart-map'));
  let stopSong: (() => void) | null = null;
  const hush = () => {
    stopSong?.();
    stopSong = null;
    $('hear').textContent = 'Hear your crossing';
  };

  // ---- one frame -----------------------------------------------------------

  function steer() {
    const left = keys.has('ArrowLeft') || keys.has('KeyA');
    const right = keys.has('ArrowRight') || keys.has('KeyD');
    const keyed = left || right || keys.has('ArrowUp') || keys.has('KeyW');
    input.push = pointer.down || keys.has('ArrowUp') || keys.has('KeyW');
    input.brake = keys.has('ArrowDown') || keys.has('KeyS');
    input.steer = keyed && !pointer.down ? Number(right) - Number(left) : pointer.live ? pointer.steer : 0;
  }

  function skate(dt: number) {
    steer();
    const parts = Math.max(Math.ceil(dt / (1 / 90)), 1);
    for (let i = 0; i < parts; i++) {
      const event = step(me, input, lake, dt / parts);
      if (event === 'stroke') sound.stroke(me.ice, Math.floor(me.stride / Math.PI) % 2 === 1, me.snow);
      if (event === 'through') {
        crossing.thinnest = Math.min(crossing.thinnest, Math.max(me.ice, 0.5));
        fallIn();
        return;
      }
    }
    if (me.speed > 0.3) crossing.thinnest = Math.min(crossing.thinnest, me.ice);
    const last = crossing.track[crossing.track.length - 1];
    if (!last || Math.hypot(last.x - me.x, last.z - me.z) > 2) crossing.track.push({ x: me.x, z: me.z, ice: me.ice });
    sound.skate(me.ice, me.speed, input.push, me.snow);
    if (input.brake && me.speed > 1 && clock > nextScrape) {
      sound.scrape(me.speed);
      nextScrape = clock + 0.11;
    }
    scratch();
    iceUnderfoot(dt);
    settle();
    if (clock > nextOwl) {
      nextOwl = clock + 45 + Math.random() * 50;
      sound.owl(Math.random() < 0.5 ? -0.8 : 0.8);
    }

    const sway = calm.matches ? 0 : Math.min(me.speed / 5, 1) * (input.push ? 1 : 0.25);
    const wave = Math.sin(me.stride);
    const to: Camera = {
      x: me.x - Math.sin(me.heading) * wave * 0.15 * sway,
      z: me.z + Math.cos(me.heading) * wave * 0.15 * sway,
      y: EYE - 0.05 * Math.abs(Math.cos(me.stride)) * sway - 0.07 * Math.min(me.strain, 1),
      heading: me.heading + wave * 0.012 * sway,
      pitch: -0.15 + 0.035 * Math.min(me.speed / 8, 1),
      roll: calm.matches ? 0 : me.lean * -0.075 * Math.min(me.speed / 5, 1) + wave * 0.014 * sway,
      fov: fov() + 0.05 * Math.min(me.speed / 8, 1),
    };
    const k = 1 - Math.exp(-dt * 14);
    cam.x = mix(cam.x, to.x, 1 - Math.exp(-dt * 40));
    cam.z = mix(cam.z, to.z, 1 - Math.exp(-dt * 40));
    cam.y = mix(cam.y, to.y, k);
    cam.heading += turn(cam.heading, to.heading) * (1 - Math.exp(-dt * 30));
    cam.pitch = mix(cam.pitch, to.pitch, k);
    cam.roll = mix(cam.roll, to.roll, k);
    cam.fov = mix(cam.fov, to.fov, k);

    const away = Math.hypot(me.x - lake.end.x, me.z - lake.end.z);
    $('far').textContent = `${Math.max(Math.round(away / 5) * 5, 5)} m`;
    const aside = turn(me.heading, Math.atan2(lake.end.z - me.z, lake.end.x - me.x));
    $('bearing').style.setProperty('--turn', `${aside.toFixed(3)}rad`);
    if (!finished) {
      coach(away);
      if (away < 6.5) arrive();
    }
  }

  function coach(away: number) {
    const t = clock - began;
    if (t < 2.4) return;
    if (me.speed < 0.2 && t < 12)
      return say(
        matchMedia('(pointer: coarse)').matches
          ? 'Hold a thumb on the ice to skate. Slide it to steer.'
          : 'Hold the mouse button to skate, and move it to steer. Or use the arrow keys.',
        4,
        'how',
      );
    if (me.travelled > 14) say('Nine centimetres here. Remember this note.', 4.5, 'nine');
    if (me.snow > 0.6) say('Snow hides the ice, and muffles it.', 4, 'snow');
    if (said.has('nine') && me.ice < 6.7) say('The note is climbing. The ice is thinning.', 4.5, 'climb');
    if (said.has('zipper') && me.ice > 5.4)
      say('Follow the edge of it. Somewhere the note comes down again, and there the ice will hold you.', 7, 'edge');
    if (me.travelled > 85 && stones === STONES)
      say('Throw a stone ahead, with Space or the button. Each bounce plays the ice it lands on.', 7, 'stone');
    if (away < 120) say('Nearly there. Look for the lamp on the jetty.', 4, 'near');
  }

  const sprites: Sprite[] = [];
  function dress() {
    sprites.length = 0;
    const { timber } = view;
    if (!timber) return;
    const flicker = calm.matches ? 1 : 1 + 0.05 * Math.sin(clock * 9) + 0.04 * Math.sin(clock * 23.7);
    const [lx, ly, lz] = timber.lantern;
    const far = Math.hypot(cam.x - lx, cam.z - lz);
    const halo = 0.9 + far * 0.016;
    sprites.push({ x: lx, y: ly, z: lz, size: halo, r: 2.6 * flicker, g: 1.2 * flicker, b: 0.36 * flicker, a: 0 });
    sprites.push({ x: lx, y: ly, z: lz, size: 0.16 + far * 0.0022, r: 3, g: 1.9, b: 0.9, a: 0 });
    for (const [x, y, z] of timber.windows)
      sprites.push({ x, y, z, size: 1.5 + far * 0.006, r: 0.9, g: 0.42, b: 0.12, a: 0 });
    const [cx, cy, cz] = timber.chimney;
    const dim = 0.028 + 0.11 * (1 - look.night) ** 2 + 0.02 * look.glow;
    for (let i = 0; i < 14; i++) {
      const t = (i / 14 + clock * 0.035) % 1;
      const thin = 0.4 * (1 - t) * Math.min(t * 8, 1);
      sprites.push({
        x: cx + t * 5 + Math.sin(t * 9 + i) * 0.3,
        y: cy + t * 7.5,
        z: cz + t * 2,
        size: 0.35 + t * 1.9,
        r: dim * 1.5 * thin,
        g: dim * 1.5 * thin,
        b: dim * 1.75 * thin,
        a: thin,
      });
    }
    // Open water smokes in the cold.
    for (const [i, p] of lake.open.entries()) {
      const d = Math.hypot(p.x - cam.x, p.z - cam.z);
      const breath = 0.5 + 0.5 * Math.sin(clock * 0.21 + i * 2.4);
      const a = 0.16 * breath * smooth(3, 14, d);
      const s = 2 + (i % 5) * 0.7;
      sprites.push({
        x: p.x + Math.sin(clock * 0.08 + i) * 2.5,
        y: 0.35 + breath * 0.7,
        z: p.z + Math.cos(clock * 0.06 + i * 1.7) * 2.5,
        size: s,
        r: dim * 1.5 * a,
        g: dim * 1.75 * a,
        b: dim * 2.1 * a,
        a: -a,
      });
    }
    flights = flights.filter((f) => {
      const t = clock - f.born;
      const { hops } = f;
      let i = 0;
      while (i < hops.length && hops[i].t < t) i++;
      const a = i ? hops[i - 1] : { r: 0.6, t: 0 };
      const b = hops[i];
      const end = !b;
      const u = end ? 1 : (t - a.t) / (b.t - a.t);
      const r = end ? a.r : mix(a.r, b.r, u);
      const up = end ? 0 : i ? 4 * u * (1 - u) * (b.r - a.r) * 0.035 : mix(1.15, 0, u * u);
      const x = f.x + Math.cos(f.heading) * r;
      const z = f.z + Math.sin(f.heading) * r;
      if (end) {
        if (sample(lake.field, x, z, THICK) > 1 && sample(lake.field, x, z, SHORE) > 0) resting.push({ x, z });
        return false;
      }
      sprites.push({ x, y: 0.04 + up, z, size: 0.045, r: 0.05, g: 0.055, b: 0.06, a: 2 });
      return true;
    });
    for (const s of resting)
      if (Math.hypot(s.x - cam.x, s.z - cam.z) < 60)
        sprites.push({ x: s.x, y: 0.035, z: s.z, size: 0.045, r: 0.045, g: 0.05, b: 0.055, a: 2 });
  }

  let before = 0;
  let slow = 0;
  let frames = 0;
  function frame(ms: number) {
    requestAnimationFrame(frame);
    const gap = before ? ms - before : 16;
    before = ms;
    const dt = Math.min(gap / 1000, 0.05);
    clock += dt;
    look.time = clock;

    // Draw fewer pixels if the machine can't keep up.
    if (gap < 200) {
      slow = mix(slow, gap, 0.05);
      if (++frames > 70 && slow > 24 && view.scale > 0.45) {
        view.scale *= 0.84;
        frames = 0;
        slow = 14;
      }
    }

    const t = clock - since;
    if (state === 'intro') {
      const home = onJetty();
      Object.assign(cam, home);
      if (!calm.matches) {
        cam.heading += Math.sin(clock * 0.13) * 0.014;
        cam.y += Math.sin(clock * 0.9) * 0.006;
      }
    } else if (state === 'down') {
      const long = from.y > 1 ? 2.1 : 1.3;
      blend(from, standing(), t / long);
      if (t > long) {
        blade = null;
        go('skate');
      }
    } else if (state === 'skate') skate(dt);
    else if (state === 'under') {
      const back = Math.atan2(me.safe.z - me.z, me.safe.x - me.x);
      if (t < 0.5) {
        cam.y = mix(from.y, -0.4, ease(t / 0.5));
        cam.pitch = mix(from.pitch, 0.25, ease(t / 0.5));
        look.wet = smooth(0.32, 0.5, t);
      } else if (t < 2.1) {
        look.wet = 1;
        cam.y = -0.4;
        cam.pitch = 0.25 + (calm.matches ? 0 : 0.05 * Math.sin(t * 3));
        cam.heading += turn(cam.heading, back) * (1 - Math.exp(-dt * 3));
      } else {
        const k = ease(clamp((t - 2.1) / 0.6, 0, 1));
        look.wet = 1 - k;
        cam.y = mix(-0.4, 0.2, k);
        cam.pitch = mix(0.25, 0.02, k);
        cam.roll = 0;
        cam.heading = cam.heading + turn(cam.heading, back) * k;
        if (k >= 1) {
          sound.setUnder(false);
          $('pulls').style.setProperty('--done', '0');
          pullAt = clock;
          go('edge');
          $<HTMLButtonElement>('pull').focus({ preventScroll: true });
        }
      }
      // Below the surface the mirror and the ice need a camera above it.
      cam.y = Math.max(cam.y, 0.12);
    } else if (state === 'edge') {
      const back = Math.atan2(me.safe.z - me.z, me.safe.x - me.x);
      const reach = pulls * 0.36;
      const k = 1 - Math.exp(-dt * 7);
      cam.x = mix(cam.x, me.x + Math.cos(back) * reach, k);
      cam.z = mix(cam.z, me.z + Math.sin(back) * reach, k);
      cam.y = 0.2 + 0.03 * pulls + (calm.matches ? 0 : 0.015 * Math.sin(clock * 2.1));
    } else if (state === 'arrived' || state === 'chart') {
      const { end } = lake;
      const spot: Camera = {
        x: end.x + end.dx * 5.6 - end.dz * 1.6,
        z: end.z + end.dz * 5.6 + end.dx * 1.6,
        y: EYE,
        heading: 0,
        pitch: 0.015,
        roll: 0,
        fov: fov(),
      };
      const [lx, , lz] = view.timber!.lantern;
      spot.heading = Math.atan2(lz - spot.z, lx - spot.x) + (innerWidth > innerHeight ? 0.2 : 0);
      blend(from, spot, t / 3.2);
      if (state === 'arrived' && t > 3.6) showChart();
    }

    // Night falls with time and with distance, whichever is further on.
    if (state !== 'intro') {
      const { start: a, end: b } = lake;
      const span = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
      const along = ((me.x - a.x) * (b.x - a.x) + (me.z - a.z) * (b.z - a.z)) / span;
      late = Math.max(late, clamp(Math.max((clock - began) / 230, along * 0.97), 0, 1));
    }
    look.night += (mix(0.3, 1, smooth(0, 0.62, late)) - look.night) * Math.min(dt * 1.5, 1);
    look.glow = smooth(0.55, 0.95, late) * (0.72 + 0.16 * Math.sin(clock * 0.17));
    const lamp = state === 'intro' ? 0.3 : state === 'arrived' || state === 'chart' ? 0.35 : 1;
    look.lamp += (lamp - look.lamp) * Math.min(dt * 1.6, 1);

    if (state !== 'skate' && state !== 'down') sound.rest();
    if (clock > quiet) $('say').classList.remove('on');
    dress();
    view.draw(cam, look, sprites);
    if (state === 'skate' || state === 'down') trace.draw(me.travelled, toneFor(me.ice), clock, me.speed);
    if (state === 'chart') chart.tick();
  }

  // ---- hands ---------------------------------------------------------------

  const surface = $('view');
  const aim = (e: PointerEvent) => {
    const half = Math.min(innerWidth / 2, e.pointerType === 'mouse' ? 620 : 190);
    const raw = clamp((e.clientX - innerWidth / 2) / half, -1, 1);
    const size = Math.max(Math.abs(raw) - 0.06, 0) / 0.94;
    pointer.steer = Math.sign(raw) * size ** 1.25;
    pointer.live = true;
  };
  surface.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    sound.wake();
    if (state === 'edge') return pull();
    if (state !== 'skate' && state !== 'down') return;
    e.preventDefault();
    root.focus({ preventScroll: true });
    try {
      surface.setPointerCapture(e.pointerId);
    } catch {}
    pointer.down = true;
    aim(e);
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || pointer.down) aim(e);
  });
  const lift = (e: PointerEvent) => {
    pointer.down = false;
    if (e.pointerType !== 'mouse') pointer.live = false;
  };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  surface.addEventListener('contextmenu', (e) => e.preventDefault());

  const STEERS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || $<HTMLDialogElement>('why').open) return;
    const button = e.target instanceof Element && e.target.closest('button, a, input');
    if (state === 'edge' && !button && (e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault();
      if (!e.repeat) pull();
      return;
    }
    if (state !== 'skate' && state !== 'down') return;
    if (STEERS.includes(e.code)) {
      e.preventDefault();
      sound.wake();
      keys.add(e.code);
      pointer.live = false;
    } else if (e.code === 'Space' && !button) {
      e.preventDefault();
      if (!e.repeat) toss();
    }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  const letGo = () => {
    keys.clear();
    pointer.down = false;
  };
  addEventListener('blur', letGo);
  document.addEventListener('visibilitychange', () => {
    letGo();
    sound.setHidden(document.hidden);
  });

  $('go').addEventListener('click', setOff);
  $('throw').addEventListener('click', () => {
    toss();
    root.focus({ preventScroll: true });
  });
  $('pull').addEventListener('click', pull);
  $('mute').addEventListener('click', () => {
    sound.wake();
    sound.setMuted(!sound.muted);
    $('mute').setAttribute('aria-pressed', String(!sound.muted));
    $('mute').textContent = sound.muted ? 'Sound off' : 'Sound on';
  });
  $('hear').addEventListener('click', () => {
    sound.wake();
    if (stopSong) {
      chart.stop();
      return hush();
    }
    const ice = crossing.track.map((p) => p.ice);
    const seconds = clamp(ice.length / 34, 6, 15);
    stopSong = sound.playback(ice, seconds);
    $('hear').textContent = 'Stop';
    chart.play(seconds, hush);
  });
  $('again').addEventListener('click', () => {
    chart.stop();
    hush();
    setLake(number + 1);
    setOff();
  });
  $('stay').addEventListener('click', () => {
    chart.stop();
    hush();
    me.speed = 0;
    me.lean = 0;
    me.heading = Math.atan2(lake.end.dz, lake.end.dx);
    me.x = lake.end.x + lake.end.dx * 8;
    me.z = lake.end.z + lake.end.dz * 8;
    from = { ...cam };
    since = clock;
    go('down');
    root.focus({ preventScroll: true });
  });
  $('map').addEventListener('click', () => {
    sound.rest();
    from = { ...cam };
    since = clock;
    showChart();
  });
  const dialog = $<HTMLDialogElement>('why');
  const why = explain(dialog, sound);
  for (const b of root.querySelectorAll('[data-open-why]'))
    b.addEventListener('click', () => {
      sound.wake();
      dialog.showModal();
      why.draw();
    });

  setLake(number);
  root.dataset.ready = '';
  requestAnimationFrame(frame);

  if (new URLSearchParams(location.search).has('debug'))
    Object.assign(window, {
      ice: {
        cam,
        look,
        view,
        sound,
        input,
        trace,
        get me() {
          return me;
        },
        get lake() {
          return lake;
        },
        get state() {
          return state;
        },
        get crossing() {
          return crossing;
        },
        setLake,
        toss,
        settle: () => {
          nextBoom = 0;
        },
        hold: (push: boolean, side = 0) => {
          pointer.down = push;
          pointer.live = true;
          pointer.steer = side;
        },
        put: (x: number, z: number, heading: number) => {
          Object.assign(me, { x, z, heading });
        },
        setLate: (v: number) => {
          late = v;
          look.night = mix(0.3, 1, smooth(0, 0.62, v));
        },
        arrive,
      },
    });
}
