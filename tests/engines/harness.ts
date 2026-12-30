import { setBreakProfile } from './set-break-profile';
import { createExperiencePeer, HITCH_MS, speedOf, type ExperienceRun } from './online-experience';
import { startLoop } from '../../src/game/loop';
import { runProfile, correctionFixtures, type Profile } from './rollback-profile';
import { runTeamProfile } from './team-rollback-profile';
import rally from '../fixtures/golden/rally-2p.json';
import { broadcastChannel } from '../../src/net/channel-broadcast';
import type { Channel } from '../../src/net/channel';
import { startDelayMs } from '../../src/net/clock-align';
import { createLockstep, type Lockstep } from '../../src/net/lockstep';
import { createRunner, type Runner } from '../../src/net/runner';
import { connectSignaling } from '../../src/net/signaling';
import { ConnectError, connectPeer, type PairType, type PeerLink } from '../../src/net/webrtc';
import { sceneryChecksum } from '../../src/fx/scenery-plan';
import * as canonical from '../../src/profile/canonical-match';
import { checksumMatch } from '../../src/sim/checksum';
import { newMatchState, restartMatch } from '../../src/sim/match';
import { MOVES } from '../../src/sim/moves';
import { installMoves } from '../../src/sim/moves-port';
import { configFromRules, replayMatch, type InputLog } from '../../src/sim/replay';
import { seededRng } from '../../src/sim/rng';
import type { InputFrame, MatchState, Side } from '../../src/sim/types';
import { delayedLog, IDLE, rallyFrom, signedZeros } from './rally';
import { createMatchChain } from '../../src/net/match-chain';
import { watchCatchUp, watchCost } from './watch-cost';
import { observe, type ConformanceFixture, type Observed } from '../fixtures/conformance/conformance';

interface PairResult { sums: number[]; states: string[]; ticks: number[]; maxWait: number }

interface NetResult { sum: number; state: string; ticks: number; pair: PairType }

declare global {
  interface Window {
    __wbSetBreak: typeof setBreakProfile;
    /** What live watching costs a player and a spectator (#2895), see `watch-cost.ts`. */
    __wbWatch: { cost: typeof watchCost; catchUp: typeof watchCatchUp };
    __wbRollback: (profile: Profile, speed: number, prediction?: number) => ReturnType<typeof runProfile>;
    __wbCorrections: typeof correctionFixtures;
    /** Two linked devices in a match of two against two (#3000). */
    __wbTeam: typeof runTeamProfile;
    __wbChecksum: (log: InputLog) => number;
    /** Re-simulates and settles a conformance fixture (#1078) with the production build of the canonical boundary. */
    __wbConformance: (fx: ConformanceFixture) => Observed;
    __wbSceneryChecksum: typeof sceneryChecksum;
    __wbLockstepPair: (delay: number, ticks: number) => Promise<PairResult>;
    /** `__wbLockstepPair` over the signed-zero rally, each seat feeding a ticket's match chain from its confirmed frames (#1329). */
    __wbChainPair: (delay: number, ticks: number, ticket: string) => Promise<{ links: string[][]; ticks: number[]; states: string[] }>;
    /** Makes a room on the signaling server at `signalUrl`; resolves with its code. The connection continues in the background. */
    __wbNetHost: (signalUrl: string) => Promise<string>;
    /** Joins room `code`; resolves when the DataChannel is open. */
    __wbNetJoin: (signalUrl: string, code: string) => Promise<void>;
    /** Resolves once the host's DataChannel is open (a joiner has that from `__wbNetJoin`). */
    __wbNetReady: () => Promise<void>;
    /** Plays `ticks` lockstep ticks as the host (side 0) or guest (side 1) over the link, ends in the checksum. */
    __wbNetPlay: (delay: number, ticks: number) => Promise<NetResult>;
    /** `__wbNetPlay` that records stalls (frames without a tick, and their runs) for the loss measurement of #909. With `rttMs` both sides start and stay in step as in the game (#2925). */
    __wbNetStalls: (delay: number, ticks: number, prediction: 0 | 8, rttMs?: number) => Promise<{ ticks: number; state: string; frames: number; stalledFrames: number; episodes: number[]; corrections: number; over: boolean; ms: number; sum: number }>;
    /** Plays the production runner under the production frame loop for `seconds` and measures corrections, stalls and input-to-display time (#2653). */
    __wbNetExperience: (o: { delay: number; turbo: boolean; seconds: number; hitchesMs: readonly number[] }) => Promise<ExperienceRun>;
  }
}

