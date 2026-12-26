import { WATCH_CHECK_TICKS, WATCH_PART_TICKS, WATCH_SEND_TICKS, type ClientMsg, type WatchAsk, type WatchHead, type WatchRole } from '@wobble/shared/protocol';
import type { OnlineWatch, WatchLog } from '../../game/online-match';
import { FRAME_RECORD_BYTES, writeFrameRecord } from '../../sim/input-record';
import type { FramePair } from '../../sim/replay';
import { encodeInputBody } from '../../storage/input-body';

/** Shortest gap between two messages while this side catches up. */
const PART_GAP_MS = 100;
/** What inputs and checks may take of the 300 messages and 512 KiB the server allows the socket in any minute. The rest is for signalling and the score. */
const MINUTE_MS = 60_000, BUDGET_MESSAGES = 200, BUDGET_BYTES = 384 * 1024;
/** Longest input text of one message (the server takes 16 KiB), and room for the fields around it. */
const BODY_MAX = 12 * 1024, FIELDS_BYTES = 160;
/** The server waits this long for the last inputs of a match that is over. */
const REST_MS = 180_000;

/** What went out in the last minute. It belongs to the connection, so it outlives a match. */
export interface WatchBudget { take(bytes: number): boolean }
export function createWatchBudget(now: () => number): WatchBudget {
  const sent: { at: number; bytes: number }[] = [];
  let total = 0;
  return {
    take(bytes) {
      while (sent[0] && now() - sent[0].at >= MINUTE_MS) total -= sent.shift()!.bytes;
      if (sent.length >= BUDGET_MESSAGES || total + bytes > BUDGET_BYTES) return false;
      sent.push({ at: now(), bytes }); total += bytes;
      return true;
    },
  };
}

export interface WatchStreamPorts {
  side: 0 | 1;
  head(): WatchHead;
  /** What the server last asked on the current signaling socket; null: it cannot show matches. A new object is a new request. */
  asked(): WatchAsk | null;
  send(msg: ClientMsg): void;
  budget: WatchBudget;
  now(): number;
  later(run: () => void, ms: number): void;
  /** Who is signed in: null for nobody, undefined while that is not known. */
  account(): string | null | undefined;
  /** Tells the server over the account's own connection that this account has the seat `key`. */
  claim(key: string): void;
  /** Test switch: true sends to any server that can show matches, false never sends, null follows the server. */
  force: boolean | null;
}
export interface WatchStream extends OnlineWatch { /** Another match begins: what is left of this one is not sent any more. */ stop(): void }

async function digest(frames: readonly FramePair[]): Promise<string> {
  const records = new DataView(new ArrayBuffer(frames.length * 2 * FRAME_RECORD_BYTES));
  let at = 0;
  for (const pair of frames) for (const f of pair) { writeFrameRecord(records, at, f); at += FRAME_RECORD_BYTES; }
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', records)), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * This player's part of a watched match (#2895): one side sends the confirmed inputs of both, the other a digest of the same ticks,
 * so one changed client cannot show a match that was not played. The server says which side does what: the host starts with the
 * inputs, and the guest goes on with them when the host's connection to the server is lost. Until somebody watches, only who plays, the end and, from the
 * host, each point leave this device, for the list of running matches; nothing at all when the server cannot show matches.
 */
export function createWatchStream({ side, head, asked, send, budget, now, later, account, claim, force }: WatchStreamPorts): WatchStream {
  /** What this side sends, and how many ticks of it at a time. */
  let as: WatchRole = side === 0 ? 'inputs' : 'check';
  const every = (): number => (as === 'inputs' ? WATCH_SEND_TICKS : WATCH_CHECK_TICKS);
  let request: WatchAsk | null = null, on = false, next = 0, sentAt = -Infinity, told = '0:0', stopped = false;
  /** Whether the server heard that somebody is signed in here, and which account took the seat. */
  let signedIn = false, seated: string | null = null;
  /** Inputs that wait for the budget. */
  let waiting: { n: number; frames: FramePair[]; body: string } | null = null;
  let order = Promise.resolve();

  function follow(): void {
    const heard = force === false ? null : asked();
    if (heard !== request) {
      const known = request?.key === heard?.key;
      request = heard; waiting = null;
      on = heard !== null && (heard.on || force === true);
      if (heard?.on) as = heard.as;
      if (on) { next = heard!.on ? heard!.from : 0; sentAt = -Infinity; }
      if (heard && !known) { seated = null; signedIn = account() !== null; send({ t: 'watch-head', signedIn, head: head() }); }
    }
    if (!request) return;
    const who = account();
    if ((who !== null) !== signedIn) { signedIn = who !== null; send({ t: 'watch-account', signedIn }); }
    if (who && who !== seated) { seated = who; claim(request.key); }
  }
  /** Sends the next part when it is due and the budget has room. */
  function part(log: WatchLog): void {
    const behind = log.ticks - next, step = every();
    if (behind < (log.ended ? 1 : step) || ((log.ended || behind >= 2 * step) && now() - sentAt < PART_GAP_MS)) return;
    if (!waiting) {
      let n = Math.min(WATCH_PART_TICKS, log.ended ? behind : behind - behind % step), frames = log.frames(next, next + n), body = as === 'inputs' ? encodeInputBody(frames) : '';
      while (body.length > BODY_MAX && n > step) { n = Math.max(step, Math.floor(n / 2 / step) * step); frames = frames.slice(0, n); body = encodeInputBody(frames); }
      waiting = { n, frames, body };
    }
    const { n, frames, body } = waiting;
    if (!budget.take(body.length + FIELDS_BYTES)) return;
    const from = next, sum = log.sum(from + n), what = { from, n, ...(sum === undefined ? {} : { sum }) };
    next += n; sentAt = now(); waiting = null;
    if (as === 'inputs') { send({ t: 'watch-inputs', ...what, body }); return; }
    const mine = request;
    // The server takes the checksums in the order of their ticks.
    order = order.then(() => digest(frames)).then(d => { if (request === mine && !stopped) send({ t: 'watch-check', ...what, digest: d }); }, () => {});
  }
  /** After the end nobody asks once per tick any more. */
  function rest(log: WatchLog, until: number): void {
    if (stopped) return;
    follow();
    if (!on || next >= log.ticks || now() >= until) return;
    part(log);
    later(() => { rest(log, until); }, PART_GAP_MS);
  }
  return {
    step(log) {
      if (stopped) return;
      follow();
      if (!request) return;
      const [a, b] = log.score, score = `${a}:${b}`;
      if (side === 0 && score !== told) { told = score; send({ t: 'watch-score', score: [a, b] }); }
      if (log.ended) { send({ t: 'watch-end', ticks: log.ticks }); rest(log, now() + REST_MS); }
      else if (on) part(log);
    },
    stop() { stopped = true; },
  };
}
