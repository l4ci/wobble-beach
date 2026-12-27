import { MATCH_CHECKPOINT_STRIDE } from '@wobble/shared/protocol';
import type { Channel } from '../net/channel';
import type { Lockstep, LockstepPast } from '../net/lockstep';
import { HISTORY_BODY_CHARS, type NetMsg } from '../net/protocol';
import { IDLE } from '../sim/input-frame';
import type { FramePair } from '../sim/replay';
import { encodeInputBody, inputFrames, LIVE_INPUT_BOUNDS, scanInputBody } from '../storage/input-body';

/**
 * The inputs of a running match for a player whose page was closed or crashed (#2964). The match is its seed, its rules and its
 * inputs, and after a crash the last inputs a page sent are known to the other side only. So the player who stayed sends what it
 * has of both sides (`history`), and the returned page plays it again. The part of the returned player is what the other side
 * already ran on: the returned page cannot put other inputs there.
 */
type HistoryMsg = Extract<NetMsg, { t: 'history' }>;

/** Ticks per message to begin with; a part whose text is too long is halved. */
const PART_TICKS = 3_600;

/** Sends every sampled input this side holds, in as many messages as the size of one allows. */
export function sendHistory(channel: Pick<Channel, 'send'>, lockstep: Lockstep, match: number): void {
  const past = lockstep.past(), [host, guest] = [past.frames[0].length, past.frames[1].length], total = Math.max(host, guest);
  let from = 0;
  do {
    let n = Math.min(PART_TICKS, total - from), body = '';
    for (;;) {
      const pairs: FramePair[] = [];
      for (let t = from; t < from + n; t++) pairs.push([past.frames[0][t] ?? IDLE, past.frames[1][t] ?? IDLE]);
      body = encodeInputBody(pairs);
      if (body.length <= HISTORY_BODY_CHARS || n <= 1) break;
      n = n >> 1;
    }
    channel.send({ t: 'history', match, from, n, host, guest, verified: past.verified, body });
    from += n;
  } while (from < total);
}

export interface HistoryReader {
  /** Takes the next message: the whole past once the last part is here, null before. Throws for a part that does not fit. */
  take(msg: HistoryMsg): LockstepPast | null;
}
export function createHistoryReader(match: number, delay: number): HistoryReader {
  const frames: LockstepPast['frames'] = [[], []];
  let next = 0, first: HistoryMsg | null = null;
  const bad = (why: string): never => { throw new Error(`history: ${why}`); };
  return {
    take(msg) {
      if (msg.match !== match) return null;
      first ??= msg;
      const { host, guest, verified } = first, total = Math.max(host, guest);
      if (msg.host !== host || msg.guest !== guest || msg.verified !== verified) bad('the parts do not belong together');
      // A checkpoint both sides verified lies inside the inputs both sides have.
      if ((verified + 1) % MATCH_CHECKPOINT_STRIDE !== 0 || verified >= Math.min(host, guest) + delay) bad('no such checkpoint');
      if (msg.from !== next || msg.from + msg.n > total || (msg.n === 0 && total > 0)) bad('a part is missing');
      if (!scanInputBody(msg.body, msg.n, LIVE_INPUT_BOUNDS)) bad('unreadable inputs');
      for (const [a, b] of inputFrames(msg.body, msg.n)) {
        if (next < host) frames[0].push(a);
        if (next < guest) frames[1].push(b);
        next++;
      }
      return next === total ? { frames, verified } : null;
    },
  };
}
