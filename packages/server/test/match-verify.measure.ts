// Measures the match verifier's cost for a log of the replay cap (648_000 ticks); not part of the suite.
// Run: node --import tsx test/match-verify.measure.ts   (from packages/server)
import { MAX_TICKS, MOVES, MOVES_STANDARD, TEAM, TEAM_VERSION, encodeInputBody, inputFrames, installMoves, installTeam, scanInputBody, startResimulation, ONLINE_LEVEL } from '@wobble/shared/match';
import type { FramePair, InputFrame, PlaceFrames, ReplayRules } from '@wobble/shared/match';
import { matchDigest } from '../src/match-digest';

installMoves(MOVES); installTeam(TEAM);
const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const keyOnly = (t: number): FramePair => {
  const phase = Math.floor(t / 40) % 4;
  return [{ ...IDLE, left: phase === 0, right: phase === 2, jump: t % 90 < 20, jumpPressed: t % 90 === 0 }, { ...IDLE, right: phase === 1, left: phase === 3 }];
};
const touchHeavy = (t: number): FramePair => [
  { ...IDLE, axis: ((t * 37) % 2049 - 1024) / 1024, dragX: (t * 7) % 800, jump: t % 3 === 0, jumpPressed: t % 5 === 0 },
  { ...IDLE, axis: ((t * 91) % 2049 - 1024) / 1024, dragX: (t * 13) % 800, jump: t % 7 === 0, jumpPressed: t % 11 === 0 },
];
const four = (make: (t: number) => FramePair) => (t: number): PlaceFrames => { const [a, b] = make(t), [c, d] = make(t + 17); return [a, b, { ...c, crouch: t % 50 < 10 }, { ...d, dive: t % 200 === 0 }]; };
/** Two against two (#3327), one person with three bots: the same log in place 2. */
const solo = (t: number): PlaceFrames => [IDLE, IDLE, { ...keyOnly(t)[0], crouch: t % 50 < 10, dive: t % 200 === 0 }, IDLE];
const ms = (from: bigint) => Number((process.hrtime.bigint() - from) / 1_000n) / 1000;

const PAIR: ReplayRules = { mode: 'online', custom: { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 }, turbo: false, setsMode: 1, level: ONLINE_LEVEL };
const teamOf = (...bots: [boolean, boolean, boolean, boolean]): ReplayRules => ({ ...PAIR, mode: bots.filter(b => !b).length > 1 ? '2p' : 'bot', level: 2, moves: MOVES_STANDARD, team: { v: TEAM_VERSION, bots, own: bots.indexOf(false) as 0 | 2 } });
const CASES: [string, (t: number) => PlaceFrames, ReplayRules][] = [
  ['key-only', keyOnly, PAIR], ['touch-heavy', touchHeavy, PAIR],
  ['team-solo', solo, teamOf(true, true, false, true)], ['team-four', four(keyOnly), teamOf(false, false, false, false)], ['team-four-touch-heavy', four(touchHeavy), teamOf(false, false, false, false)],
];
for (const [name, make, rules] of CASES) {
  const frames = Array.from({ length: MAX_TICKS }, (_, t) => make(t));
  const body = encodeInputBody(frames), places = rules.team ? 4 : 2;
  const bytes = Buffer.byteLength(body);
  let t0 = process.hrtime.bigint();
  const scanned = scanInputBody(body, MAX_TICKS, undefined, places);
  const scanMs = ms(t0);
  t0 = process.hrtime.bigint();
  await matchDigest('measure', MAX_TICKS, inputFrames(body, MAX_TICKS, places));
  const digestMs = ms(t0);
  t0 = process.hrtime.bigint();
  const sim = startResimulation({ seed: 7, rules }, inputFrames(body, MAX_TICKS, places));
  let outcome = sim.advance(4096), slices = 1, longest = 0;
  while (!outcome) { const s = process.hrtime.bigint(); outcome = sim.advance(4096); longest = Math.max(longest, ms(s)); slices++; }
  const simMs = ms(t0);
  console.log(JSON.stringify({ name, ticks: MAX_TICKS, bodyBytes: bytes, overByteLimit: bytes > 1_048_576, scanOk: scanned, scanMs, decodePlusDigestMs: digestMs,
    resim: { ticksStepped: outcome.ticks, finished: outcome.finish !== null, decodePlusResimMs: simMs, slices, longestSliceMs: longest, msPer1000Ticks: +(simMs / (outcome.ticks / 1000)).toFixed(3), projectedFullCapMs: Math.round(simMs / outcome.ticks * MAX_TICKS) } }));
}
