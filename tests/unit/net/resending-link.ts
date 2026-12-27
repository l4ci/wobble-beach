import type { Channel } from '../../../src/net/channel';
import { parseNetMsg, type NetMsg } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import type { FakeLink } from './fake-channel';

/** First wait before a resend and the longest one, as Chromium's DataChannel has them: a gap of 1 / 2 / 3 s stands for 1.1 / 2.8 / 5.7 s (docs/online.md). */
export const RESEND_MIN_MS = 400, RESEND_MAX_MS = 3000;
/** Messages that fit into one packet. */
const PER_PACKET = 12;
/** Reports of a hole after which it is sent again at once. */
const FAST_RESEND = 3;

export interface ResendingOptions {
  seed: number;
  /** Chance that a packet sent at `at` by `from` is lost. */
  loss: (at: number, from: 0 | 1) => number;
  /** One way of a packet in ms. */
  wayMs: (at: number, from: 0 | 1) => number;
}
export interface ResendingLink extends FakeLink { readonly stats: { packets: number; lost: number; resends: number } }

interface Chunk { seq: number; wire: string; missed: number }
interface Packet { due: number; to: 0 | 1; chunks: Chunk[]; /** Every message below it has arrived; the ones above it that have too. */ ack: number; beyond: number[] }

/**
 * An ordered, reliable channel over a path that loses packets, with one resend timer per direction as SCTP has: while nothing is
 * acknowledged its wait doubles up to `RESEND_MAX_MS`, and nothing new goes out in between. `lossyLink` decides the fate of a message
 * when it is sent and gives each its own endless doubling, so it cannot say when a path that was away for seconds carries again.
 * `advance()` is 1 ms.
 */
export function resendingLink({ seed, loss, wayMs }: ResendingOptions): ResendingLink {
  const rng = seededRng(seed), stats = { packets: 0, lost: 0, resends: 0 };
  let now = 0, inFlight: Packet[] = [];
  const side = () => ({ listeners: [] as ((m: NetMsg) => void)[], next: 0, open: [] as Chunk[], unsent: [] as Chunk[], timer: Infinity, wait: RESEND_MIN_MS, backedOff: false,
    expected: 0, early: new Map<number, string>() });
  const sides = [side(), side()] as const, lastDue = [0, 0];

  function transmit(from: 0 | 1, chunks: Chunk[]) {
    const s = sides[from];
    stats.packets++;
    if (chunks.length && s.timer === Infinity) s.timer = now + s.wait;
    if (rng.next() < loss(now, from)) { stats.lost++; return; }
    const due = lastDue[from] = Math.max(lastDue[from]!, now + wayMs(now, from));
    inFlight.push({ due, to: from === 0 ? 1 : 0, chunks: chunks.map(c => ({ ...c })), ack: s.expected, beyond: [...s.early.keys()] });
  }
  function acknowledged(at: 0 | 1, p: Packet) {
    const s = sides[at], before = s.open.length, oldest = s.open[0]?.seq, beyond = new Set(p.beyond), highest = Math.max(-1, ...p.beyond);
    s.open = s.open.filter(c => c.seq >= p.ack && !beyond.has(c.seq));
    if (s.open[0]?.seq !== oldest) { s.wait = RESEND_MIN_MS; s.timer = s.open.length ? now + s.wait : Infinity; }   // only the oldest one counts
    const again = s.open.filter(c => c.seq < highest && ++c.missed === FAST_RESEND);
    if (again.length) { stats.resends++; transmit(at, again.slice(0, PER_PACKET)); }
    if (s.backedOff && s.open.length < before) {
      s.backedOff = false;
      const rest = [...s.open, ...s.unsent];
      s.open = rest; s.unsent = [];
      for (let i = 0; i < rest.length; i += PER_PACKET) transmit(at, rest.slice(i, i + PER_PACKET));
    }
  }
  function arrive(p: Packet) {
    const s = sides[p.to];
    acknowledged(p.to, p);
    if (!p.chunks.length) return;
    for (const c of p.chunks) if (c.seq >= s.expected) s.early.set(c.seq, c.wire);
    const ready: string[] = [];
    for (let wire = s.early.get(s.expected); wire !== undefined; wire = s.early.get(s.expected)) { s.early.delete(s.expected++); ready.push(wire); }
    transmit(p.to, []);   // the acknowledgement
    for (const wire of ready) { const msg = parseNetMsg(JSON.parse(wire)); if (msg) for (const cb of [...s.listeners]) cb(msg); }
  }
  const end = (from: 0 | 1): Channel => ({
    send(msg) {
      const s = sides[from], chunk = { seq: s.next++, wire: JSON.stringify(msg), missed: 0 };
      if (s.backedOff) { s.unsent.push(chunk); return; }
      s.open.push(chunk); transmit(from, [chunk]);
    },
    onMessage(cb) { const { listeners } = sides[from]; listeners.push(cb); return () => { listeners.splice(listeners.indexOf(cb), 1); }; },
  });
  return {
    ends: [end(0), end(1)], stats,
    advance() {
      now++;
      const due = inFlight.filter(p => p.due <= now);
      inFlight = inFlight.filter(p => p.due > now);
      for (const p of due) arrive(p);
      for (const from of [0, 1] as const) {
        const s = sides[from];
        if (now < s.timer) continue;
        s.wait = Math.min(RESEND_MAX_MS, s.wait * 2); s.timer = now + s.wait; s.backedOff = true; stats.resends++;
        transmit(from, s.open.slice(0, PER_PACKET));
      }
    },
  };
}
