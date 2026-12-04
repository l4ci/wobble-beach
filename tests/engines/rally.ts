import type { CustomRules, GameMode } from '../../src/config/rules';
import { IDLE } from '../../src/sim/input-frame';
import type { InputLog, ReplayRules } from '../../src/sim/replay';
import type { InputFrame } from '../../src/sim/types';

export interface GoldenConfig { mode: GameMode; level: number; setsMode: 1 | 3; turbo: boolean; custom: CustomRules; MAX_TOUCHES: number; BALL_R: number }

export { IDLE };

export const rulesOf = (c: GoldenConfig): ReplayRules => ({ simVersion: 4, mode: c.mode, custom: c.custom, turbo: c.turbo, setsMode: c.setsMode, level: c.level, ballR: c.BALL_R, maxTouches: c.MAX_TOUCHES });

/** The golden 2p rally (3000 ticks). Seed as in rally-golden.test.ts: 2p physics draws no randomness. */
export const rallyFrom = ({ config, inputs }: { config: GoldenConfig; inputs: [InputFrame, InputFrame][] }): InputLog =>
  ({ seed: 1, rules: rulesOf(config), frames: inputs });

/** What a lockstep match with `delay` really executes: the frame sampled at t runs at t + delay, idle before that. */
export function delayedLog(log: InputLog, delay: number, ticks: number): InputLog {
  return { ...log, frames: Array.from({ length: ticks }, (_, t) => (t < delay ? [IDLE, IDLE] as const : log.frames[t - delay]!)) };
}

/**
 * The log with the signed zeros a client can hold (#1329): every third frame's resting axis is `-0`, and every sixth also
 * drags at `-0` px. Both must hash like `0` in the match chain on every engine (the wire and the server keep no sign).
 */
export function signedZeros(log: InputLog): InputLog {
  return { ...log, frames: log.frames.map((pair, t) => pair.map(f => (t % 3 !== 0 ? f : { ...f, axis: f.axis === 0 ? -0 : f.axis, ...(t % 6 === 0 ? { dragX: -0 } : {}) })) as unknown as [InputFrame, InputFrame]) };
}
