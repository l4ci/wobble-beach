import type { Channel } from '../../../src/net/channel';
import { unpack } from '../../../src/net/input-batch';
import { parseNetMsg, type NetMsg } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';

export interface LinkOptions {
  seed: number;
  /** Uniform latency in ticks, both ends inclusive. */
  minLatency?: number; maxLatency?: number;
  /** Share of messages that arrive 1–2 ticks later than their latency, which also reorders them. */
  jitter?: number;
  /** Share of messages delivered a second time, later. */
  duplicate?: number;
  /** Rewrites a message in flight, for the manipulation tests; sees every packed frame and checkpoint as a message of its own. */
  tamper?: (msg: NetMsg, from: 0 | 1) => NetMsg;
}

/** `fn` over every frame and checkpoint of a wire message, which stays one message. A checkpoint `fn` turns into something else is gone. */
export function eachPacked(msg: NetMsg, fn: (msg: NetMsg) => NetMsg): NetMsg {
  if (msg.t !== 'inputs') return fn(msg);
  const { t, tick, hurry } = msg, parts = unpack(msg).map(fn);
  const runs = parts.flatMap(m => (m.t === 'input' ? [{ frame: m.frame }] : [])), sum = parts.find(m => m.t === 'checksum');
  return { t, tick, runs, ...(sum ? { checkpoint: { tick: sum.tick, sum: sum.sum, inputs: sum.inputs } } : {}), ...(hurry ? { hurry } : {}) };
}

export interface FakeLink { ends: [Channel, Channel]; /** One tick of network time: delivers what is due. */ advance(): void }

/** Two connected channels with seeded latency. Messages cross as JSON and through `parseNetMsg`: what cannot survive that, or fails the guard, never arrives. */
export function fakeLink({ seed, minLatency = 1, maxLatency = 3, jitter = 0.1, duplicate = 0, tamper }: LinkOptions): FakeLink {
  const rng = seededRng(seed);
  const listeners: [Array<(m: NetMsg) => void>, Array<(m: NetMsg) => void>] = [[], []];
  let now = 0;
  let inFlight: { due: number; to: 0 | 1; wire: string }[] = [];

  const latency = () => minLatency + Math.floor(rng.next() * (maxLatency - minLatency + 1)) + (rng.next() < jitter ? 1 + Math.floor(rng.next() * 2) : 0);
  const end = (from: 0 | 1): Channel => ({
    send(msg) {
      const wire = JSON.stringify(tamper ? eachPacked(msg, m => tamper(m, from)) : msg);
      const to = from === 0 ? 1 : 0;
      inFlight.push({ due: now + latency(), to, wire });
      if (rng.next() < duplicate) inFlight.push({ due: now + latency() + 2, to, wire });
    },
    onMessage(cb) {
      listeners[from].push(cb);
      return () => { const at = listeners[from].indexOf(cb); if (at >= 0) listeners[from].splice(at, 1); };
    },
  });

  return {
    ends: [end(0), end(1)],
    advance() {
      now++;
      const due = inFlight.filter(m => m.due <= now);
      inFlight = inFlight.filter(m => m.due > now);
      for (const m of due) {
        const parsed = parseNetMsg(JSON.parse(m.wire));   // the receiver's guard, as in production: a message it drops never arrives
        if (parsed) for (const cb of [...listeners[m.to]]) cb(parsed);
      }
    },
  };
}

/** A channel the test drives by hand: nothing arrives until `deliver`, everything sent lands in `sent`, one entry per frame and checkpoint. */
export function handChannel(): Channel & { sent: NetMsg[]; deliver(msg: NetMsg): void } {
  const listeners: Array<(m: NetMsg) => void> = [];
  const sent: NetMsg[] = [];
  return {
    sent,
    send(msg) { sent.push(...unpack(msg)); },
    onMessage(cb) { listeners.push(cb); return () => { const at = listeners.indexOf(cb); if (at >= 0) listeners.splice(at, 1); }; },
    deliver(msg) {
      const parsed = parseNetMsg(JSON.parse(JSON.stringify(msg)));   // wire round trip plus the receiver's guard
      if (parsed) for (const cb of [...listeners]) cb(parsed);
    },
  };
}
