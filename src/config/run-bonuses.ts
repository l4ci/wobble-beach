import { ARENAS } from './arenas';
import { DIFF, type Difficulty } from './difficulty';

/**
 * Bonus Run (#2976): the values of its bonuses, their limits and the rival of each step. One table for client and server. A match
 * carries only `RunRules`; everything else follows from it, so a changed value here changes the replay of a match already played: it needs a new `v`.
 */
export interface RunRules { /** Which rivals wait after match 18, see `runVersion`. */ v: 1 | 2; /** Number of the match in the run, from 1. */ step: number; /** Bonus ids in the order of the choice; an id twice is level 2. */ picks: readonly string[]; /** Where it is played (#3099): scenery only, for the arena achievement. Absent from clients before it. */ arena?: string; /** The card this match pays on top of its own pay (#3093); nothing inside the match reads it. */ card?: RunCard }

/** Points that win the one set of a run match; no lead of two is needed. */
export const RUN_POINTS = 5;
export const RUN_MAX_STEP = 999;
/** For quests, statistics and achievements a whole run is one match and one win (#3099): its first match counts as the match, a won match of this step as the win. */
export const RUN_WIN_STEP = 3;

/** Who a bonus works for: only the player, only the rival (every rival gets weaker), or both sides. */
export type RunBonusGroup = 'you' | 'rival' | 'both';
export interface RunBonus { group: RunBonusGroup; /** Value per level: a factor, except `touch` and `start` (added), `dizzy` (added px) and `second` (none). */ levels: readonly number[] }

export const RUN_BONUSES = {
  feet: { group: 'you', levels: [1.08, 1.16, 1.24] },     // run speed
  jump: { group: 'you', levels: [1.08, 1.16, 1.25] },     // take-off speed
  body: { group: 'you', levels: [1.12, 1.24, 1.35] },     // size
  hit: { group: 'you', levels: [1.08, 1.16] },            // speed of the own hits
  touch: { group: 'you', levels: [1, 2] },                // more touches
  float: { group: 'you', levels: [0.85, 0.7] },           // fall force while the jump is held
  start: { group: 'you', levels: [1, 2] },                // points at the start
  second: { group: 'you', levels: [1] },                  // one lost match is played again; nothing inside the match
  boots: { group: 'rival', levels: [0.92, 0.84] },        // run speed
  dizzy: { group: 'rival', levels: [12, 24] },            // more aim error
  net: { group: 'both', levels: [0.9, 0.8] },             // net height
  slow: { group: 'both', levels: [0.92, 0.84] },          // speed the ball keeps at a contact
  ball: { group: 'both', levels: [1.2, 1.4] },            // ball size
  feather: { group: 'both', levels: [0.88, 0.76] },       // fall force of the ball
} as const satisfies Record<string, RunBonus>;
export type RunBonusId = keyof typeof RUN_BONUSES;
export const RUN_BONUS_IDS = Object.keys(RUN_BONUSES) as RunBonusId[];
export const isRunBonus = (v: unknown): v is RunBonusId => typeof v === 'string' && Object.hasOwn(RUN_BONUSES, v);

/** Levels that never come together: over a low net the biggest body leaves no room for the ball, and with a huge ball it covers the court. */
const PAIR_LIMITS: readonly (readonly [RunBonusId, number, RunBonusId, number])[] = [['body', 3, 'net', 2], ['body', 3, 'ball', 2]];

export const runLevelOf = (picks: readonly string[], id: RunBonusId): number => picks.filter(p => p === id).length;
/** The one answer to "may these bonuses come together": known ids, no level above the highest, no pair over its limit. */
export function runPicksAllowed(picks: readonly unknown[]): picks is RunBonusId[] {
  return picks.every(isRunBonus)
    && RUN_BONUS_IDS.every(id => runLevelOf(picks, id) <= RUN_BONUSES[id].levels.length)
    && !PAIR_LIMITS.some(([a, x, b, y]) => runLevelOf(picks, a) >= x && runLevelOf(picks, b) >= y);
}
/** The bonuses these picks still leave to take. */
export const runLeft = (picks: readonly RunBonusId[]): RunBonusId[] => RUN_BONUS_IDS.filter(id => runPicksAllowed([...picks, id]));

