/**
 * Bot personalities (#1724): a named set of factors on the numbers the one bot (`src/sim/bot.ts`) already reads. The level stays
 * the difficulty; the bot plays `level × personality`. `classic` changes no number and draws no extra random value: it is the bot
 * from before personalities, bit for bit, and what a config, replay or ticket without a personality plays.
 */
export type BotPersonalityId = 'classic' | 'wall' | 'smasher' | 'lobber' | 'trickster' | 'sprinter';

/** Shot plans in the order of the tuples below: flat, lob, wall (`BotPlan` in `src/sim/types.ts`). */
export type PlanTuple = readonly [flat: number, lob: number, wall: number];

export interface BotPersonality {
  /** Relative weight of each shot plan; the bot picks one per serve and per own touch in proportion. */
  planWeights: PlanTuple;
  /** Stand-off (px) to the ball per plan, on the side away from the net: the smaller, the steeper the shot. */
  planOff: PlanTuple;
  /** Home spot shift (px) towards the net; negative stands further back. */
  homeShift: number;
  /** Factors on the level's reaction interval, aim noise, attack-jump chance and run speed. */
  reactK: number; errK: number;
  /** Aim noise (px) added at every level: hurts a precise high level more than a sloppy low one. */
  errAdd: number; jumpPK: number; speedK: number;
  /** Aim-noise factor at the easy level; uses errK when omitted. */
  easyErrK?: number;
  /** Behaviour switch per shot plan: aim at a jump contact and always jump at a fixed height of the ball (no random draw), so the rising wobble sends the ball off fast: high on a lob plan, hard on a flat one. */
  timedJump: readonly [flat: boolean, lob: boolean, wall: boolean];
  /** Behaviour switch: never jump at the ball (no draw for it); only idle hops. */
  noAttackJump: boolean;
  /** Behaviour switch: re-pick the shot plan at every look at the incoming ball (one draw each), so the run keeps changing direction. */
  feint: boolean;
  /** Weakness switches: the bot misjudges where an opponent's lob, or flat ball, comes down by this many px towards the net (negative: away from it); 0 reads it right and draws nothing. */
  lobMisread: number; flatMisread: number;
}

export const BOT_PERSONALITIES: Readonly<Record<BotPersonalityId, BotPersonality>> = {
  classic: { planWeights: [3, 1, 1], planOff: [22, 9, 36], homeShift: 0, reactK: 1, errK: 1, errAdd: 0, jumpPK: 1, speedK: 1, timedJump: [false, false, false], noAttackJump: false, feint: false, lobMisread: 0, flatMisread: 0 },
  // Stands near the net, returns nearly everything flat and never jumps to attack; an attacker gets free swings at it.
  wall: { planWeights: [3, 0, 2], planOff: [22, 9, 36], homeShift: 80, reactK: 1, errK: 0.6, errAdd: 0, jumpPK: 1, speedK: 1, timedJump: [false, false, false], noAttackJump: true, feint: false, lobMisread: 0, flatMisread: 0 },
  // Stands near the net and meets most balls with a timed jump; reads a lob too short, so a lob drops behind it.
  smasher: { planWeights: [1, 0, 4], planOff: [22, 9, 30], homeShift: 60, reactK: 1, errK: 0.5, errAdd: 10, jumpPK: 1, speedK: 1.1, timedJump: [true, false, true], noAttackJump: false, feint: false, lobMisread: 60, flatMisread: 0 },
  // Mostly high, careful lobs from a timed jump, slow to react and to run; reads a flat ball too short, so it gets past.
  lobber: { planWeights: [1, 4, 0], planOff: [22, 12, 36], homeShift: 0, reactK: 1.5, errK: 0.2, easyErrK: 0.4, errAdd: 0, jumpPK: 1, speedK: 0.8, timedJump: [false, true, false], noAttackJump: false, feint: false, lobMisread: 0, flatMisread: 110 },
  // Re-picks its plan at every look at the ball, so its run keeps changing; a flat ball catches it wrong-footed.
  trickster: { planWeights: [1, 1, 1], planOff: [22, 9, 36], homeShift: 0, reactK: 1, errK: 1, errAdd: 0, jumpPK: 1, speedK: 1, timedJump: [false, false, false], noAttackJump: false, feint: true, lobMisread: 0, flatMisread: 70 },
  // Stands back, reacts and runs fast; runs too deep under a lob, so a lob drops in front of it.
  sprinter: { planWeights: [3, 1, 1], planOff: [22, 9, 36], homeShift: -40, reactK: 0.5, errK: 1, errAdd: 0, jumpPK: 1, speedK: 1.25, timedJump: [false, false, false], noAttackJump: false, feint: false, lobMisread: -20, flatMisread: 0 },
};

/** Whether `v` names a known personality. */
export const isBotPersonality = (v: unknown): v is BotPersonalityId => typeof v === 'string' && Object.hasOwn(BOT_PERSONALITIES, v);

/** The personality of both sides when a match names none: the bot of before #1724. */
export const CLASSIC_PAIR: readonly [BotPersonalityId, BotPersonalityId] = ['classic', 'classic'];
