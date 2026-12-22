import { describe, expect, it } from 'vitest';
import type { Channel } from '../../../src/net/channel';
import { createLockstep, type Lockstep } from '../../../src/net/lockstep';
import type { NetMsg } from '../../../src/net/protocol';
import { createRunner, type Runner } from '../../../src/net/runner';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules, replayMatch, type InputLog } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import { restoreMatch, snapshotMatch } from '../../../src/sim/snapshot';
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
  const runner = createRunner({ maxPredictionTicks: 0, match, cfg, rng, lockstep, channel, sampleLocal, onDesync: t => desyncs.push(t) });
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
    const runner = createRunner({ maxPredictionTicks: 0, match, cfg, rng, lockstep: createLockstep({ side: 0, delay: 4, checksumEvery: 30 }), channel, sampleLocal: () => IDLE, onDesync: () => {} });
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
  const LEFT = { left: true }, RIGHT = { right: true }, JUMP = { jump: true, jumpPressed: true };

  /** Sets flags on the frame `from` sampled at `at`: the other side plays them, `from` does not. */
  function manipulated(at: number, flags: Partial<InputFrame> = LEFT, { log = LOG, from = 0 as Side } = {}): [Peer, Peer] {
    const link = fakeLink({
      seed: 5,
      tamper: (msg, sender) => (sender === from && msg.t === 'input' && msg.tick === at ? { ...msg, frame: { ...msg.frame, ...flags } } : msg),
    });
    const peers = pair(link, { delay: DELAY, log });
    play(link, peers);
    return peers;
  }

  /** The state checksums of the honest and the forged match, in Node, after `ticks` ticks. */
  function stateSums(log: InputLog, at: number, flags: Partial<InputFrame>, ticks: number): [number, number] {
    const clean = delayedLog(log, DELAY, ticks);
    const frames = [...clean.frames];
    const f = frames[at + DELAY]!;
    frames[at + DELAY] = [{ ...f[0], ...flags }, f[1]];
    return [checksumMatch(replayMatch(clean)), checksumMatch(replayMatch({ ...clean, frames }))];
  }

  const logOf = (side0: Partial<InputFrame>): InputLog => ({ ...LOG, frames: Array.from({ length: TICKS }, () => [{ ...IDLE, ...side0 }, IDLE] as const) });

  function expectFlaggedAt(peers: [Peer, Peer], tick: number): void {
    for (const p of peers) {
      expect(p.lockstep.state).toBe('desync');
      expect(p.lockstep.desyncAt).toBe(tick);
      expect(p.desyncs).toEqual([tick]);
    }
  }

  it('both sides end in desync, at the same tick, and stop within 60 ticks of the manipulation', () => {
    const at = 300;
    const peers = manipulated(at);
    for (const p of peers) expect(p.runner.ticks, 'stops within the window').toBeLessThanOrEqual(at + 60);
    expectFlaggedAt(peers, 329);
  });
  it('a stopped runner stays stopped', () => {
    const [p] = manipulated(300);
    const before = p.runner.ticks;
    expect(p.runner.tick()).toBe(false);
    expect(p.runner.ticks).toBe(before);
  });
  it('a forged frame that moves a blob and reconverges before the checkpoint is flagged at that checkpoint', () => {
    // Side 0 holds right into the net from the start. Forged left, sampled at 40, runs at 43; honest right brings it back.
    const log = logOf(RIGHT);
    const [honest44, forged44] = stateSums(log, 40, LEFT, 44);
    expect(forged44, 'the blob really moved').not.toBe(honest44);
    const [honest60, forged60] = stateSums(log, 40, LEFT, 60);
    expect(forged60, 'and the state sum no longer shows it').toBe(honest60);
    expectFlaggedAt(manipulated(40, LEFT, { log }), 59);
  });
  it('a forged frame without any effect on the match is flagged too', () => {
    // left beats right in controlFrom, so a forged right on a held left changes nothing at all.
    const log = logOf(LEFT);
    for (let ticks = 44; ticks <= 60; ticks++) {
      const [honest, forged] = stateSums(log, 40, RIGHT, ticks);
      expect(forged, `state at ${ticks}`).toBe(honest);
    }
    expectFlaggedAt(manipulated(40, RIGHT, { log }), 59);
  });
  it('a frame forged on side 1 is flagged the same', () => {
    expect(LOG.frames[300]![1].jump, 'side 1 does not send it').toBe(false);
    expectFlaggedAt(manipulated(300, JUMP, { from: 1 }), 329);
  });
  // 900 full manipulated matches per case: well over the 5 s default when parallel workers load the machine.
  const SWEEP_TIMEOUT_MS = 60_000;
  it.each([['left', LEFT], ['right', RIGHT], ['jump', JUMP]] as const)('%s, on every tick from 0 to 900 that does not already send it: flagged on both sides within 60 ticks', (_name, flags) => {
    let forged = 0;
    const wrong: string[] = [];
    for (let at = 0; at <= 900; at++) {
      const sent = LOG.frames[at]![0];
      if (Object.entries(flags).every(([k, v]) => sent[k as keyof InputFrame] === v)) continue;   // nothing to forge
      forged++;
      const peers = manipulated(at, flags);
      for (const [i, p] of peers.entries()) {
        const d = p.lockstep.desyncAt;
        if (d === null || d > at + 60) wrong.push(`tick ${at} side ${i}: desyncAt ${d}`);
      }
      if (peers[0].lockstep.desyncAt !== peers[1].lockstep.desyncAt) wrong.push(`tick ${at}: sides disagree`);
    }
    expect(wrong).toEqual([]);
    expect(forged, 'the sweep must not pass on nothing').toBeGreaterThan(200);
  }, SWEEP_TIMEOUT_MS);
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
    let echoed = 0;
    for (let t = 0; t < TICKS; t++) {
      channel.deliver({ t: 'input', tick: t, frame: LOG.frames[t]![1] });
      expect(p.runner.tick()).toBe(true);
      for (const m of channel.sent.slice(echoed)) if (m.t === 'checksum') channel.deliver(m);   // the peer agrees: no verification lag (#1862)
      echoed = channel.sent.length;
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

describe('stepped', () => {
  it('counts the ticks that ran stepMatch: frozen ticks count in `ticks` only', () => {
    const link = fakeLink({ seed: 1 });
    const cfg = configFromRules(LOG.rules);
    const peers = ([0, 1] as const).map(side => {
      const rng = seededRng(LOG.seed);
      const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
      restartMatch(match, cfg, rng);
      const runner = createRunner({ maxPredictionTicks: 0,
        match, cfg, rng, channel: link.ends[side], lockstep: createLockstep({ side, delay: 2, checksumEvery: 30 }),
        sampleLocal: () => IDLE, onDesync() {},
      });
      // A decided match freezes the runner: it keeps ticking but no longer steps the sim.
      return { runner, freeze: () => { match.phase = 'over'; } };
    });
    const run = (n: number) => { for (let i = 0; i < n * 4; i++) { link.advance(); for (const p of peers) p.runner.tick(); } };
    run(50);
    const [a] = peers;
    expect(a.runner.stepped).toBe(a.runner.ticks);
    const before = a.runner.stepped;
    for (const p of peers) p.freeze();
    run(20);
    expect(a.runner.ticks).toBeGreaterThan(before);
    expect(a.runner.stepped).toBe(before);
  });
});

describe('bounded preview tracer (#260)', () => {
  it('advances contact-free flight, then corrects the player without changing the ball path', () => {
    const channel = handChannel(), cfg = configFromRules(LOG.rules), rng = seededRng(42);
    const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['P1', 'P2']);
    restartMatch(match, cfg, rng);
    match.phase = 'play'; Object.assign(match.ball, { x: 400, y: 100, vx: 2, vy: -2 });
    const original = snapshotMatch(match), rngBefore = rng.state();
    const runner = createRunner({ match, cfg, rng, channel, lockstep: createLockstep({ side: 0, delay: 2, checksumEvery: 30 }), sampleLocal: () => IDLE, onDesync() {} });
    runner.tick(); runner.tick();
    const before = (runner.preview ?? match).ball.x;
    expect(runner.tick(), 'presented ball must advance while contact-free input is pending').toBe(true);
    expect((runner.preview ?? match).ball.x).toBeGreaterThan(before);
    expect(match.score).toEqual([0, 0]);
    for (let i = 0; i < 7; i++) runner.tick();
    expect(runner.ticks - runner.confirmedTicks).toBe(8);
    expect(runner.tick()).toBe(false);
    const previewBall = { ...runner.preview.ball };
    const ref = newMatchState([['orange', 'white'], ['blue', 'white']], ['P1', 'P2']);
    restoreMatch(ref, original); const refRng = seededRng(0); refRng.seek(rngBefore);
    for (let t = 0; t < 10; t++) {
      if (t < 8) channel.deliver({ t: 'input', tick: t, frame: { ...IDLE, left: true } });
      stepMatch(ref, cfg, [IDLE, t < 2 ? IDLE : { ...IDLE, left: true }], refRng);
    }
    // Confirmation occurs before admitting the next presentation tick.
    runner.tick();
    expect(runner.confirmedTicks).toBe(10);
    expect(snapshotMatch(match)).toEqual(snapshotMatch(ref));
    expect(rng.state()).toBe(refRng.state());
    expect(match.ball).toEqual(previewBall);
  });
});

