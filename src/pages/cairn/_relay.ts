// The hill's memory and its company, kept on two free public MQTT brokers at once. Each stone is a
// retained message on its own topic, so whoever arrives later is handed every stone; anyone here at
// the same moment hears presence messages (where your hand is, which stone you hold) that are never
// kept. Both brokers get everything and the page takes the union, so the cairn survives either one
// going down or forgetting. Everything arriving is from strangers, so it is checked hard.

import { MqttClient, type Message, type State } from './_mqtt';

export interface StoneRecord {
  id: string;
  seed: number;
  x: number;
  y: number;
  a: number;
  /** Unix milliseconds, from the placer's clock. */
  t: number;
}

export interface PeerUpdate {
  sid: string;
  x: number;
  y: number;
  a: number;
  seed: number;
  held: boolean;
}

export type RelayState = 'connecting' | 'open' | 'down';

const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081'];
const ROOT = 'thesandbox.page/cairn/1/';
const EARLIEST = Date.UTC(2026, 11, 1);
const ID = /^[a-z0-9]{6,16}$/;

export const ROOM = /^[a-z0-9-]{1,32}$/;

export function randomId(n = 10): string {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
}

const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null;

export function parseStone(id: string, payload: string): StoneRecord | null {
  if (!ID.test(id) || payload.length > 200 || payload[0] !== '{') return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(payload);
  } catch {
    return null;
  }
  if (o.i !== id) return null;
  const seed = num(o.s, 0, 2 ** 31 - 1);
  const x = num(o.x, -8, 8);
  const y = num(o.y, -3, 40);
  const a = num(o.a, -1000, 1000);
  const t = num(o.t, EARLIEST, Date.now() + 2 * 86400000);
  if (seed === null || !Number.isInteger(seed) || x === null || y === null || a === null || t === null) return null;
  return { id, seed, x, y, a, t };
}

function parsePeer(sid: string, payload: string): PeerUpdate | 'bye' | null {
  if (!ID.test(sid) || payload.length > 160) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(payload);
  } catch {
    return null;
  }
  if (o.bye === 1) return 'bye';
  const x = num(o.x, -12, 12);
  const y = num(o.y, -4, 40);
  const a = num(o.a, -1000, 1000);
  const seed = num(o.s, 0, 2 ** 31 - 1);
  if (x === null || y === null || a === null || seed === null) return null;
  return { sid, x, y, a, seed, held: o.h === 1 };
}

export interface RelayHandlers {
  onStone: (rec: StoneRecord, live: boolean) => void;
  onPeer: (p: PeerUpdate) => void;
  onPeerGone: (sid: string) => void;
  onState: (s: RelayState) => void;
  /** The first broker has delivered what it remembers. */
  onLoaded: () => void;
}

export class Relay {
  readonly sid = randomId(10);
  private clients: MqttClient[] = [];
  private known = new Set<string>();
  private loadedTimer = 0;
  private loaded = false;
  private queueKey: string;
  private base: string;

  constructor(
    readonly room: string,
    private h: RelayHandlers,
  ) {
    this.base = ROOT + room + '/';
    this.queueKey = 'cairn:queue:' + room;
  }

  start(): void {
    const will = { topic: this.base + 'p/' + this.sid, payload: '{"bye":1}' };
    for (const url of BROKERS) {
      const c = new MqttClient({
        url,
        clientId: 'tsp-cairn-' + randomId(8),
        will,
        subscriptions: [this.base + 's/+', this.base + 'p/+'],
        onMessage: (m) => this.message(m),
        onState: () => this.reportState(),
        onReady: () => this.ready(),
      });
      this.clients.push(c);
      c.start();
    }
    this.reportState();
    // If no broker answers, the hill is quiet but still works.
    window.setTimeout(() => this.finishLoad(), 6000);
  }

  /** Each broker's connection state, for the debug handle. */
  states(): string[] {
    return this.clients.map((c) => c.state);
  }

  stop(): void {
    this.leave();
    for (const c of this.clients) c.stop();
  }

  private reportState(): void {
    const states: State[] = this.clients.map((c) => c.state);
    const s: RelayState = states.includes('open') ? 'open' : states.includes('connecting') ? 'connecting' : 'down';
    this.h.onState(s);
  }

  private ready(): void {
    this.flushQueue();
    // Retained messages come straight after the subscription; wait for a lull.
    clearTimeout(this.loadedTimer);
    this.loadedTimer = window.setTimeout(() => this.finishLoad(), 900);
  }

  private finishLoad(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.h.onLoaded();
  }

  private message(m: Message): void {
    if (!m.topic.startsWith(this.base)) return;
    const rest = m.topic.slice(this.base.length);
    if (rest.startsWith('s/')) {
      const rec = parseStone(rest.slice(2), m.payload);
      if (!rec || this.known.has(rec.id)) return;
      this.known.add(rec.id);
      if (!this.loaded && m.retained) {
        clearTimeout(this.loadedTimer);
        this.loadedTimer = window.setTimeout(() => this.finishLoad(), 700);
      }
      this.h.onStone(rec, !m.retained);
    } else if (rest.startsWith('p/')) {
      const sid = rest.slice(2);
      if (sid === this.sid) return;
      const p = parsePeer(sid, m.payload);
      if (p === 'bye') this.h.onPeerGone(sid);
      else if (p) this.h.onPeer(p);
    }
  }

  /** Put a stone on the hill for good. Kept locally until a broker takes it. */
  place(rec: StoneRecord): void {
    this.known.add(rec.id);
    const queue = this.readQueue().filter((r) => r.id !== rec.id);
    queue.push(rec);
    this.writeQueue(queue);
    this.flushQueue();
  }

  private flushQueue(): void {
    const queue = this.readQueue();
    if (!queue.length) return;
    let sent = false;
    for (const rec of queue) {
      const payload = JSON.stringify({ i: rec.id, s: rec.seed, x: rec.x, y: rec.y, a: rec.a, t: rec.t });
      for (const c of this.clients) if (c.publish(this.base + 's/' + rec.id, payload, true)) sent = true;
    }
    if (sent) this.writeQueue([]);
  }

  /** Stones placed here but not yet handed to a broker. */
  readQueue(): StoneRecord[] {
    try {
      const raw = JSON.parse(localStorage.getItem(this.queueKey) ?? '[]') as unknown[];
      return raw.filter((r): r is StoneRecord => !!r && typeof r === 'object' && 'id' in r) as StoneRecord[];
    } catch {
      return [];
    }
  }

  private writeQueue(q: StoneRecord[]): void {
    try {
      if (q.length) localStorage.setItem(this.queueKey, JSON.stringify(q));
      else localStorage.removeItem(this.queueKey);
    } catch {
      /* private mode */
    }
  }

  presence(p: { x: number; y: number; a: number; seed: number; held: boolean }): void {
    const payload = JSON.stringify({
      x: +p.x.toFixed(3),
      y: +p.y.toFixed(3),
      a: +p.a.toFixed(3),
      s: p.seed,
      h: p.held ? 1 : 0,
    });
    for (const c of this.clients) c.publish(this.base + 'p/' + this.sid, payload);
  }

  leave(): void {
    for (const c of this.clients) c.publish(this.base + 'p/' + this.sid, '{"bye":1}');
  }
}
