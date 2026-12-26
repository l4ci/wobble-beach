import { CUSTOM_DEFAULT, speedFactor, type RuleInputs } from '../../src/config/rules';
import type { Channel } from '../../src/net/channel';
import { delayFor } from '../../src/net/handshake';
import { createLockstep } from '../../src/net/lockstep';
import { createRunner } from '../../src/net/runner';
import { checksumMatch } from '../../src/sim/checksum';
import { equal, IDLE } from '../../src/sim/input-frame';
import { newMatchState, restartMatch, stepMatch } from '../../src/sim/match';
import { configFromRules } from '../../src/sim/replay';
import { seededRng } from '../../src/sim/rng';
import type { InputFrame, MatchState, Side } from '../../src/sim/types';

/**
 * What a player of an online match sees and feels, measured on one production runner (#2653). The model
 * (`tests/unit/net/experience-model.ts`) and the browser harness share this file, so both report the same quantities.
 */
export interface ExperienceScenario {
  name: string;
  /** One-way delay of what side 0 and what side 1 sends. */
  oneWayMs: readonly [number, number];
  /** Starts of the loss bursts (both directions lose everything for `BURST_MS`). */
  burstsMs: readonly number[];
  /** Starts of the main-thread hitches of side 0 (`HITCH_MS` each). */
  hitchesMs: readonly number[];
}

export const BURST_MS = 150, HITCH_MS = 250, SECONDS = 60;
const BURSTS = [10_000, 20_000, 30_000, 40_000, 50_000], HITCHES = [15_000, 25_000, 35_000, 45_000, 55_000];
const EVEN = [60, 60] as const, UNEVEN = [20, 100] as const;

/** All have a 120 ms round trip, so `delayFor` picks the same input buffer for each. */
export const SCENARIOS: readonly ExperienceScenario[] = [
  { name: 'symmetric', oneWayMs: EVEN, burstsMs: [], hitchesMs: [] },
  { name: 'uneven delay', oneWayMs: UNEVEN, burstsMs: [], hitchesMs: [] },
  { name: 'loss burst', oneWayMs: EVEN, burstsMs: BURSTS, hitchesMs: [] },
  { name: 'hitch', oneWayMs: EVEN, burstsMs: [], hitchesMs: HITCHES },
  { name: 'combined', oneWayMs: UNEVEN, burstsMs: BURSTS, hitchesMs: HITCHES },
];

export const speedOf = (turbo: boolean) => speedFactor({ mode: 'online', turbo, setsMode: 5, custom: CUSTOM_DEFAULT });
export const delayOf = (s: ExperienceScenario, turbo: boolean) => delayFor(s.oneWayMs[0] + s.oneWayMs[1], 1000 / 60 / speedOf(turbo));

/**
 * The changing controls of #829/#909/#1880, by simulation tick: the same in every scenario, at both speeds and in the browser.
 * `phase` starts the script that many ticks later, which meets the ball elsewhere: phase 0 is the original.
 */
export const scripted = (side: Side, phase = 0) => (tick: number): InputFrame => {
  const t = tick + phase, right = (t + side * 37) % 90 < 45;
  return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 };
};

const positions = (m: MatchState) => [m.ball, ...m.blobs].map(p => ({ x: p.x, y: p.y }));
const percentile = (values: readonly number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
};

export interface ExperiencePeerOptions {
  side: Side; delay: number; turbo: boolean; rules: RuleInputs; seed: number; channel: Channel; now: () => number;
  input?: (tick: number) => InputFrame;
  /** Default: nothing, the caller reads `lockstep.state`. */
  onDesync?: (tick: number) => void;
  /** The clock alignment of #2925; absent: off, as before. */
  align?: { startDelayMs: number; on: () => boolean };
  /** The match is paused while this is true. */
  held?: () => boolean;
}

export type ExperiencePeer = ReturnType<typeof createExperiencePeer>;
export interface ExperienceRun { result: ReturnType<ExperiencePeer['result']>; through: number; confirmed: number; state: string; sums: [number, number][] }

