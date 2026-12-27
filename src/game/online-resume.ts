import { RESUME_COUNTDOWN_MS } from '../config/constants';
import type { Channel } from '../net/channel';
import type { LockstepPast } from '../net/lockstep';
import type { Side } from '../sim/types';
import { clearZoom } from './hud-state';
import { onlineMatch, type OnlineStart } from './online-match';
import type { PauseControl } from './online-control';
import type { PauseStart } from './pause-machine';
import type { AppState } from './state';

/** What of the pauses outlives a closed page (#2964): the used time of both sides, whether a point was played, and the order numbers. */
export interface PauseMemory { rev: number; serial: number; seq: number; used: [number, number]; point: boolean }
export function pauseMemory({ state: s, accounts, resumeLeft }: Pick<PauseControl, 'state' | 'accounts' | 'resumeLeft'>): PauseMemory {
  const used = accounts.map(a => a.used + a.elapsed) as [number, number];
  if (s.counting) used[s.counting.side] += RESUME_COUNTDOWN_MS - resumeLeft;   // the countdown after a pause is pause time too (#2966)
  return { rev: s.rev, serial: s.serial, seq: s.seq, used, point: s.point };
}

/** A running match that this page takes up again after its earlier page was closed or crashed (#2964). */
export interface OnlineReturn {
  past: LockstepPast;
  pause: PauseMemory;
  /** Time each side has been away with a closed page so far, this absence included. */
  away: [number, number];
  /** What is left of the reconnect window; the match counts as reconnecting until the other side answers. */
  leftMs: number;
}

/**
 * More than the changes a page can make between two writes of its memory. The other side drops an order number it has seen, so
 * the returned page goes on above every number the page before may have used.
 */
const REV_GAP = 1_000, SERIAL_GAP = 1_000_000;
/** Nobody is paused on this side, the used time stays. The other side says its own state with its `pause-sync`. */
const remembered = (side: Side, m: PauseMemory): PauseStart => s => {
  s.point = m.point; s.seq = m.seq + REV_GAP; s.ownUsed = m.used[side];
  if (side === 0) { s.rev = m.rev + REV_GAP; s.serial = m.serial + SERIAL_GAP; }
  s.accounts = [{ ...s.accounts[0], used: m.used[0], seq: side === 0 ? s.seq : 0 }, { ...s.accounts[1], used: m.used[1], seq: side === 1 ? s.seq : 0 }];
};
/** The line while the past is played again: the other side needs none of it. */
const MUTE: Channel = { send() {}, onMessage: () => () => {} };

/**
 * Builds the match, plays its past without a sound or an effect, and goes on over `start.channel` like after a lost link. Throws when
 * that took all the time that was left: then nothing of the match stays, nothing is sent, and the seat becomes free like that of a page
 * that never came back.
 */
export function resumeOnline(app: AppState, start: OnlineStart, r: OnlineReturn): void {
  const match = onlineMatch(app), s = app.session, o = s.online, { side } = start;
  const now = (): number => (start.now ? start.now() : o.now()), began = now();
  match.start({ ...start, channel: MUTE, pauses: remembered(side, r.pause) });
  o.lockstep!.restore(r.past);
  o.runner!.replayPast(r.past.frames[side].length);
  const spent = now() - began, leftMs = r.leftMs - spent;
  if (leftMs <= 0) {
    if (start.verify) start.verify.ended = () => {};
    o.held = [];   // an end inside the past is not paid here
    match.leave();
    throw new Error('no time left');
  }
  clearZoom(s.hud);
  // The other side drops an order number it has seen: these go on above the ones of the page before.
  o.afkProtocol.epoch = o.runner!.ticks; o.afkProtocol.clock.serial = side === 0 ? o.runner!.ticks : 0;
  o.away = [...r.away]; o.away[side] += spent; o.heardAt = o.now();
  match.linkLost();
  o.returned = true; o.reconnectWindow = leftMs; o.reconnectLeft = Math.ceil(leftMs / 1000);
  match.linkRestored(start.channel);
}