describe('contact and phase correction (#260)', () => {
  it.each(['contact', 'rng-transition', 'wall', 'net'] as const)('%s restores canonical state and RNG from actual inputs only', kind => {
    const cfg = configFromRules(LOG.rules), channel = handChannel(), rng = seededRng(42);
    const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['P1', 'P2']); restartMatch(match, cfg, rng);
    match.phase = kind === 'rng-transition' ? 'point' : 'play'; match.timer = 1;
    Object.assign(match.ball, { x: 600, y: 430 - 23 - cfg.ballR - 5, vx: 0, vy: 0 });
    if (kind === 'wall') Object.assign(match.ball, { x: cfg.ballR + 1, y: 200, vx: -6, vy: 0 });
    if (kind === 'net') Object.assign(match.ball, { x: 400 - cfg.ballR - 10, y: 400, vx: 8, vy: 0 });
    const beforeRng = rng.state();
    const reference = structuredClone(match), refRng = seededRng(0); refRng.seek(beforeRng);
    const events: string[] = [], ticks: number[] = [];
    const runner = createRunner({ match, cfg, rng, channel, lockstep: createLockstep({ side: 0, delay: 0, checksumEvery: 1 }), sampleLocal: () => IDLE, onEvents: (es, t) => { events.push(...es.map(e => e.kind)); ticks.push(t); }, onDesync() {} });
    runner.tick();
    expect(match.frame).toBe(0); expect(events).toEqual([]);
    expect(channel.sent.filter(m => m.t === 'checksum')).toHaveLength(0);
    const predicted = snapshotMatch(runner.preview);
    const jump = { ...IDLE, jumpPressed: true };
    channel.deliver({ t: 'input', tick: 0, frame: jump });
    // Mutation after receipt must not change replay, even across the correction boundary.
    jump.jumpPressed = false;
    const expectedEvents = stepMatch(reference, cfg, [IDLE, { ...IDLE, jumpPressed: true }], refRng);
    runner.tick();
    if (kind === 'contact') {
      expect(expectedEvents.some(e => e.kind === 'hit')).toBe(true);
      expect(predicted.ball.lastHitBy).toBe(-1);
      expect(match.ball.lastHitBy).toBe(1);
    } else if (kind === 'rng-transition') expect(refRng.state()).not.toBe(beforeRng);
    else expect(expectedEvents.some(e => e.kind === kind)).toBe(true);
    expect(snapshotMatch(match), 'confirmed state and RNG must equal actual-input replay after contact correction').toEqual(snapshotMatch(reference));
    expect(rng.state()).toBe(refRng.state());
    expect(events).toEqual(expectedEvents.map(e => e.kind)); expect(ticks).toEqual([0]);
    runner.tick(); expect(ticks).toEqual([0]);
  });
});

