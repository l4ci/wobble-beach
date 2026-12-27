/** Numbers of the three playtest moves (#2982): crouch, spike and dive. The same for both players. A change here needs a new version in `sim/moves.ts`. */
/** Share of the usual hit speed a ball keeps at a crouched wobble, and share of the run speed while crouched. */
export const CROUCH_BALL = 0.5, CROUCH_RUN = 0.5;
/** Spike speed as a share of the usual hit speed; share of it after a press at the wrong time. */
export const SPIKE_POWER = 1.6, SPIKE_WEAK = 0.55;
/** Ticks before the contact in which the press counts; ticks until the next try; ticks in the air before a press counts. */
export const SPIKE_WINDOW = 8, SPIKE_COOLDOWN = 180, SPIKE_MIN_AIR = 8;
/** Slide length in px, ticks it takes, ticks without control after it. */
export const DIVE_LENGTH = 200, DIVE_TICKS = 20, DIVE_RECOVERY = 30;
/** Standard-mapping pad buttons that crouch: B and D-pad down, each only while the player has no other use for it. */
export const PAD_CROUCH = [1, 13] as const;
/** Ticks a dive asked for in the air waits for the landing (0.17 s). */
export const DIVE_WAIT = 10;
/** Chance per ball that a bot of the level (Easy, Medium, Hard) uses a spike, a crouch or a dive. */
export const BOT_SPIKE = [0, 0.5, 0.9], BOT_CROUCH = [0, 0.5, 0.9], BOT_DIVE = [0, 0.5, 0.9];
/** Px a bot dives before it would really miss the ball: it shows the move more often and keeps the bots as strong as without the moves. */
export const BOT_DIVE_EARLY = 44;
