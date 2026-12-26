import { WATCH_CHECK_TICKS, WATCH_PART_TICKS, WATCH_SEND_TICKS, type ClientMsg, type WatchAsk, type WatchHead } from '@wobble/shared/protocol';
import type { OnlineWatch } from '../../game/online-match';
import { FRAME_RECORD_BYTES, writeFrameRecord } from '../../sim/input-record';
import type { FramePair } from '../../sim/replay';
import { encodeInputBody } from '../../storage/input-body';

/** Shortest gap between two messages while this side catches up, for the first parts (16 minutes of play) and after them: inside the server's 300 a minute for the socket. */
const PART_GAP_MS = 100, SLOW_GAP_MS = 300, FAST_PARTS = 100;

export interface WatchStreamPorts {
  side: 0 | 1;
  head(): WatchHead;
  /** What the server last asked on the current signaling socket; null: it cannot show matches. A new object is a new request. */
  asked(): WatchAsk | null;
  send(msg: ClientMsg): void;
  now(): number;
  signedIn(): boolean;
  /** Tells the server over the account's own connection that this account has the seat `key`. */
  claim(key: string): void;
  /** Test switch: true sends to any server that can show matches, false never sends, null follows the server. */
  force: boolean | null;
}

async function digest(frames: readonly FramePair[]): Promise<string> {
  const records = new DataView(new ArrayBuffer(frames.length * 2 * FRAME_RECORD_BYTES));
  let at = 0;
  for (const pair of frames) for (const f of pair) { writeFrameRecord(records, at, f); at += FRAME_RECORD_BYTES; }
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', records)), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * This player's part of a watched match (#2895): the host sends the confirmed inputs of both sides, the guest a digest of the same
 * ticks, so one changed client cannot show a match that was not played. Until somebody watches, only who plays and, from the host, each
 * point leave this device, for the list of running matches; nothing at all when the server cannot show matches.
 */
export function createWatchStream({ side, head, asked, send, now, signedIn, claim, force }: WatchStreamPorts): OnlineWatch {
  const every = side === 0 ? WATCH_SEND_TICKS : WATCH_CHECK_TICKS;
  let request: WatchAsk | null = null, on = false, next = 0, sentAt = -Infinity, parts = 0, told = '0:0';
  let order = Promise.resolve();
  return {
    step(log) {
      const heard = force === false ? null : asked();
      if (heard !== request) {
        const known = request?.key === heard?.key;
        request = heard;
        on = heard !== null && (heard.on || force === true);
        if (heard && (heard.on || !known)) {
          send({ t: 'watch-head', signedIn: signedIn(), head: head() });
          if (signedIn()) claim(heard.key);
        }
        if (on) { next = heard!.on ? heard!.from : 0; sentAt = -Infinity; parts = 0; }
      }
      if (!request) return;
      const [a, b] = log.score, score = `${a}:${b}`;
      if (side === 0 && score !== told) { told = score; send({ t: 'watch-score', score: [a, b] }); }
      if (!on) return;
      const behind = log.ticks - next, gap = parts < FAST_PARTS ? PART_GAP_MS : SLOW_GAP_MS;
      if (behind < (log.ended ? 1 : every) || (!log.ended && behind >= 2 * every && now() - sentAt < gap)) return;
      const n = Math.min(WATCH_PART_TICKS, log.ended ? behind : behind - behind % every), from = next;
      const frames = log.frames(from, from + n), sum = log.sum(from + n), part = { from, n, ...(sum === undefined ? {} : { sum }) };
      next += n; sentAt = now(); parts++;
      if (side === 0) { send({ t: 'watch-inputs', ...part, body: encodeInputBody(frames) }); return; }
      const mine = request;
      // The server takes the checksums in the order of their ticks.
      order = order.then(() => digest(frames)).then(d => { if (request === mine) send({ t: 'watch-check', ...part, digest: d }); }, () => {});
    },
  };
}
