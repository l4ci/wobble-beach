import type { Channel } from '../../../src/net/channel';
import { parseNetMsg, type NetMsg } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import type { FakeLink } from './fake-channel';

export interface LossyOptions {
  seed: number;
  /** Chance that one transmission of a message is lost; a function reads the step of that transmission, so a burst ends for the retries too. */
  loss: number | ((step: number) => number);
  /** One-way latency in steps; a function reads the current network step at send time and the sending end. Callers choose a step's duration. */
  latency: number | ((step: number, from: 0 | 1) => number);
  /** Retransmission timeout in steps. Each further loss of the same message doubles it (backoff). */
  rto: number;
}

export interface LossyLink extends FakeLink { readonly stats: { sent: number; lost: number; delayedBehind: number } }

/**
 * An ordered, reliable channel (what a DataChannel with `ordered: true` and no `maxRetransmits` promises) under packet
 * loss. A lost transmission is sent again after `rto`; the message and every message after it in the same direction
 * wait for it, even if their own transmissions got through (head-of-line blocking). Loss comes from a seeded rng, time
 * from `advance()`, so a run is repeatable and no timer is involved.
 */
export function lossyLink({ seed, loss, latency, rto }: LossyOptions): LossyLink {
  const rng = seededRng(seed);
  const listeners: [Array<(m: NetMsg) => void>, Array<(m: NetMsg) => void>] = [[], []];
  const lastDue: [number, number] = [0, 0];
  const stats = { sent: 0, lost: 0, delayedBehind: 0 };
  let now = 0;
  let inFlight: { due: number; to: 0 | 1; wire: string }[] = [];

  const end = (from: 0 | 1): Channel => ({
    send(msg) {
      const to = from === 0 ? 1 : 0;
      let sentAt = now, wait = rto;
      stats.sent++;
      while (rng.next() < (typeof loss === 'function' ? loss(sentAt) : loss)) { stats.lost++; sentAt += wait; wait *= 2; }
      let due = sentAt + (typeof latency === 'function' ? latency(now, from) : latency);
      if (due < lastDue[from]) { stats.delayedBehind++; due = lastDue[from]; }
      lastDue[from] = due;
      inFlight.push({ due, to, wire: JSON.stringify(msg) });
    },
    onMessage(cb) {
      listeners[from].push(cb);
      return () => { listeners[from].splice(listeners[from].indexOf(cb), 1); };
    },
  });

  return {
    ends: [end(0), end(1)], stats,
    advance() {
      now++;
      const due = inFlight.filter(m => m.due <= now);
      inFlight = inFlight.filter(m => m.due > now);
      for (const m of due) {
        const parsed = parseNetMsg(JSON.parse(m.wire));
        if (parsed) for (const cb of [...listeners[m.to]]) cb(parsed);
      }
    },
  };
}
