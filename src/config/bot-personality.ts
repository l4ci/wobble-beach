/**
 * Bot personalities (#1724): a named set of factors on the numbers the one bot (`src/sim/bot.ts`) already reads. The level stays
 * the difficulty; the bot plays `level × personality`. `classic` changes no number and draws no extra random value: it is the bot
 * from before personalities, bit for bit, and what a config, replay or ticket without a personality plays.
 */
export type BotPersonalityId = 'classic' | 'lobber';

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
  reactK: number; errK: number; jumpPK: number; speedK: number;
  /** Behaviour switch: on the lob plan, aim at a jump contact and always jump at a fixed time before the ball arrives (no random draw), so the rising wobble sends the ball up high. */
  lobJump: boolean;
}

export const BOT_PERSONALITIES: Readonly<Record<BotPersonalityId, BotPersonality>> = {
  classic: { planWeights: [3, 1, 1], planOff: [22, 9, 36], homeShift: 0, reactK: 1, errK: 1, jumpPK: 1, speedK: 1, lobJump: false },
  // Mostly high, careful lobs from a timed jump; slow to react and to run, so a quick flat ball catches it out.
  lobber: { planWeights: [1, 4, 0], planOff: [22, 12, 36], homeShift: 0, reactK: 2, errK: 0.75, jumpPK: 1, speedK: 0.8, lobJump: true },
};

/** Whether `v` names a known personality. */
export const isBotPersonality = (v: unknown): v is BotPersonalityId => typeof v === 'string' && Object.hasOwn(BOT_PERSONALITIES, v);

/** The personality of both sides when a match names none: the bot of before #1724. */
export const CLASSIC_PAIR: readonly [BotPersonalityId, BotPersonalityId] = ['classic', 'classic'];
