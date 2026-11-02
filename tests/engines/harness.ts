import rally from '../fixtures/golden/rally-2p.json';
import { broadcastChannel } from '../../src/net/channel-broadcast';
import type { Channel } from '../../src/net/channel';
import { createLockstep, type Lockstep } from '../../src/net/lockstep';
import { createRunner, type Runner } from '../../src/net/runner';
import { checksumMatch } from '../../src/sim/checksum';
import { newMatchState, restartMatch } from '../../src/sim/match';
import { configFromRules, replayMatch, type InputLog } from '../../src/sim/replay';
import { seededRng } from '../../src/sim/rng';
import type { MatchState, Side } from '../../src/sim/types';
import { delayedLog, IDLE, rallyFrom } from './rally';

interface PairResult { sums: number[]; states: string[]; ticks: number[]; maxWait: number }

declare global {
  interface Window { __wbChecksum: (log: InputLog) => number; __wbLockstepPair: (delay: number, ticks: number) => Promise<PairResult> }
}

const TICK_MS = 1000 / 60;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;

window.__wbChecksum = log => checksumMatch(replayMatch(log));

const LOG = rallyFrom(rally as unknown as Parameters<typeof rallyFrom>[0]);

interface Peer { match: MatchState; lockstep: Lockstep; runner: Runner }

function peer(side: Side, channel: Channel, delay: number): Peer {
  const cfg = configFromRules(LOG.rules);
  const rng = seededRng(LOG.seed);
  const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  restartMatch(match, cfg, rng);
  const lockstep = createLockstep({ side, delay, checksumEvery: 30 });
  const sampleLocal = (t: number) => LOG.frames[t]?.[side] ?? IDLE;
  return { match, lockstep, runner: createRunner({ match, cfg, rng, lockstep, channel, sampleLocal, onDesync: () => {} }) };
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
