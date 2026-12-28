import { MOVE_NUMBER_NAMES, type MatchMovesRules, type MoveNumbers } from '@wobble/shared/protocol';

/**
 * Numbers of the three playtest moves (#2982): crouch, spike and dive. The same for both players. A match carries them in its rules
 * (`moves`, #3063), so a replay, the server and both players of an online match calculate with the numbers it was started with.
 */
export type { MoveNumbers } from '@wobble/shared/protocol';
export type MoveNumber = keyof MoveNumbers;
export type MovesRules = MatchMovesRules;

interface Range { readonly standard: number; readonly min: number; readonly max: number; readonly step: 0.01 | 1 }
/** Standard value and allowed range of every number. The simulation stays sound at both ends (`tests/unit/sim/moves-numbers.test.ts`). */
export const MOVE_NUMBERS: { readonly [K in MoveNumber]: Range } = {
  /** Share of its height a wobble loses when it is fully crouched. */
  crouchHeight: { standard: 0.3, min: 0.1, max: 0.46, step: 0.01 },
  /** Share of the usual hit speed a ball keeps at a crouched wobble, and share of the run speed while crouched. */
  crouchBall: { standard: 0.5, min: 0.2, max: 1, step: 0.01 },
  crouchRun: { standard: 0.5, min: 0.2, max: 1, step: 0.01 },
  /** Spike speed as a share of the usual hit speed; share of it after a press at the wrong time. */
  spikePower: { standard: 1.6, min: 1, max: 2, step: 0.01 },
  spikeWeak: { standard: 0.55, min: 0.2, max: 1, step: 0.01 },
  /** Ticks before the contact in which the press counts; ticks until the next try; ticks in the air before a press counts. */
  spikeWindow: { standard: 8, min: 2, max: 20, step: 1 },
  spikeCooldown: { standard: 180, min: 30, max: 600, step: 1 },
  spikeMinAir: { standard: 8, min: 1, max: 20, step: 1 },
  /** Slide length in px, ticks it takes, ticks without control after it. */
  diveLength: { standard: 200, min: 80, max: 320, step: 1 },
  diveTicks: { standard: 20, min: 12, max: 40, step: 1 },
  diveRecovery: { standard: 30, min: 0, max: 90, step: 1 },
};
const fits = (v: unknown, { min, max, step }: Range): boolean => typeof v === 'number' && v >= min && v <= max && (step === 1 ? Number.isInteger(v) : Math.round(v * 100) / 100 === v);

/** The one check of the moves in the rules of a match, for replays, the handshake and the server: version 1, or every number and nothing else. */
export function isMovesRules(v: unknown): v is MovesRules {
  if (v === 1) return true;
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return r.v === 2 && Object.keys(r).length === MOVE_NUMBER_NAMES.length + 1
    && MOVE_NUMBER_NAMES.every(k => fits(r[k], MOVE_NUMBERS[k]));
}
export function sameMoves(a: MovesRules | undefined, b: MovesRules | undefined): boolean {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  return a.v === b.v && MOVE_NUMBER_NAMES.every(k => a[k] === b[k]);
}

/** Height a full crouch loses in version 1. The renderer draws `cos.low` = 1 this flat; a match with a smaller number reaches a smaller `cos.low`. */
export const CROUCH_FLAT = 0.46;
/** The numbers of version 1. Never change them: recorded matches play with them. */
export const MOVES_V1: MoveNumbers = Object.freeze({
  crouchHeight: CROUCH_FLAT, crouchBall: 0.5, crouchRun: 0.5, spikePower: 1.6, spikeWeak: 0.55, spikeWindow: 8, spikeCooldown: 180, spikeMinAir: 8,
  diveLength: 200, diveTicks: 20, diveRecovery: 30,
});
/** What a new playtest match plays with. */
export const MOVES_STANDARD: MoveNumbers & { readonly v: 2 } = Object.freeze({ v: 2, ...(Object.fromEntries(MOVE_NUMBER_NAMES.map(k => [k, MOVE_NUMBERS[k].standard])) as MoveNumbers) });

/** Standard-mapping pad buttons that crouch: B and D-pad down, each only while the player has no other use for it. */
export const PAD_CROUCH = [1, 13] as const;
/** Ticks a dive asked for in the air waits for the landing (0.17 s). */
export const DIVE_WAIT = 10;
/** Chance per ball that a bot of the level (Easy, Medium, Hard) uses a spike, a crouch or a dive. */
export const BOT_SPIKE = [0, 0.5, 0.9], BOT_CROUCH = [0, 0.5, 0.9], BOT_DIVE = [0, 0.5, 0.9];
/** Px a bot dives before it would really miss the ball: it shows the move more often and keeps the bots as strong as without the moves. */
export const BOT_DIVE_EARLY = 44;
