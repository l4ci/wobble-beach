import { mateOf, netXOf, sideOf, touchLimit, widthOf } from './side';
import type { TeamBots } from './tower-port';
import type { MatchConfig, MatchState, Place } from './types';

/** How two bots, or a bot and a person, share one half of a team match (#3000). */

/** Waiting spots as shares of the half from the wall: one in front, one at the back. */
const FRONT = 0.72, BACK = 0.3;
/** A bot already on its way to the ball counts as this much nearer, so two teammates do not swap in the middle of a run. */
const KEEP = 0.75;

const other = (p: Place): Place => (p ^ 2) as Place;

/** Touches the team of `p` has played since the other side had the ball. */
const used = (m: MatchState, p: Place): number => m.ball.lastHitBy === sideOf(p) ? m.touches[sideOf(p)] : 0;
/** No touch is left until the other side plays the ball. */
const spent = (m: MatchState, p: Place, cfg: MatchConfig): boolean => used(m, p) >= touchLimit(cfg, sideOf(p));

function isMine(m: MatchState, p: Place, cfg: MatchConfig, x: number): boolean {
  if (spent(m, p, cfg)) return false;
  const far = (q: Place): number => Math.abs(x - m.blobs[q]!.x) * (cfg.isBot[q] && !m.bots[q]!.waiting ? KEEP : 1);
  const own = far(p), mates = far(other(p));
  return own === mates ? p < 2 : own < mates;
}

function home(m: MatchState, p: Place, cfg: MatchConfig): number {
  const N = netXOf(cfg), mate = mateOf(m, p)!;
  // Two waiting bots keep their spots; else this one takes the half its teammate leaves free.
  const front = cfg.isBot[other(p)] && m.bots[other(p)]!.waiting ? p > 1 : Math.abs(mate.x - N) > N / 2, x = N * (front ? FRONT : BACK);
  return sideOf(p) === 0 ? x : widthOf(cfg) - x;
}

/**
 * The half is longer than in a match of two, and a steep hit from its back comes down on the same side. So after the first touch the
 * bot stands the farther behind the ball, the farther that is from the net. The first touch keeps the usual distance: a steep, hard
 * hit is the stronger one, and two touches are left.
 */
const standOff = (m: MatchState, p: Place, cfg: MatchConfig, x: number, usual: number): number =>
  used(m, p) > 0 ? Math.max(usual, 25 + 0.04 * Math.abs(x - netXOf(cfg))) : usual;

/** After the first touch only from behind the ball: from in front of it a jump hits it back, away from the net. */
const mayJump = (m: MatchState, p: Place, cfg: MatchConfig): boolean =>
  !spent(m, p, cfg) && (used(m, p) === 0 || (m.ball.x - m.blobs[p]!.x) * (sideOf(p) === 0 ? 1 : -1) > 0);

export const TEAM_BOTS: TeamBots = { isMine, home, standOff, mayJump };