it('corrects newly arrived future actual inputs even while the presentation limit waits (#260)', () => {
  const cfg = configFromRules(LOG.rules), rng = seededRng(42), channel = handChannel();
  const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['P1', 'P2']); restartMatch(match, cfg, rng);
  match.phase = 'play'; Object.assign(match.ball, { x: 400, y: 100, vx: 1, vy: -2 });
  const runner = createRunner({ match, cfg, rng, channel, lockstep: createLockstep({ side: 0, delay: 0, checksumEvery: 30 }), sampleLocal: () => IDLE, onDesync() {} });
  for (let n = 0; n < 8; n++) runner.tick();
  const before = runner.preview.blobs[1].x;
  channel.deliver({ t: 'input', tick: 3, frame: { ...IDLE, left: true } });
  expect(runner.tick()).toBe(false);
  expect(runner.preview.blobs[1].x, 'stored actual inputs must correct the preview without consuming a ninth sample').toBeLessThan(before);
  expect(runner.confirmedTicks).toBe(0);
  expect(channel.sent.filter(m => m.t === 'input')).toHaveLength(8);
});

it('260 diagnoses RTT, bounded work and waiting without mistaking runner calls for browser frames', () => {
  const cfg = configFromRules(LOG.rules), rng = seededRng(42), match = newMatchState([['orange', 'white'], ['blue', 'white']], ['P1', 'P2']);
  restartMatch(match, cfg, rng); const ch = handChannel(); let now = 0;
  const r = createRunner({ match, cfg, rng, channel: ch, lockstep: createLockstep({ side: 0, delay: 2, checksumEvery: 30 }), sampleLocal: () => IDLE, onDesync() {}, now: () => now });
  for (let n = 0; n < 100; n++) { now += 10; r.tick(); }
  const pings = ch.sent.filter(m => m.t === 'netPing');
  expect(pings.length, 'runtime RTT sampling must send a bounded diagnostic ping').toBe(1);
  const ping = pings[0]!;
  now += 100; ch.deliver({ t: 'netPong', n: ping.n });
  const stats = r.netStats();
  expect(stats.rttMs).toBe(1090);
  expect(stats.waitPhases).toBe(1); expect(stats.predictedTicks).toBe(8);
  expect(stats.maxConfirmedSteps).toBeLessThanOrEqual(9); expect(stats.maxPreviewSteps).toBeLessThanOrEqual(8);
  expect(stats.frameGapMs).toBeNull();
  r.recordFrame(100); r.recordFrame(350);
  expect(r.netStats().frameGapMs).toBe(250);
  r.dispose(); now += 5000; r.tick();
  expect(ch.sent.filter(m => m.t === 'netPing')).toHaveLength(1);
});

