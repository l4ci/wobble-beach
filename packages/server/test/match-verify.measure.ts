// Measures the match verifier's cost for a log of the replay cap (648_000 ticks); not part of the suite.
// Run: node --import tsx test/match-verify.measure.ts   (from packages/server)
import { MAX_TICKS, encodeInputBody, inputFrames, scanInputBody, startResimulation, ONLINE_LEVEL } from '@wobble/shared/match';
import type { FramePair, InputFrame } from '@wobble/shared/match';
import { matchDigest } from '../src/match-digest';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const keyOnly = (t: number): FramePair => {
  const phase = Math.floor(t / 40) % 4;
  return [{ ...IDLE, left: phase === 0, right: phase === 2, jump: t % 90 < 20, jumpPressed: t % 90 === 0 }, { ...IDLE, right: phase === 1, left: phase === 3 }];
};
const touchHeavy = (t: number): FramePair => [
  { ...IDLE, axis: ((t * 37) % 2049 - 1024) / 1024, dragX: (t * 7) % 800, jump: t % 3 === 0, jumpPressed: t % 5 === 0 },
  { ...IDLE, axis: ((t * 91) % 2049 - 1024) / 1024, dragX: (t * 13) % 800, jump: t % 7 === 0, jumpPressed: t % 11 === 0 },
];
const ms = (from: bigint) => Number((process.hrtime.bigint() - from) / 1_000n) / 1000;

for (const [name, make] of [['key-only', keyOnly], ['touch-heavy', touchHeavy]] as const) {
  const frames = Array.from({ length: MAX_TICKS }, (_, t) => make(t));
  const body = encodeInputBody(frames);
  const bytes = Buffer.byteLength(body);
  let t0 = process.hrtime.bigint();
  const scanned = scanInputBody(body, MAX_TICKS);
  const scanMs = ms(t0);
  t0 = process.hrtime.bigint();
  await matchDigest('measure', MAX_TICKS, inputFrames(body, MAX_TICKS));
  const digestMs = ms(t0);
  t0 = process.hrtime.bigint();
  const sim = startResimulation({ seed: 7, rules: { mode: 'online', custom: { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 }, turbo: false, setsMode: 1, level: ONLINE_LEVEL } }, inputFrames(body, MAX_TICKS));
  let outcome = sim.advance(4096), slices = 1, longest = 0;
  while (!outcome) { const s = process.hrtime.bigint(); outcome = sim.advance(4096); longest = Math.max(longest, ms(s)); slices++; }
  const simMs = ms(t0);
  console.log(JSON.stringify({ name, ticks: MAX_TICKS, bodyBytes: bytes, overByteLimit: bytes > 1_048_576, scanOk: scanned, scanMs, decodePlusDigestMs: digestMs,
    resim: { ticksStepped: outcome.ticks, finished: outcome.finish !== null, decodePlusResimMs: simMs, slices, longestSliceMs: longest, msPer1000Ticks: +(simMs / (outcome.ticks / 1000)).toFixed(3), projectedFullCapMs: Math.round(simMs / outcome.ticks * MAX_TICKS) } }));
}
