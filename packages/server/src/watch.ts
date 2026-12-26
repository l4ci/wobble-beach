import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { WATCH_DELAY_MS, WATCH_SEND_TICKS, type WatchHead, type WatchInputs, type WatchPlayerMsg, type WatchServerMsg } from '@wobble/shared';
import { FRAME_RECORD_BYTES, inputFrames, LIVE_INPUT_BOUNDS, scanInputBody, writeFrameRecord } from '@wobble/shared/match';
import type { Member, RoomView } from './rooms';

const PAIR_BYTES = 2 * FRAME_RECORD_BYTES;
/** A part arrives up to this long after its first tick was played, so it waits the rest of the delay here. */
const HOLD_MS = WATCH_DELAY_MS - WATCH_SEND_TICKS * 1000 / 60;
/** After the match: the last parts are still on their way at first, and nothing waits longer than the second value. */
const TAIL_MIN_MS = 1_000, TAIL_MAX_MS = 15_000;
/** Input log one match and all matches together may hold in memory. Finger play for two hours is about 2 MB. */
const LOG_MAX_BYTES = 2 * 1024 * 1024, LOGS_MAX_BYTES = 64 * 1024 * 1024;
/** Unsent output one spectator may hold before the next part waits, and how long it may stay that way. */
const BUFFER_MAX_BYTES = 64 * 1024, STUCK_MAX_MS = 10_000;

/** One spectator's socket. */
export interface Viewer { send(raw: string): void; readonly buffered: number; close(): void }
export type OpenResult = 'ok' | 'not-found' | 'full';

export interface WatchHub {
  /** The rooms' `onRoom`. */
  room(code: string, room: RoomView | null): void;
  /** A watch message of `member`, who sits in room `code`. Ignored while nobody watches that match. */
  receive(code: string | undefined, member: Member, msg: WatchPlayerMsg): void;
  open(id: string, viewer: Viewer): OpenResult;
  leave(viewer: Viewer): void;
  /** Sends every viewer what is agreed on and old enough. */
  pump(): void;
  /** Random ids of the running matches anybody may watch. */
  ids(): string[];
}

type Seat = 'host' | 'guest';
const SEATS: readonly Seat[] = ['host', 'guest'];
interface Part { until: number; sum?: number; at: number; raw: string }
interface Stream {
  id: string; open: boolean; seats: Record<Seat, Member | null>;
  heads: Partial<Record<Seat, WatchHead>>;
  /** Host inputs up to tick `logged`; `records` are the frame records from `verified` on, which the guest has not confirmed yet. */
  parts: Part[]; logged: number; verified: number; records: Buffer;
  checks: Extract<WatchPlayerMsg, { t: 'watch-check' }>[];
  /** Next part and since when its output stands still, per viewer. */
  viewers: Map<Viewer, { next: number; stuck: number | null; head: boolean }>;
  bytes: number;
  /** When the match ended. */ closing: number | null;
}

const say = (viewer: Viewer, msg: WatchServerMsg): void => viewer.send(JSON.stringify(msg));