/** Places of the choice after a win. */
export const RUN_OFFER_SIZE = 3;
/** Cards that fill the places no bonus is left for (#3093). A card is no bonus: it is paid with the next match and can be taken again. The amounts are in `data/economy`. */
export const RUN_CARDS = ['gold', 'xp'] as const;
export type RunCard = typeof RUN_CARDS[number];
export type RunChoice = RunBonusId | RunCard;
export const isRunCard = (v: unknown): v is RunCard => (RUN_CARDS as readonly unknown[]).includes(v);
/** Whether match `step` with these picks can pay a card: too few bonuses were left to offer, and the win before gave the card and no bonus. */
export const runCardFits = (step: number, picks: readonly RunBonusId[]): boolean => picks.length < step - 1 && runLeft(picks).length < RUN_OFFER_SIZE;
/** The last match both versions of the rules play the same. */
const LAST_SHARED_STEP = 18;
/**
 * The version a new match `step` plays by. In version 1 the rival of match 18 waits in every match after it; in version 2 each rival is
 * stronger than the one before (#3094). Version 1 stays playable: released clients ask for it, and their matches are checked by it.
 */
export const runVersion = (step: number): RunRules['v'] => step > LAST_SHARED_STEP ? 2 : 1;
/** A run this version can play; a match has at most one pick per win before it. */
export function isRunRules(v: unknown): v is RunRules {
  if (typeof v !== 'object' || v === null) return false;
  const { v: version, step, picks, arena, card } = v as Partial<Record<keyof RunRules, unknown>>;
  return typeof step === 'number' && (version === 1 || (version === 2 && runVersion(step) === 2)) && Number.isInteger(step) && step >= 1 && step <= RUN_MAX_STEP
    && Array.isArray(picks) && picks.length < step && runPicksAllowed(picks) && (arena === undefined || (ARENAS as readonly unknown[]).includes(arena)) && (card === undefined || (isRunCard(card) && runCardFits(step, picks)));
}
/**
 * Rules of a match that pays gold and XP and stays out of streak, history and scores: a playtest (#2982) or a match of a Bonus Run
 * (#2976). A playtest counts nowhere else, only its gold raises the lifetime gold; a run match counts for quests and achievements (#3099, `recordRunSide`). A match of two against two carries the moves too, but is a match like any other (#3327). The server's queries say the same with `rules->'moves'`, `rules->'team'` and `rules->'run'`.
 */
export const offRecordRules = (r: { moves?: unknown; run?: unknown; team?: unknown } | null | undefined): boolean => (r?.moves !== undefined && r.team === undefined) || r?.run !== undefined;
export function sameRun(a: RunRules | undefined, b: RunRules | undefined): boolean {
  if (!a || !b) return a === b;
  return a.v === b.v && a.step === b.step && a.card === b.card && a.picks.length === b.picks.length && a.picks.every((p, i) => p === b.picks[i]);
}

/** `size`: factor on the rival's body, `float`: on its fall force while it holds the jump; 1 when absent. */
interface Rival extends Difficulty { size?: number; float?: number }
/**
 * Rivals 1 to 10. The first of each group plays exactly today's level; the names stay those of the level. Above Hard the four numbers
 * of a level make a bot no stronger (measured, `tests/unit/sim/support/strength-run.ts`), so rivals 8 to 10 also get a bigger body.
 */
const [EASY, MEDIUM, HARD] = DIFF as readonly [Difficulty, Difficulty, Difficulty];
const RIVALS: readonly Rival[] = [
  EASY,
  { ...EASY, react: 12, err: 42, jumpP: 0.53, speed: 0.83 },
  { ...EASY, react: 10, err: 34, jumpP: 0.61, speed: 0.87 },
  MEDIUM,
  { ...MEDIUM, react: 6, err: 18, jumpP: 0.77, speed: 0.95 },
  { ...MEDIUM, react: 5, err: 13, jumpP: 0.84, speed: 0.97 },
  HARD,
  { ...HARD, err: 6, jumpP: 0.94, speed: 1.03, size: 1.05 },
  { ...HARD, err: 5, jumpP: 0.97, speed: 1.06, size: 1.1 },
  { ...HARD, react: 2, err: 4, jumpP: 1, speed: 1.1, size: 1.15 },
];
/** After rival 10 each step adds this share of run speed, up to match 18, and every second step a point at the start. */
const LATE_SPEED = 0.03, LATE_SPEED_STEPS = LAST_SHARED_STEP - RIVALS.length, LATE_START_MAX = 4;
const lateSteps = (step: number): number => Math.max(0, step - RIVALS.length);

