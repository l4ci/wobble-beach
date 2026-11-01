import { describe, expect, it } from 'vitest';
import type { Channel } from '../../../src/net/channel';
import { createLockstep, type Lockstep } from '../../../src/net/lockstep';
import type { NetMsg } from '../../../src/net/protocol';
import { createRunner, type Runner } from '../../../src/net/runner';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState, restartMatch } from '../../../src/sim/match';
import { configFromRules, replayMatch, type InputLog } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import { snapshotMatch } from '../../../src/sim/snapshot';
import type { InputFrame, MatchState, Side } from '../../../src/sim/types';
import { rallyLog } from '../../engines/golden-logs';
import { delayedLog, IDLE } from '../../engines/rally';
import { fakeLink, handChannel, type FakeLink } from './fake-channel';

const LOG = rallyLog();
const TICKS = 1000;

interface Peer { match: MatchState; lockstep: Lockstep; runner: Runner; desyncs: number[]; samples: number[] }

function peer(side: Side, channel: Channel, { log = LOG, seed = log.seed, delay = 3, checksumEvery = 30 }: { log?: InputLog; seed?: number; delay?: number; checksumEvery?: number } = {}): Peer {
  const cfg = configFromRules(log.rules);
  const rng = seededRng(seed);
  const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  restartMatch(match, cfg, rng);
  const lockstep = createLockstep({ side, delay, checksumEvery });
  const desyncs: number[] = [];
  const samples: number[] = [];
  const sampleLocal = (t: number) => { samples.push(t); return log.frames[t]?.[side] ?? IDLE; };
  const runner = createRunner({ match, cfg, rng, lockstep, channel, sampleLocal, onDesync: t => desyncs.push(t) });
  return { match, lockstep, runner, desyncs, samples };
}

const pair = (link: FakeLink, o: Parameters<typeof peer>[2] = {}, o1: Parameters<typeof peer>[2] = o): [Peer, Peer] =>
  [peer(0, link.ends[0], o), peer(1, link.ends[1], o1)];

/** Runs both peers to `ticks` executed ticks; `paced` decides who gets a turn in a round. Then lets the wire run empty. */
function play(link: FakeLink, peers: [Peer, Peer], ticks = TICKS, paced: (side: number, round: number) => boolean = () => true): void {
  for (let round = 0; peers.some(p => p.runner.ticks < ticks && p.lockstep.state !== 'desync'); round++) {
    if (round > ticks * 20) throw new Error(`stuck at ${peers.map(p => p.runner.ticks).join('/')}`);
    link.advance();
    peers.forEach((p, i) => { if (p.runner.ticks < ticks && paced(i, round)) p.runner.tick(); });
  }
  for (let i = 0; i < 10; i++) link.advance();
}

const nodeSum = (delay: number, ticks = TICKS, log = LOG) => checksumMatch(replayMatch(delayedLog(log, delay, ticks)));

describe('two runners over a simulated channel (AC-1)', () => {
  it.each([1, 2, 3, 4, 5])('latency 1–3, 10 %% jitter, seed %i: both checksums equal the Node replay', seed => {
    const link = fakeLink({ seed, minLatency: 1, maxLatency: 3, jitter: 0.1 });
    const peers = pair(link);
    play(link, peers);
    expect(peers.map(p => p.runner.ticks)).toEqual([TICKS, TICKS]);
    expect(peers.map(p => checksumMatch(p.match))).toEqual([nodeSum(3), nodeSum(3)]);
    expect(peers.map(p => p.lockstep.state)).not.toContain('desync');
  });
  it.each([0, 1, 2, 4, 8])('delay %i executes the log shifted by exactly that many ticks', delay => {
    const link = fakeLink({ seed: 7 });
    const peers = pair(link, { delay });
    play(link, peers);
    expect(peers.map(p => checksumMatch(p.match))).toEqual([nodeSum(delay), nodeSum(delay)]);
  });
  it('delay 0 is the plain golden log', () => {
    const link = fakeLink({ seed: 7 });
    const peers = pair(link, { delay: 0 });
    play(link, peers);
    expect(checksumMatch(peers[0].match)).toBe(checksumMatch(replayMatch(LOG, TICKS)));
  });
  it('holds when one side runs at a third of the speed of the other', () => {
    const link = fakeLink({ seed: 11 });
    const peers = pair(link);
    play(link, peers, TICKS, (side, round) => side === 0 || round % 3 === 0);
    expect(peers.map(p => checksumMatch(p.match))).toEqual([nodeSum(3), nodeSum(3)]);
  });
  it('the input really steers the match: another delay ends elsewhere', () => {
    expect(nodeSum(3)).not.toBe(nodeSum(4));
  });
});