const TICK_MS = 1000 / 60;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;

window.__wbSetBreak = setBreakProfile;
window.__wbRollback = (profile, speed, prediction = 8) => runProfile(profile, speed, prediction, () => performance.now());
window.__wbCorrections = correctionFixtures;
window.__wbTeam = runTeamProfile;
installMoves(MOVES);
window.__wbChecksum = log => checksumMatch(replayMatch(log));
window.__wbConformance = fx => observe(canonical, fx);
window.__wbSceneryChecksum = sceneryChecksum;

const LOG = rallyFrom(rally as unknown as Parameters<typeof rallyFrom>[0]);

interface Peer { match: MatchState; lockstep: Lockstep; runner: Runner }

function peer(side: Side, channel: Channel, delay: number, log: InputLog = LOG, onInputs?: (runner: Runner, tick: number, inputs: readonly [InputFrame, InputFrame]) => void): Peer {
  const cfg = configFromRules(log.rules);
  const rng = seededRng(log.seed);
  const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  restartMatch(match, cfg, rng);
  const lockstep = createLockstep({ side, delay, checksumEvery: 30 });
  const sampleLocal = (t: number) => log.frames[t]?.[side] ?? IDLE;
  const runner: Runner = createRunner({ maxPredictionTicks: 0, match, cfg, rng, lockstep, channel, sampleLocal, onDesync: () => {}, ...(onInputs ? { onInputs: (tick: number, inputs: readonly [InputFrame, InputFrame]) => onInputs(runner, tick, inputs) } : {}) });
  return { match, lockstep, runner };
}

/** Both runners in this document, one turn each per game tick. `maxWait`: most turns any one tick spent waiting. */
window.__wbLockstepPair = async (delay, ticks) => {
  const channels = [broadcastChannel('wb-lockstep-pair'), broadcastChannel('wb-lockstep-pair')] as const;
  const peers = [peer(0, channels[0], delay), peer(1, channels[1], delay)];
  const waits = [0, 0];
  let maxWait = 0;
  const running = (p: Peer) => p.runner.ticks < ticks && p.lockstep.state !== 'desync';
  while (peers.some(running)) {
    peers.forEach((p, i) => {
      if (!running(p)) return;
      if (p.runner.tick()) waits[i] = 0;
      else maxWait = Math.max(maxWait, ++waits[i]!);
    });
    await pause(TICK_MS);
  }
  await pause(100);   // the last checksums are still on their way
  const result = {
    sums: peers.map(p => checksumMatch(p.match)), states: peers.map(p => p.lockstep.state),
    ticks: peers.map(p => p.runner.ticks), maxWait,
  };
  for (const p of peers) p.runner.dispose();
  for (const c of channels) c.close();
  return result;
};

window.__wbChainPair = async (delay, ticks, ticket) => {
  const channels = [broadcastChannel('wb-chain-pair'), broadcastChannel('wb-chain-pair')] as const;
  const log = signedZeros(LOG), chains = [createMatchChain(ticket), createMatchChain(ticket)];
  // As `online-match.ts` feeds a ticket's seat: only ticks that ran the sim.
  const peers = ([0, 1] as const).map(side => peer(side, channels[side], delay, log, (runner, tick, inputs) => { if (runner.stepped === tick + 1) chains[side]!.push(inputs); }));
  const running = (p: Peer) => p.runner.ticks < ticks && p.lockstep.state !== 'desync';
  while (peers.some(running)) {
    for (const p of peers) if (running(p)) p.runner.tick();
    await pause(TICK_MS);
  }
  await pause(100);
  const links = await Promise.all(chains.map(c => Promise.all(Array.from({ length: c.strides }, (_, k) => c.link(k + 1)))));
  const result = { links, ticks: peers.map(p => p.runner.stepped), states: peers.map(p => p.lockstep.state) };
  for (const p of peers) p.runner.dispose();
  for (const c of channels) c.close();
  return result;
};