/** Bot level (index in `DIFF`) of match `step`: the gold factor and the label follow it. */
export const runBotLevel = (step: number): number => step <= 3 ? 0 : step <= 6 ? 1 : 2;
/**
 * What rival 18 gains after match 18 on its way to a rival nobody meets: factor on run speed, added body size, added fall force in a
 * held jump. Its own aim error goes to 0. Half of it is reached `ENDLESS_HALF` matches later, and every match adds some. The shorter
 * jump and the aim make the rival stronger between bots (`endlessRivalTest`); higher jumps and harder hits made it weaker. The body
 * ends inside the limits of `PAIR_LIMITS`, so the ball has room over it at every net.
 * The speed stays under 8 px per tick: a bot stands still within 4 px of its target, and a longer step jumps over that zone and trembles.
 */
const ENDLESS = { speed: 0.06, size: 0.08, float: 0.8 }, ENDLESS_HALF = 30;
export function runRival(step: number, v: RunRules['v'] = runVersion(step)): Rival {
  const row = RIVALS[Math.min(step, RIVALS.length) - 1]!, late = Math.min(LATE_SPEED_STEPS, lateSteps(step));
  if (!late) return row;
  const rival = { ...row, speed: row.speed * (1 + LATE_SPEED * late) }, more = v === 2 ? step - LAST_SHARED_STEP : 0;
  if (more <= 0) return rival;
  const share = more / (more + ENDLESS_HALF);
  return { ...rival, err: rival.err * (1 - share), speed: rival.speed * (1 + ENDLESS.speed * share), size: rival.size! + ENDLESS.size * share, float: 1 + ENDLESS.float * share };
}
/** Points the rival has when match `step` starts. */
export const runRivalStart = (step: number): number => Math.min(LATE_START_MAX, Math.ceil(lateSteps(step) / 2));

type Sides = readonly [player: number, rival: number];
/** What a run changes in a match, per side. The bonuses for net, ball size and ball speed are in the rule functions of `rules.ts`. */
export interface RunConfig {
  /** Factors: run speed, take-off speed, body size, speed of the own hits, fall force while the jump is held. */
  speed: Sides; jump: Sides; size: Sides; hit: Sides; float: Sides;
  /** Added: touches per side, aim error of a bot (px), points at the start. */
  touches: Sides; err: Sides; start: Sides;
  /** Factor on the fall force of the ball only. */
  ballFall: number;
  /** The numbers of the bot on the right, in place of its level's; absent only in `NO_RUN`. */
  rival?: Difficulty;
}
/** A match without a run: every factor 1, every addition 0, so the readers need no second path. */
export const NO_RUN: RunConfig = { speed: [1, 1], jump: [1, 1], size: [1, 1], hit: [1, 1], float: [1, 1], touches: [0, 0], err: [0, 0], start: [0, 0], ballFall: 1 };

/** Value of bonus `id` at the level the picks give it, `none` without it. */
export function runValue(run: RunRules | undefined, id: RunBonusId, none = 1): number {
  const level = run ? runLevelOf(run.picks, id) : 0;
  return level ? RUN_BONUSES[id].levels[level - 1]! : none;
}
/** Points per side that a run match starts with; nobody played them. */
export const runStart = (run: RunRules): Sides => [runValue(run, 'start', 0), runRivalStart(run.step)];
/** Throws rather than play the match by the wrong rules. */
export function runConfig(run: RunRules): RunConfig {
  if (!isRunRules(run)) throw new Error('unknown run rules');
  const rival = runRival(run.step, run.v);
  return {
    speed: [runValue(run, 'feet'), runValue(run, 'boots')], jump: [runValue(run, 'jump'), 1], size: [runValue(run, 'body'), rival.size ?? 1],
    hit: [runValue(run, 'hit'), 1], float: [runValue(run, 'float'), rival.float ?? 1], touches: [runValue(run, 'touch', 0), 0],
    err: [0, runValue(run, 'dizzy', 0)], start: runStart(run),
    ballFall: runValue(run, 'feather'), rival,
  };
}