describe('waiting (AC-2)', () => {
  const remote = (tick: number): NetMsg => ({ t: 'input', tick, frame: LOG.frames[tick]![1] });

  it('delay 4: ticks 0–3 need nothing, tick 4 needs the remote frame of tick 0', () => {
    const channel = handChannel();
    const p = peer(0, channel, { delay: 4 });
    for (let t = 0; t < 4; t++) expect(p.runner.tick(), `tick ${t}`).toBe(true);
    expect(p.runner.tick()).toBe(false);
    expect(p.lockstep.state).toBe('waiting');
    channel.deliver(remote(0));
    expect(p.runner.tick()).toBe(true);
    expect(p.lockstep.state).toBe('running');
  });
  it('a later remote frame does not open the gap', () => {
    const channel = handChannel();
    const p = peer(0, channel, { delay: 4 });
    for (let t = 0; t < 4; t++) p.runner.tick();
    channel.deliver(remote(1));
    expect(p.runner.tick()).toBe(false);
  });
  it('a waiting tick leaves match and rng untouched', () => {
    const channel = handChannel();
    const cfg = configFromRules(LOG.rules);
    const rng = seededRng(LOG.seed);
    const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
    restartMatch(match, cfg, rng);
    const runner = createRunner({ match, cfg, rng, lockstep: createLockstep({ side: 0, delay: 4, checksumEvery: 30 }), channel, sampleLocal: () => IDLE, onDesync: () => {} });
    for (let t = 0; t < 4; t++) runner.tick();
    const before = JSON.stringify(snapshotMatch(match));
    const rngBefore = rng.state();
    for (let i = 0; i < 10; i++) expect(runner.tick()).toBe(false);
    expect(JSON.stringify(snapshotMatch(match))).toBe(before);
    expect(rng.state()).toBe(rngBefore);
    expect(runner.ticks).toBe(4);
  });
  it('samples once per tick and not while waiting, so a jump edge stays with the sampler', () => {
    const channel = handChannel();
    const p = peer(0, channel, { delay: 1 });
    p.runner.tick();
    for (let i = 0; i < 5; i++) expect(p.runner.tick()).toBe(false);
    expect(p.samples).toEqual([0, 1]);
    expect(channel.sent.filter(m => m.t === 'input').map(m => (m as { tick: number }).tick)).toEqual([0, 1]);
  });
});

describe('a messy channel changes nothing (AC-3)', () => {
  it.each([1, 2, 3])('duplicates and heavy reordering, seed %i', seed => {
    const link = fakeLink({ seed, minLatency: 1, maxLatency: 9, jitter: 0.5, duplicate: 0.3 });
    const peers = pair(link);
    play(link, peers);
    expect(peers.map(p => checksumMatch(p.match))).toEqual([nodeSum(3), nodeSum(3)]);
    expect(peers.map(p => p.lockstep.state)).not.toContain('desync');
  });
});