let link: Promise<PeerLink> | null = null;
let netSide: Side = 0;
const TIMEOUT = 15_000;

window.__wbNetHost = signalUrl => new Promise((resolve, reject) => {
  netSide = 0;
  link = connectPeer({ role: 'host', signaling: connectSignaling(signalUrl), iceServers: [], timeoutMs: TIMEOUT, onRoom: resolve });
  link.catch(reject);
});
window.__wbNetJoin = async (signalUrl, code) => {
  netSide = 1;
  link = connectPeer({ role: 'guest', code, signaling: connectSignaling(signalUrl), iceServers: [], timeoutMs: TIMEOUT });
  await link;
};
window.__wbNetReady = async () => { await link; };
window.__wbNetPlay = async (delay, ticks) => {
  if (!link) throw new ConnectError('not-found');
  const l = await link;
  const p = peer(netSide, l.channel, delay);
  // Read halfway: neither side can finish without the inputs the other one still has to send, so both links are open. After the
  // play the other side may have closed already, and a closed connection has no pair any more.
  let pair: PairType | undefined;
  while (p.runner.ticks < ticks && p.lockstep.state !== 'desync') {
    if (pair === undefined && p.runner.ticks >= ticks / 2) pair = await l.pairType();
    p.runner.tick();
    await pause(TICK_MS);
  }
  await pause(300);   // the last checksums are still on their way
  const result = { sum: checksumMatch(p.match), state: p.lockstep.state, ticks: p.runner.ticks, pair: pair ?? 'unknown' };
  p.runner.dispose();
  l.close();
  return result;
};

/**
 * Like `__wbNetPlay`, but counts stalls for #909: a stall is a frame in which `runner.tick()` returned false, an episode is a
 * run of consecutive stalled frames. The input is scripted (the same as `tests/unit/net/packet-loss.test.ts`), so 6000 ticks
 * are a moving rally and not idle frames. `prediction` is the prediction window (0 = plain lockstep, 8 = the game's setting).
 * Without `rttMs` both sides start at once and nothing aligns their clocks, the setup of #909. With it they do what #2925 does in the
 * game: the guest starts when the host's `start` would arrive, the host waits its start delay, and the leading side runs slower.
 */
window.__wbNetStalls = async (delay, ticks, prediction, rttMs) => {
  if (!link) throw new ConnectError('not-found');
  const l = await link;
  const cfg = configFromRules(LOG.rules);
  const rng = seededRng(LOG.seed);
  const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  restartMatch(match, cfg, rng);
  const lockstep = createLockstep({ side: netSide, delay, checksumEvery: 30 });
  const sampleLocal = (t: number) => {
    const right = (t + netSide * 37) % 90 < 45;
    return { ...IDLE, left: !right, right, axis: right ? 1 : -1, jump: t % 70 === 0, jumpPressed: t % 70 === 0 };
  };
  const inStep = rttMs === undefined ? {} : { now: () => performance.now(), aligned: () => true, startDelayMs: netSide === 0 ? startDelayMs(rttMs, { delay, tickMs: TICK_MS }) : 0 };
  if (rttMs !== undefined && netSide === 1) await pause(rttMs / 2);
  const runner = createRunner({ maxPredictionTicks: prediction, match, cfg, rng, lockstep, channel: l.channel, sampleLocal, onDesync: () => {}, ...inStep });
  const episodes: number[] = [];
  let current = 0, stalledFrames = 0, frames = 0;
  // One game tick per animation-frame-free timer period, as the game's loop does at 60 Hz, measured in wall-clock time.
  const start = performance.now();
  let due = start;
  while (runner.ticks < ticks && lockstep.state !== 'desync') {
    const now = performance.now();
    if (now >= due) {
      due += TICK_MS / runner.pace();
      if (now - due > 100) due = now;   // a long browser pause is not replayed as catch-up
      const waitsForStart = rttMs !== undefined && runner.ticks === 0;   // the start delay freezes no picture of a rally
      if (!waitsForStart) frames++;
      if (runner.tick()) { if (current) episodes.push(current); current = 0; } else if (!waitsForStart) { stalledFrames++; current++; }
    }
    await pause(1);
  }
  if (current) episodes.push(current);
  await pause(500);
  const result = { ticks: runner.ticks, state: lockstep.state, frames, stalledFrames, episodes, corrections: runner.netStats().corrections, over: match.phase === 'over', ms: Math.round(performance.now() - start), sum: checksumMatch(match) };
  runner.dispose();
  l.close();
  return result;
};

