import { WATCH_CHECK_TICKS, WATCH_PART_TICKS, WATCH_SEND_TICKS, type ClientMsg, type WatchAsk, type WatchHead } from '@wobble/shared/protocol';
import type { OnlineWatch } from '../../game/online-match';
import { FRAME_RECORD_BYTES, writeFrameRecord } from '../../sim/input-record';
import type { FramePair } from '../../sim/replay';
import { encodeInputBody } from '../../storage/input-body';

/** Shortest gap between two messages while this side catches up: 200 a minute, inside the server's 300 for the socket. */
const PART_GAP_MS = 300;

export interface WatchStreamPorts {
  side: 0 | 1;
  head(): WatchHead;
  /** What the server last asked on the current signaling socket; null: it cannot show matches. A new object is a new request. */
  asked(): WatchAsk | null;
  send(msg: ClientMsg): void;
  now(): number;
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
 * ticks, so one changed client cannot show a match that was not played. Nothing leaves this device until the server asks.
 */
export function createWatchStream({ side, head, asked, send, now, force }: WatchStreamPorts): OnlineWatch {
  const every = side === 0 ? WATCH_SEND_TICKS : WATCH_CHECK_TICKS, forced: WatchAsk = { t: 'watch', on: true, from: 0 };
  let request: WatchAsk | null = null, next = 0, sentAt = -Infinity;
  let order = Promise.resolve();
  return {
    step(log) {
      const heard = asked(), wanted = !heard || force === false ? null : heard.on || !force ? heard : forced;
      if (wanted !== request) {
        request = wanted;
        if (wanted?.on) { next = wanted.from; sentAt = -Infinity; send({ t: 'watch-head', head: head() }); }
      }
      if (!request?.on) return;
      const behind = log.ticks - next;
      if (behind < (log.ended ? 1 : every) || (!log.ended && behind >= 2 * every && now() - sentAt < PART_GAP_MS)) return;
      const n = Math.min(WATCH_PART_TICKS, log.ended ? behind : behind - behind % every), from = next;
      const frames = log.frames(from, from + n), sum = log.sum(from + n), part = { from, n, ...(sum === undefined ? {} : { sum }) };
      next += n; sentAt = now();
      if (side === 0) { send({ t: 'watch-inputs', ...part, body: encodeInputBody(frames) }); return; }
      const mine = request;
      // The server takes the checksums in the order of their ticks.
      order = order.then(() => digest(frames)).then(d => { if (request === mine) send({ t: 'watch-check', ...part, digest: d }); }, () => {});
    },
  };
}