describe('desync (AC-4)', () => {
  const DELAY = 3;
  const LEFT = { left: true }, JUMP = { jump: true, jumpPressed: true };

  /** Sets flags on the frame side 0 sampled at `at`: side 1 plays them, side 0 does not. */
  function manipulated(at: number, flags: Partial<InputFrame> = LEFT): [Peer, Peer] {
    const link = fakeLink({
      seed: 5,
      tamper: (msg, from) => (from === 0 && msg.t === 'input' && msg.tick === at ? { ...msg, frame: { ...msg.frame, ...flags } } : msg),
    });
    const peers = pair(link, { delay: DELAY });
    play(link, peers);
    return peers;
  }

  /** Does side 1's match, replayed in Node, differ from side 0's at the first comparison after the manipulated frame ran? */
  function changesTheMatch(at: number, flags: Partial<InputFrame>): boolean {
    const clean = delayedLog(LOG, DELAY, TICKS);
    const frames = [...clean.frames];
    const f = frames[at + DELAY]!;
    frames[at + DELAY] = [{ ...f[0], ...flags }, f[1]];
    const ticksToCompare = (Math.floor((at + DELAY) / 30) + 1) * 30;
    return checksumMatch(replayMatch(clean, ticksToCompare)) !== checksumMatch(replayMatch({ ...clean, frames }, ticksToCompare));
  }

  it('both sides end in desync, at the same tick, within 60 ticks of the manipulation', () => {
    const at = 300;
    const peers = manipulated(at);
    for (const p of peers) {
      expect(p.lockstep.state).toBe('desync');
      expect(p.lockstep.desyncAt).toBeGreaterThan(at);
      expect(p.lockstep.desyncAt).toBeLessThanOrEqual(at + 60);
      expect(p.runner.ticks, 'stops within the window').toBeLessThanOrEqual(at + 60);
      expect(p.desyncs).toEqual([p.lockstep.desyncAt]);
    }
    expect(peers[0].lockstep.desyncAt).toBe(peers[1].lockstep.desyncAt);
  });
  it('a stopped runner stays stopped', () => {
    const [p] = manipulated(300);
    const before = p.runner.ticks;
    expect(p.runner.tick()).toBe(false);
    expect(p.runner.ticks).toBe(before);
  });
  it.each([['left', LEFT], ['jump', JUMP]] as const)('%s across the rally, every tenth tick: flagged within 60 ticks exactly when the match changed', (_, flags) => {
    let changing = 0;
    const wrong: string[] = [];
    for (let at = 0; at <= 900; at += 10) {
      const changes = changesTheMatch(at, flags);
      if (changes) changing++;
      for (const [i, p] of manipulated(at, flags).entries()) {
        const d = p.lockstep.desyncAt;
        const ok = changes ? d !== null && d <= at + 60 : d === null;
        if (!ok) wrong.push(`tick ${at} side ${i}: changes=${changes} desyncAt=${d}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(changing, 'the sweep must not pass on harmless frames alone').toBeGreaterThan(20);
  });
  it('catches two peers on different seeds, which is why a handshake must share the seed', () => {
    const link = fakeLink({ seed: 5 });
    const peers = pair(link, { seed: 1 }, { seed: 2 });
    play(link, peers);
    for (const p of peers) expect(p.lockstep.desyncAt).toBe(29);
  });
});

describe('checksum messages (AC-5)', () => {
  it('checksumEvery 30: one per 30 ticks, each equal to the Node replay of that tick', () => {
    const channel = handChannel();
    const p = peer(0, channel, { delay: 0 });
    for (let t = 0; t < TICKS; t++) {
      channel.deliver({ t: 'input', tick: t, frame: LOG.frames[t]![1] });
      expect(p.runner.tick()).toBe(true);
    }
    const sums = channel.sent.filter(m => m.t === 'checksum');
    expect(sums.map(m => m.tick)).toEqual(Array.from({ length: 33 }, (_, i) => 29 + i * 30));
    for (const m of sums) expect(m.sum, `tick ${m.tick}`).toBe(checksumMatch(replayMatch(LOG, m.tick + 1)));
  });
});

describe('dispose', () => {
  it('stops listening to the channel', () => {
    const channel = handChannel();
    const p = peer(0, channel, { delay: 0 });
    p.runner.dispose();
    channel.deliver({ t: 'input', tick: 0, frame: IDLE as InputFrame });
    expect(p.runner.tick()).toBe(false);
  });
});