/**
 * One side of the #2653 measurement: ticks and draws come from the game's own `startLoop` on real animation frames. A hitch
 * blocks this page's main thread, so its ticks, draws and message handlers all wait, as in a long task.
 */
window.__wbNetExperience = async ({ delay, turbo, seconds, hitchesMs }) => {
  if (!link) throw new ConnectError('not-found');
  const l = await link;
  const peer = createExperiencePeer({ side: netSide, delay, turbo, rules: LOG.rules, seed: LOG.seed, channel: l.channel, now: () => performance.now() });
  startLoop(() => peer.tick(), () => peer.draw(performance.now()), () => speedOf(turbo));
  for (const at of hitchesMs) setTimeout(() => { const end = performance.now() + HITCH_MS; while (performance.now() < end) { /* block */ } }, at);
  await pause(seconds * 1000);
  const result = peer.result(), through = peer.runner.ticks;
  // The loop keeps running, unmeasured, until this side has confirmed every tick it showed; then it feeds the other side a little longer.
  for (let i = 0; i < 100 && peer.runner.confirmedTicks < through; i++) await pause(50);
  await pause(1500);
  return { result, through, confirmed: peer.runner.confirmedTicks, state: peer.lockstep.state, sums: [...peer.sums] };
};

/** One side per tab: index.html?side=0 and index.html?side=1, see README.md. */
async function playInThisTab(side: Side, delay: number, ticks: number): Promise<void> {
  const channel = broadcastChannel('wb-lockstep-tabs');
  const p = peer(side, channel, delay);   // listens from here on: what the other tab sends after the hello is kept
  const show = (line: string) => { document.body.textContent = `side ${side} delay ${delay}: ${line}`; };

  show('waiting for the other tab');
  let met = false;
  channel.onMessage(msg => {
    if (msg.t === 'ping' && !met) { met = true; channel.send({ t: 'ping', n: 0 }); }
  });
  while (!met) { channel.send({ t: 'ping', n: 0 }); await pause(100); }

  while (p.runner.ticks < ticks && p.lockstep.state !== 'desync') {
    p.runner.tick();
    if (p.runner.ticks % 30 === 0) show(`tick ${p.runner.ticks}/${ticks}, ${p.lockstep.state}`);
    await pause(TICK_MS);
  }
  await pause(500);   // the last checksums are still on their way
  const replay = checksumMatch(replayMatch(delayedLog(LOG, delay, ticks)));
  show(p.lockstep.state === 'desync'
    ? `desync at tick ${p.lockstep.desyncAt}`
    : `tick ${p.runner.ticks}/${ticks}, ${p.lockstep.state}, checksum ${hex(checksumMatch(p.match))}, replay ${hex(replay)}`);
}

const query = new URLSearchParams(location.search);
const side = query.get('side');
if (side === '0' || side === '1') {
  addEventListener('DOMContentLoaded', () => void playInThisTab(Number(side) as Side, Number(query.get('delay') ?? 3), Number(query.get('ticks') ?? 1000)));
}
window.__wbWatch = { cost: watchCost, catchUp: watchCatchUp };
