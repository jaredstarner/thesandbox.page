// A minimal MQTT 3.1.1 client over a WebSocket, written for this page: connect (with a last will),
// subscribe, publish at QoS 0 with or without the retain flag, keepalive pings, and reconnection
// with backoff. Retained messages are what give a static site memory: the broker keeps the last
// message on each topic and hands it to every new subscriber, so each stone lives on its own topic.

const enc = new TextEncoder();
const dec = new TextDecoder();

function str(s: string): number[] {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
}

function varLen(n: number): number[] {
  const out: number[] = [];
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    out.push(d);
  } while (n > 0);
  return out;
}

function packet(type: number, flags: number, body: number[] | Uint8Array): Uint8Array<ArrayBuffer> {
  const head = [(type << 4) | flags, ...varLen(body.length)];
  const out = new Uint8Array(head.length + body.length);
  out.set(head, 0);
  out.set(body, head.length);
  return out;
}

export interface Message {
  topic: string;
  payload: string;
  retained: boolean;
}

export type State = 'connecting' | 'open' | 'closed';

export interface ClientOptions {
  url: string;
  clientId: string;
  will?: { topic: string; payload: string };
  subscriptions: string[];
  onMessage: (m: Message) => void;
  onState?: (s: State) => void;
  /** Called after every (re)subscription is acknowledged. */
  onReady?: () => void;
}

export class MqttClient {
  private ws: WebSocket | null = null;
  private buf = new Uint8Array(0);
  private ping = 0;
  private retry = 0;
  private backoff = 2000;
  private packetId = 1;
  private pending = 0;
  private stopped = false;
  state: State = 'closed';

  constructor(private o: ClientOptions) {}

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    clearInterval(this.ping);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(packet(14, 0, []));
      } catch {
        /* closing anyway */
      }
    }
    this.ws?.close();
    this.ws = null;
    this.setState('closed');
  }

  private setState(s: State): void {
    if (this.state === s) return;
    this.state = s;
    this.o.onState?.(s);
  }

  private open(): void {
    if (this.stopped) return;
    this.setState('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.o.url, ['mqtt']);
    } catch {
      this.schedule();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.buf = new Uint8Array(0);
    const timeout = window.setTimeout(() => ws.close(), 9000);
    ws.onopen = () => {
      const flags = 0x02 | (this.o.will ? 0x04 : 0);
      const body = [...str('MQTT'), 4, flags, 0, 45, ...str(this.o.clientId)];
      if (this.o.will) body.push(...str(this.o.will.topic), ...str(this.o.will.payload));
      ws.send(packet(1, 0, body));
    };
    ws.onmessage = (ev) => {
      clearTimeout(timeout);
      this.feed(new Uint8Array(ev.data as ArrayBuffer));
    };
    ws.onclose = () => {
      clearTimeout(timeout);
      clearInterval(this.ping);
      if (this.ws === ws) this.ws = null;
      this.setState('closed');
      this.schedule();
    };
    ws.onerror = () => ws.close();
  }

  private schedule(): void {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.retry = window.setTimeout(() => this.open(), this.backoff * (0.75 + Math.random() * 0.5));
    this.backoff = Math.min(this.backoff * 2, 60000);
  }

  private feed(chunk: Uint8Array): void {
    const joined = new Uint8Array(this.buf.length + chunk.length);
    joined.set(this.buf);
    joined.set(chunk, this.buf.length);
    let off = 0;
    for (;;) {
      if (joined.length - off < 2) break;
      let mult = 1;
      let len = 0;
      let i = off + 1;
      let complete = false;
      // The remaining length: up to four bytes, seven bits each, high bit set while more follow.
      while (i < joined.length && mult <= 128 ** 3) {
        const d = joined[i++];
        len += (d & 127) * mult;
        mult *= 128;
        if (!(d & 128)) {
          complete = true;
          break;
        }
      }
      if (!complete || i + len > joined.length) break;
      this.handle(joined[off], joined.subarray(i, i + len));
      off = i + len;
    }
    this.buf = joined.slice(off);
  }

  private handle(head: number, body: Uint8Array): void {
    const type = head >> 4;
    if (type === 2) {
      // CONNACK
      if (body[1] !== 0) {
        this.ws?.close();
        return;
      }
      this.backoff = 2000;
      this.setState('open');
      clearInterval(this.ping);
      this.ping = window.setInterval(() => this.send(packet(12, 0, [])), 25000);
      if (this.o.subscriptions.length) {
        const id = this.nextId();
        this.pending = id;
        const subs: number[] = [];
        for (const t of this.o.subscriptions) subs.push(...str(t), 0);
        this.send(packet(8, 2, [id >> 8, id & 255, ...subs]));
      } else this.o.onReady?.();
    } else if (type === 9) {
      // SUBACK
      const id = (body[0] << 8) | body[1];
      if (id === this.pending) this.o.onReady?.();
    } else if (type === 3) {
      // PUBLISH; we only subscribe at QoS 0, so there is no packet id.
      const qos = (head >> 1) & 3;
      const tl = (body[0] << 8) | body[1];
      const topic = dec.decode(body.subarray(2, 2 + tl));
      const start = 2 + tl + (qos > 0 ? 2 : 0);
      if (body.length - start > 2048) return;
      const payload = dec.decode(body.subarray(start));
      try {
        this.o.onMessage({ topic, payload, retained: !!(head & 1) });
      } catch {
        /* a bad message from a stranger is not our problem */
      }
    }
  }

  private nextId(): number {
    this.packetId = (this.packetId % 65535) + 1;
    return this.packetId;
  }

  private send(p: Uint8Array<ArrayBuffer>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(p);
      return true;
    } catch {
      return false;
    }
  }

  publish(topic: string, payload: string, retain = false): boolean {
    if (this.state !== 'open') return false;
    return this.send(packet(3, retain ? 1 : 0, [...str(topic), ...enc.encode(payload)]));
  }
}
