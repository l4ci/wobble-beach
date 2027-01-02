import { BALL_R0, BLOB_R_LOW, BLOB_SPEED } from '../config/constants';
import { mateOf, netXOf, sideOf, touchLimit, widthOf } from './side';
import type { TeamBots } from './tower-port';
import type { MatchConfig, MatchState, Place } from './types';

/** How two bots, or a bot and a person, share one half of a team match (#3000). */

/** Waiting spots as shares of the half from the wall: one in front, one at the back. */
const FRONT = 0.72, BACK = 0.3;
/** A bot already on its way to the ball counts as this much nearer, so two teammates do not swap in the middle of a run. */
const KEEP = 0.75;
/** Ticks the bot keeps in hand when it waits for a person to start for the ball. */
const LATE = 25;
/** Px the teammate has to be past the middle of the half before the waiting spot changes. */
const MARGIN = 40;
/** Share of the usual distance to the ball a Hard bot keeps for the first touch of its team. */
const HARD_PASS = 0.7;

const other = (p: Place): Place => (p ^ 2) as Place;

/** Touches the team of `p` has played since the other side had the ball. */
const used = (m: MatchState, p: Place): number => m.ball.lastHitBy === sideOf(p) ? m.touches[sideOf(p)] : 0;
/** No touch is left until the other side plays the ball. */
const spent = (m: MatchState, p: Place, cfg: MatchConfig): boolean => used(m, p) >= touchLimit(cfg, sideOf(p));

/** A person stands on the bot at `p`: both are at one place, so the bot plays for both. */
const carries = (m: MatchState, p: Place): boolean => !!mateOf(m, p)!.tw!.on;

/** A person who neither stands under the ball nor walks to it, `t` ticks before it comes down, while the bot at `p` can still just reach it. */
function leftToBot(m: MatchState, p: Place, cfg: MatchConfig, x: number, t: number): boolean {
  const mate = mateOf(m, p)!, gap = x - mate.x;
  return Math.abs(gap) > BLOB_R_LOW * cfg.blobK + cfg.ballR && mate.vx * gap <= 0 && t < Math.abs(x - m.blobs[p]!.x) / BLOB_SPEED + LATE;
}

function isMine(m: MatchState, p: Place, cfg: MatchConfig, x: number, t: number): boolean {
  if (spent(m, p, cfg)) return false;
  if (carries(m, p) || (!cfg.isBot[other(p)] && leftToBot(m, p, cfg, x, t))) return true;
  const far = (q: Place): number => Math.abs(x - m.blobs[q]!.x) * (cfg.isBot[q] && !m.bots[q]!.waiting ? KEEP : 1);
  const own = far(p), mates = far(other(p));
  return own === mates ? p < 2 : own < mates;
}

function home(m: MatchState, p: Place, cfg: MatchConfig): number {
  const N = netXOf(cfg), depth = (x: number): number => Math.abs(x - N), inFront = depth(m.bots[p]!.target) < N / 2;
  // A carrier keeps one spot, and so do two waiting bots; else this one takes the half its teammate leaves free.
  const front = carries(m, p) || (cfg.isBot[other(p)] && m.bots[other(p)]!.waiting ? p > 1
    : depth(mateOf(m, p)!.x) > N / 2 + (inFront ? -MARGIN : MARGIN));
  const x = N * (front ? FRONT : BACK);
  return sideOf(p) === 0 ? x : widthOf(cfg) - x;
}

/** Whether a dive or a jump may go for the ball: it is this bot's, and the team has a touch left. */
const mayPlay = (m: MatchState, p: Place, cfg: MatchConfig): boolean => !m.bots[p]!.waiting && !spent(m, p, cfg);

/**
 * The half is longer than in a match of two, and a steep hit from its back comes down on the same side. So after the first touch the
 * bot stands the farther behind the ball, the farther that is from the net. The first touch keeps the usual distance: a steep, hard
 * hit is the stronger one, and two touches are left.
 */
function standOff(m: MatchState, p: Place, cfg: MatchConfig, x: number, usual: number): number {
  const first = used(m, p) === 0, far = 0.04 * Math.abs(x - netXOf(cfg));
  // Matches with the moves keep what their recordings were played with. The rest came without them (#3338).
  if (!cfg.moves) {
    // The exact aim of a Hard bot puts a first touch too flat for its teammate, so Hard was no better than Medium: nearer, the ball goes up.
    // Not with low jumps, where the first touch goes up anyway, nor with one touch, which has to cross the net.
    if (first && cfg.level > 1 && cfg.jumpK >= 1 && touchLimit(cfg, sideOf(p)) > 1) usual *= HARD_PASS;
    // A large ball leaves the head steeper, and two exact teams lost every rally by a fourth touch.
    if (cfg.ballR > BALL_R0) return first ? Math.max(usual, 30) : 45 + far;
  }
  return first ? usual : Math.max(usual, 25 + far);
}

/** After the first touch only from behind the ball: from in front of it a jump hits it back, away from the net. */
const mayJump = (m: MatchState, p: Place, cfg: MatchConfig): boolean =>
  mayPlay(m, p, cfg) && (used(m, p) === 0 || (m.ball.x - m.blobs[p]!.x) * (sideOf(p) === 0 ? 1 : -1) > 0);

export const TEAM_BOTS: TeamBots = { isMine, home, standOff, mayPlay, mayJump };