describe('observing the actual input for the AFK clock (#282)', () => {
  it('reports each confirmed tick once, in order, with both sides\' real frames, and samples once per tick', () => {
    const link = fakeLink({ seed: 11, minLatency: 1, maxLatency: 3, duplicate: 0.3 });
    const seen: { tick: number; frames: readonly [InputFrame, InputFrame] }[] = [];
    const sampled: number[] = [];
    const cfg = configFromRules(LOG.rules);
    const peers = ([0, 1] as const).map(side => {
      const rng = seededRng(LOG.seed);
      const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
      restartMatch(match, cfg, rng);
      const lockstep = createLockstep({ side, delay: 3, checksumEvery: 30 });
      const runner = createRunner({
        maxPredictionTicks: 8, match, cfg, rng, lockstep, channel: link.ends[side],
        sampleLocal: t => { if (side === 0) sampled.push(t); return LOG.frames[t]?.[side] ?? IDLE; },
        onDesync: () => {},
        onInputs: side === 0 ? (tick, frames) => { seen.push({ tick, frames }); } : undefined,
      });
      return { runner, lockstep, match, desyncs: [], samples: [] } as Peer;
    }) as [Peer, Peer];
    play(link, peers, 200);
    const ran = peers[0].runner.confirmedTicks;
    expect(seen.map(s => s.tick)).toEqual(Array.from({ length: ran }, (_, i) => i));
    expect(new Set(sampled).size).toBe(sampled.length);
    expect(sampled.length - peers[0].runner.ticks).toBeLessThanOrEqual(0);
    const delayed = delayedLog(LOG, 3, 200);
    for (const s of seen.slice(0, 100)) expect(s.frames).toEqual(delayed.frames[s.tick]);
  });
});