/** The host calls `tick()` for every due simulation tick and `draw(at)` once per frame, as `startLoop` does. */
export function createExperiencePeer({ side, delay, turbo, rules, seed, channel, now, input = scripted(side), onDesync = () => {}, align, held }: ExperiencePeerOptions) {
  const cfg = configFromRules({ ...rules, mode: 'online', setsMode: 5, turbo }), rng = seededRng(seed);
  const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['P1', 'P2']);
  restartMatch(match, cfg, rng);
  const lockstep = createLockstep({ side, delay, checksumEvery: 30 });

  const sums = new Map<number, number>();
  const ballPx: number[] = [], playerPx: number[] = [], stallMs: number[] = [], inputMs: number[] = [];
  let corrections = 0, over = false, stalledTicks = 0, stalledSince: number | null = null, draws = 0, lead = 0;
  /** The newest drawn picture, while some of it was predicted: tick count and positions. `confirmed` is its final version once known. */
  let shown: { through: number; at: ReturnType<typeof positions>; confirmed: ReturnType<typeof positions> | null } | null = null;
  let lastDraw: number | null = null, lastInput = IDLE;
  const waiting: { tick: number; from: number }[] = [];

  const runner = createRunner({
    match, cfg, rng, lockstep, channel, now, held, tickMs: 1000 / 60 / speedOf(turbo),
    ...(align ? { startDelayMs: align.startDelayMs, aligned: align.on } : {}),
    sampleLocal(t) {
      const frame = input(t);
      // A press can land in this sample from the draw before it on: the longest wait a player can have for this change.
      if (lastDraw !== null && !equal(frame, lastInput)) waiting.push({ tick: t + delay, from: lastDraw });
      lastInput = frame;
      return frame;
    },
    onDesync,
    onEvents(_events, tick) {
      // Confirmation may pass the drawn tick before the next draw.
      if (tick + 1 === shown?.through) shown.confirmed = positions(match);
      if ((tick + 1) % 30 === 0) sums.set(tick + 1, checksumMatch(match));
      over ||= match.phase === 'over';
    },
  });

  /** The drawn tick again, from the confirmed state and the inputs known now. Replays with its own random source. */
  function recompute(through: number) {
    const shadow = structuredClone(match), shadowRng = seededRng(0);
    shadowRng.seek(rng.state());
    for (let tick = runner.confirmedTicks; tick < through; tick++) {
      const inputs = lockstep.predictedInputsFor(tick);
      if (!inputs) throw new Error('missing input for corrected preview');
      if (shadow.phase !== 'over') stepMatch(shadow, cfg, inputs, shadowRng);
    }
    return positions(shadow);
  }

  return {
    runner, lockstep, sums,
    tick(): void {
      if (runner.tick()) {
        if (stalledSince !== null) { stallMs.push(now() - stalledSince); stalledSince = null; }
      } else if (runner.ticks > 0) { stalledTicks++; stalledSince ??= now(); }   // the wait for the start freezes no picture of a rally
    },
    draw(at: number): void {
      if (shown) {
        const actual = shown.confirmed ?? recompute(shown.through);
        const px = shown.at.map((p, i) => Math.hypot(p.x - actual[i]!.x, p.y - actual[i]!.y));
        const player = Math.max(px[1]!, px[2]!);
        if (px[0]! > 0) ballPx.push(px[0]!);
        if (player > 0) playerPx.push(player);
        if (px[0]! > 0 || player > 0) corrections++;
      }
      while (waiting[0] && waiting[0].tick < runner.ticks) inputMs.push(at - waiting.shift()!.from);
      shown = runner.ticks > runner.confirmedTicks ? { through: runner.ticks, at: positions(runner.preview), confirmed: null } : null;
      draws++; lead += runner.ticks - runner.confirmedTicks;
      lastDraw = at;
      runner.recordFrame(at);
    },
    /** Every single observation, so that runs can be pooled. `corrections`: draws that moved the ball or a player. */
    result: () => ({
      net: runner.netStats(), over, corrections, ballPx: [...ballPx], playerPx: [...playerPx], stalledTicks, inputMs: [...inputMs],
      stallMs: stalledSince === null ? [...stallMs] : [...stallMs, now() - stalledSince],
      /** Mean ticks the picture ran ahead of the confirmed state. */
      meanPredictedTicks: lead / Math.max(1, draws),
    }),
  };
}

/** One report row for one side, over all its runs of `seconds` each. Counts and sums are per minute. */
export function reportRow(source: 'model' | 'browser', s: ExperienceScenario, turbo: boolean, side: number, runs: readonly ExperienceRun['result'][], seconds = SECONDS) {
  const pool = (pick: (r: ExperienceRun['result']) => readonly number[]) => runs.flatMap(pick);
  const minutes = runs.length * seconds / 60, perMinute = (n: number) => +(n / minutes).toFixed(1);
  const ball = pool(r => r.ballPx), player = pool(r => r.playerPx), stalls = pool(r => r.stallMs), press = pool(r => r.inputMs);
  return {
    source, scenario: s.name, speed: turbo ? 'Turbo' : 'normal', side, minutes, delay: runs[0]!.net.delay, rttMs: Math.round(runs.at(-1)!.net.rttMs ?? 0),
    ballCorrections: perMinute(ball.length), ballMedianPx: +percentile(ball, 0.5).toFixed(1), ballMaxPx: +Math.max(0, ...ball).toFixed(1),
    playerCorrections: perMinute(player.length), playerMaxPx: +Math.max(0, ...player).toFixed(1),
    runnerCorrections: perMinute(runs.reduce((n, r) => n + r.net.corrections, 0)),
    stalls: perMinute(stalls.length), stalledMs: Math.round(stalls.reduce((a, b) => a + b, 0) / minutes), longestStallMs: Math.round(Math.max(0, ...stalls)),
    inputs: press.length, inputMedianMs: Math.round(percentile(press, 0.5)), inputP95Ms: Math.round(percentile(press, 0.95)), inputMaxMs: Math.round(Math.max(0, ...press)),
    meanPredictedTicks: +(runs.reduce((n, r) => n + r.meanPredictedTicks, 0) / runs.length).toFixed(1),
    longestFrameGapMs: Math.round(Math.max(...runs.map(r => r.net.maxFrameGapMs))),
  };
}

/** The last checkpoint both peers confirmed, with both checksums. */
export function commonCheckpoint(sums: readonly ReadonlyMap<number, number>[]) {
  const tick = Math.max(-1, ...[...sums[0]!.keys()].filter(t => sums[1]!.has(t)));
  return { tick, sums: sums.map(s => s.get(tick)) };
}