/** Matches as spectators see them: a growing input log per watched match, released only when both players sent the same and after the delay. In memory; a restart ends watching, not the match. */
export function createWatchHub(now: () => number, perMatch: number): WatchHub {
  const byRoom = new Map<string, Stream>(), streams = new Set<Stream>();
  let held = 0;

  function ask(s: Stream, seat: Seat, on = s.viewers.size > 0): void {
    if (on && seat === 'guest') s.checks = [];   // it starts again at `verified`
    s.seats[seat]?.send(on ? { t: 'watch', on, from: seat === 'host' ? s.logged : s.verified } : { t: 'watch', on });
  }
  function drop(s: Stream, reason: 'over' | 'unavailable'): void {
    for (const viewer of s.viewers.keys()) { say(viewer, { t: 'end', reason }); viewer.close(); }
    const asked = s.viewers.size > 0 && s.closing === null;
    s.viewers.clear(); streams.delete(s); held -= s.bytes;
    s.bytes = 0; s.parts = []; s.records = Buffer.alloc(0);
    if (asked) for (const seat of SEATS) ask(s, seat, false);
  }
  const create = (r: RoomView): Stream => {
    const s: Stream = { id: randomUUID(), open: r.open, seats: { host: null, guest: null }, heads: {}, parts: [], logged: 0, verified: 0, records: Buffer.alloc(0), checks: [], viewers: new Map(), bytes: 0, closing: null };
    streams.add(s);
    return s;
  };
  const agreed = (s: Stream): WatchHead | null => (s.heads.host && s.heads.guest ? s.heads.host : null);

  function add(s: Stream, { from, n, body, sum }: WatchInputs): void {
    if (from !== s.logged) return;   // sent before the last `watch`
    if (!scanInputBody(body, n, LIVE_INPUT_BOUNDS)) { drop(s, 'unavailable'); return; }
    const records = Buffer.alloc(n * PAIR_BYTES), view = new DataView(records.buffer, records.byteOffset, records.length);
    let at = 0;
    for (const pair of inputFrames(body, n)) for (const f of pair) { writeFrameRecord(view, at, f); at += FRAME_RECORD_BYTES; }
    const raw = JSON.stringify({ t: 'inputs', from, n, body, ...(sum === undefined ? {} : { sum }) } satisfies WatchServerMsg);
    s.records = Buffer.concat([s.records, records]);
    s.logged += n;
    s.parts.push({ until: s.logged, sum, at: now(), raw });
    const bytes = raw.length + records.length;
    s.bytes += bytes; held += bytes;
    if (s.bytes > LOG_MAX_BYTES || held > LOGS_MAX_BYTES) drop(s, 'unavailable');
  }
  /** Compares the inputs of the host with what the guest says it has, as far as both are here. */
  function verify(s: Stream): void {
    for (let c = s.checks[0]; c && c.from + c.n <= s.logged; c = s.checks[0]) {
      const end = c.from + c.n, size = c.n * PAIR_BYTES, sum = s.parts.find(p => p.until === end)?.sum;
      if (createHash('sha256').update(s.records.subarray(0, size)).digest('hex') !== c.digest || (sum !== undefined && c.sum !== undefined && sum !== c.sum)) { drop(s, 'unavailable'); return; }
      s.checks.shift(); s.records = Buffer.from(s.records.subarray(size)); s.verified = end;
      s.bytes -= size; held -= size;
    }
  }

  return {
    room(code, room) {
      const old = byRoom.get(code);
      if (!room?.running) {
        if (old) old.closing ??= now();   // stays in `byRoom`: its last parts come after this
        if (!room) byRoom.delete(code);
        return;
      }
      const s = old && old.closing === null ? old : create(room);
      byRoom.set(code, s);
      for (const seat of SEATS) {
        const member = room[seat];
        if (s.seats[seat] === member) continue;
        s.seats[seat] = member;
        if (streams.has(s)) ask(s, seat);
      }
    },
    receive(code, member, msg) {
      let s = byRoom.get(code ?? '');
      const seat = SEATS.find(name => s?.seats[name] === member);
      if (!s || !seat || !streams.has(s) || !s.viewers.size) return;
      if (msg.t === 'watch-head') {
        const known = s.heads[seat];
        if (known && known.seed !== msg.head.seed) {
          if (s.closing !== null) return;
          // A rematch, and the room never said that the match before it ended.
          const { seats, open } = s;
          drop(s, 'over');
          s = create({ ...seats, open, running: true }); s.seats = seats;
          byRoom.set(code!, s);
          return;
        }
        s.heads[seat] = msg.head;
        const { host, guest } = s.heads;
        if (host && guest && !isDeepStrictEqual(host, guest)) drop(s, 'unavailable');
      } else if (msg.t === 'watch-inputs') { if (seat === 'host') { add(s, msg); verify(s); } }
      else if (seat === 'guest' && msg.from === (s.checks.at(-1) ? s.checks.at(-1)!.from + s.checks.at(-1)!.n : s.verified) && s.checks.length < 2_000) { s.checks.push(msg); verify(s); }
    },
    open(id, viewer) {
      const s = [...streams].find(x => x.id === id && x.open && x.closing === null);
      if (!s) return 'not-found';
      if (s.viewers.size >= perMatch) return 'full';
      s.viewers.set(viewer, { next: 0, stuck: null, head: false });
      if (s.viewers.size === 1) for (const seat of SEATS) ask(s, seat);
      return 'ok';
    },
    leave(viewer) {
      for (const s of streams) if (s.viewers.delete(viewer) && !s.viewers.size && s.closing === null) for (const seat of SEATS) ask(s, seat);
    },
    pump() {
      const at = now();
      for (const s of streams) {
        const head = agreed(s);
        let released = s.parts.findIndex(p => p.until > s.verified || at < p.at + HOLD_MS);
        if (released < 0) released = s.parts.length;
        for (const [viewer, v] of s.viewers) {
          if (!head) break;
          if (!v.head) { v.head = true; say(viewer, { t: 'match', head }); }
          while (v.next < released && viewer.buffered <= BUFFER_MAX_BYTES) { viewer.send(s.parts[v.next++]!.raw); v.stuck = null; }
          if (v.next < released && at - (v.stuck ??= at) > STUCK_MAX_MS) { s.viewers.delete(viewer); viewer.close(); }
        }
        if (s.closing === null) continue;
        const all = s.verified === s.logged && [...s.viewers.values()].every(v => v.next === s.parts.length);
        if (at - s.closing >= (all ? TAIL_MIN_MS : TAIL_MAX_MS)) drop(s, 'over');
      }
    },
    ids: () => [...streams].filter(s => s.open && s.closing === null).map(s => s.id),
  };
}