// Positions must come from the final executed step, including catch-up and rebuilds.
describe('exact previous positions for correction drawing (#1893)', () => {
  const positions = (m: MatchState) => ({ frame: m.frame, ball: { x: m.ball.x, y: m.ball.y },
    blobs: m.blobs.map(b => ({ x: b.x, y: b.y })) });
  it.each(['confirmed', 'preview'] as const)('%s supplies the corrected previous tick, without aliasing the sim', path => {
    const cfg = configFromRules(LOG.rules), rng = seededRng(42), channel = handChannel();
    const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['P1', 'P2']);
    restartMatch(match, cfg, rng); match.phase = 'play';
    Object.assign(match.ball, { x: cfg.ballR + 1, y: 100, vx: -6 });
    const reference = structuredClone(match), refRng = seededRng(0); refRng.seek(rng.state());
    const runner = createRunner({ match, cfg, rng, channel, lockstep: createLockstep({ side: 0, delay: 0, checksumEvery: 30 }), sampleLocal: () => IDLE, onDesync() {} });
    expect(runner.previousPositions).toBeNull();
    runner.tick(); runner.tick();
    const actual = { ...IDLE, left: true };
    channel.deliver({ t: 'input', tick: 0, frame: actual });
    if (path === 'confirmed') for (const tick of [1, 2]) channel.deliver({ t: 'input', tick, frame: actual });
    stepMatch(reference, cfg, [IDLE, actual], refRng);
    stepMatch(reference, cfg, [IDLE, actual], refRng);
    const expected = positions(reference);
    runner.tick();
    expect(runner.netStats().corrections).toBeGreaterThan(0);
    expect(runner.preview === match).toBe(path === 'confirmed');
    expect(runner.previousPositions).toEqual(expected);
    stepMatch(reference, cfg, [IDLE, actual], refRng);
    expect(snapshotMatch(runner.preview)).toEqual(snapshotMatch(reference));
    const retained = structuredClone(runner.previousPositions);
    runner.preview.ball.x += 1; runner.preview.blobs[0].y += 1;
    expect(runner.previousPositions).toEqual(retained);
  });
});

describe('confirmBuffered: the ticks both sides can have run (#2775)', () => {
  /** Three free ticks (delay 3), then the runner waits with its own frames 0–3 sent; the other side's 0–20 arrive in one burst. */
  const burst = () => {
    const channel = handChannel(), p = peer(0, channel);
    for (let i = 0; i < 6; i++) p.runner.tick();
    expect(p.runner.ticks).toBe(3);
    for (let tick = 0; tick <= 20; tick++) channel.deliver({ t: 'input', tick, frame: LOG.frames[tick]![1] });
    return p;
  };
  it('runs every complete pair past the presented tick, and only those', () => {
    const p = burst();
    p.runner.confirmBuffered();
    expect([p.runner.ticks, p.runner.confirmedTicks, p.runner.stepped]).toEqual([7, 7, 7]);
    expect(p.samples).toEqual([0, 1, 2, 3]);
    expect(checksumMatch(p.match)).toBe(nodeSum(3, 7));
  });
  it('stops where the caller says, the agreed AFK cutoff', () => {
    const p = burst();
    p.runner.confirmBuffered(() => p.runner.confirmedTicks >= 5);
    expect(p.runner.confirmedTicks).toBe(5);
    expect(checksumMatch(p.match)).toBe(nodeSum(3, 5));
  });
});
