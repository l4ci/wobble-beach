import type { Arena } from './arenas';

/** One small figure per arena beside the court (#2943). It never touches the match and it is no part of the scenery plan. */
export type ArenaExtraId = 'cat' | 'flower' | 'dogs' | 'cuckoo' | 'chameleon' | 'dragon' | 'keeper' | 'sweeper';
export interface ArenaExtraDef {
  id: ArenaExtraId;
  /** Length of a turn that starts by itself. Absent: the figure only answers the match or a tap. */
  seconds?: number;
  /** How long the answer to a tap runs. Another tap in this time does nothing. */
  tapSeconds: number;
  /** Most turns that start in one match. */
  perMatch?: number;
}
/** The walk of the cat across the roof, in seconds of its turn. A tap stops it for the length of a hop. */
export const CAT_WALK = [4, 8] as const;
export const CAT_HOP_SECONDS = 0.5;
/** When the first prairie dog comes up, and the last seconds of a turn, in which all of them go down. */
export const DOGS_UP = 0.6, DOGS_LEAVE = 0.98;
/** The dragon swims under its water lily for so long before it comes up, and needs the last seconds of a turn to dive. A tap brings it up at once. */
export const DRAGON_UP = 5.4, DRAGON_DIVE = 1.5;
/** The float of the keeper bobs before a catch, and the keeper throws the catch back in the last seconds. */
export const KEEPER_BITE = 0.7, KEEPER_THROW = 1.4;
/** The bird of the stadium walks back in the first half of these last seconds of its turn; its footprints fade in the second half. */
export const BIRD_LEAVE = 6;
/** The sweeper comes in a set break, for so many seconds, and only where the screen shows this much beside the court (world units). */
export const SWEEP_SECONDS = 11.5, SWEEP_VIEW_X0 = -150;
export const ARENA_EXTRAS: Partial<Record<Arena, ArenaExtraDef>> = {
  city: { id: 'cat', seconds: 12.6, tapSeconds: 2.6 },
  moon: { id: 'flower', tapSeconds: 1.8 },
  canyon: { id: 'dogs', seconds: 12.3, tapSeconds: 2.1 },
  snow: { id: 'cuckoo', tapSeconds: 2.15 },
  jungle: { id: 'chameleon', tapSeconds: 3.4 },
  lake: { id: 'dragon', seconds: 11.5, tapSeconds: 1, perMatch: 2 },
  cove: { id: 'keeper', seconds: KEEPER_BITE + 4.6, tapSeconds: 4.6 },
  stadium: { id: 'sweeper', seconds: 11.5, tapSeconds: 1.4 },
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
  /** Smashes of both sides so far in the match. */
  smashes: number;
  /** Number of the set that just ended while its break runs, otherwise 0. The end of the match is no set break. */
  setBreak: number;
  /** Colour of the player who scored last; absent before the first point. */
  scorer?: string;
}

/** How long the prairie dogs react to a smash, and how long the chameleon takes for a new colour, in decor ticks. */
export const SMASH_TICKS = 4 * EXTRA_TICKS_PER_SECOND;
export const TINT_TICKS = 1.3 * EXTRA_TICKS_PER_SECOND;
/** One call of the cuckoo, and a visit with that many calls, in seconds. */
export const CALL_SECONDS = 0.95;
export const cuckooSeconds = (calls: number): number => 1.2 + calls * CALL_SECONDS;

/** The extra of the running match. Without one (menus, replays) the figure is painted at rest. */
export interface ArenaExtra {
  id: ArenaExtraId;
  match: number;
  /** Decor ticks since the running turn began; -1 between turns. */
  turn: number;
  /** Decor ticks at which the running turn is over; earlier than usual when the plan brings a visitor. */
  end: number;
  /** Tick of the turn at which the water lily stops; earlier than usual after a tap. */
  stop: number;
  /** Finished turns. The cat walks the other way on every second one, and the keeper pulls out the next thing (a tap counts there too). */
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
  /** To notice a smash and a new set break: the last number of smashes, and the last set whose break was seen. A pause in the break changes neither. */
  smashes: number;
  setBreak: number;
  /** Decor ticks since the smash that made the prairie dogs duck; -1 without one. */
  smash: number;
  /** Decor ticks since each prairie dog was tapped; -1 without an answer running. */
  ducks: readonly number[];
  /** Decor ticks since the set break brought out the cuckoo or the sweeper, -1 without them, and how often the cuckoo calls. */
  call: number;
  calls: number;
  /** The chameleon goes from one colour to the next in `tint` decor ticks. Absent: its own green. */
  from?: string;
  to?: string;
  tint: number;
}

/** A figure at rest: menus, replays and the first tick of a match. */
export const extraAtRest = (id: ArenaExtraId): ArenaExtra => ({
  id, match: 1, turn: -1, end: 0, stop: DRAGON_UP * EXTRA_TICKS_PER_SECOND, turns: 0, wait: 0, tap: -1, step: 0, opened: -1, ballX: 400,
  smashes: 0, setBreak: 0, smash: -1, ducks: [-1, -1, -1], call: -1, calls: 0, tint: TINT_TICKS,
});

/** Shares of the points of a set, both sides together, at which the flower grows. For 15 points: 3, 8 and 14. */
const FLOWER_PERCENT = [20, 55, 95];
/** Growth step of the moon flower: 0 is the seed, 4 the open flower at the end of the match. */
export function flowerStep(m: Pick<ExtraMatch, 'points' | 'target' | 'over'>): number {
  if (m.over) return 4;
  return FLOWER_PERCENT.filter(percent => m.points >= Math.max(1, Math.floor(m.target * percent / 100))).length;
}
