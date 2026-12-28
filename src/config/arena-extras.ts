import type { Arena } from './arenas';

/** One small figure per arena beside the court (#2943). It never touches the match and it is no part of the scenery plan. */
export type ArenaExtraId = 'cat' | 'flower';
export interface ArenaExtraDef {
  id: ArenaExtraId;
  /** Length of a turn that starts by itself. Absent: the figure only answers the match or a tap. */
  seconds?: number;
  /** How long the answer to a tap runs. Another tap in this time does nothing. */
  tapSeconds: number;
}
/** The walk of the cat across the roof, in seconds of its turn. A tap stops it for the length of a hop. */
export const CAT_WALK = [4, 8] as const;
export const CAT_HOP_SECONDS = 0.5;
export const ARENA_EXTRAS: Partial<Record<Arena, ArenaExtraDef>> = {
  city: { id: 'cat', seconds: 12.6, tapSeconds: 2.6 },
  moon: { id: 'flower', tapSeconds: 1.8 },
};

/** Decor ticks per second: the extras age with the decor, like the actors. */
export const EXTRA_TICKS_PER_SECOND = 60;
/** No turn starts by itself in the first minute of a match, and two turns are two to three minutes apart. */
export const EXTRA_FIRST_SECONDS = 60;
export const EXTRA_BREAK_SECONDS = [120, 180] as const;

/** What the extras read from the running match. The confirmed state, never a prediction. */
export interface ExtraMatch {
  /** Changes with every new match and rematch. */
  identity: number;
  /** Points of both sides in the current set. */
  points: number;
  /** Points that win a set under the rules of this match. */
  target: number;
  over: boolean;
  ballX: number;
}

/** The extra of the running match. Without one (menus, replays) the figure is painted at rest. */
export interface ArenaExtra {
  id: ArenaExtraId;
  match: number;
  /** Decor ticks since the running turn began; -1 between turns. */
  turn: number;
  /** Decor ticks at which the running turn is over; earlier than usual when the plan brings a visitor. */
  end: number;
  /** Finished turns. The cat walks the other way on every second one. */
  turns: number;
  /** Decor ticks until the next turn may begin. */
  wait: number;
  /** Decor ticks since the last tap that counted; -1 without an answer running. */
  tap: number;
  /** Growth of the moon flower, 0 to 4. It follows the match and never goes back. */
  step: number;
  /** Decor ticks since the flower opened; -1 while it is closed. */
  opened: number;
  /** Where the ball is, in world units: the figure looks at it. */
  ballX: number;
}

/** A figure at rest: menus, replays and the first tick of a match. */
export const extraAtRest = (id: ArenaExtraId): ArenaExtra => ({ id, match: 1, turn: -1, end: 0, turns: 0, wait: 0, tap: -1, step: 0, opened: -1, ballX: 400 });

/** Shares of the points of a set, both sides together, at which the flower grows. For 15 points: 3, 8 and 14. */
const FLOWER_PERCENT = [20, 55, 95];
/** Growth step of the moon flower: 0 is the seed, 4 the open flower at the end of the match. */
export function flowerStep(m: Pick<ExtraMatch, 'points' | 'target' | 'over'>): number {
  if (m.over) return 4;
  return FLOWER_PERCENT.filter(percent => m.points >= Math.max(1, Math.floor(m.target * percent / 100))).length;
}
