import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { delayFor } from '../../src/net/handshake';
import type { Channel } from '../../src/net/channel';
import { createLockstep } from '../../src/net/lockstep';
import { IDLE } from '../../src/sim/input-frame';
import type { NetMsg } from '../../src/net/protocol';
import { createRunner } from '../../src/net/runner';
import { checksumMatch } from '../../src/sim/checksum';
import { newMatchState, restartMatch, stepMatch } from '../../src/sim/match';
import { configFromRules, replayMatch } from '../../src/sim/replay';
import { seededRng } from '../../src/sim/rng';
import type { InputFrame, Side } from '../../src/sim/types';

export type Profile = 'P0' | 'P1' | 'P2' | 'P3' | 'P4';
/** Network clock is independent of client turns. Ordered stalls hold ALL later packets. */
export function runProfile(profile: Profile, speed = 1, prediction = 8, measure: () => number = () => 0) {
  const tickMs = 1000 / (60 * speed), delay = delayFor(100, tickMs);
  const rules = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT, on: true, speed } };
  const cfg = configFromRules(rules), seed = 260;
  let now = 0, serial = 0;
  const listeners = [new Set<(msg: NetMsg) => void>(), new Set<(msg: NetMsg) => void>()];
  const due: { at: number; seq: number; to: number; msg: NetMsg }[] = [];
  const lastDue = [0, 0], sentBurst = [false, false];
  const channels = ([0, 1] as const).map(side => ({
    send(msg: NetMsg) {
      let at = now + (profile === 'P3' ? (side === 0 ? 20 : 80) : 50);
      if (msg.t === 'input' && msg.tick > 0) {
        if (profile === 'P1' && msg.tick % 120 === 0) at += 4 * tickMs;
        if (profile === 'P2' && msg.tick === 240 && !sentBurst[side]) { at += 300; sentBurst[side] = true; }
      }
      if (profile !== 'P3') at = Math.max(at, lastDue[side]!);
      lastDue[side] = at;
      due.push({ at, seq: serial++, to: 1 - side, msg: structuredClone(msg) });
      if (profile === 'P3' && msg.t === 'input' && msg.tick % 17 === 0) due.push({ at: at + 100, seq: serial++, to: 1 - side, msg: structuredClone(msg) });
    },
    onMessage(cb: (msg: NetMsg) => void) { listeners[side]!.add(cb); return () => { listeners[side]!.delete(cb); }; },
  } satisfies Channel));
  const input = (t: number, side: Side): InputFrame => ({ ...IDLE, left: t % 180 >= 90, right: t % 180 < 90, jumpPressed: (t + side * 11) % 79 === 0 });
  const peers = ([0, 1] as const).map(side => {
    const rng = seededRng(seed), match = newMatchState([['orange', 'white'], ['blue', 'white']], ['A', 'B']); restartMatch(match, cfg, rng);
    const lockstep = createLockstep({ side, delay, checksumEvery: 30 });
    const runner = createRunner({ match, cfg, rng, lockstep, channel: channels[side]!, maxPredictionTicks: prediction, now: () => now, sampleLocal: t => input(t, side), onDesync() {} });
    return { runner, match, lockstep, firstMotionMs: null as number | null, stalls: 0, phases: 0, waiting: false, next: 0 };
  });
  const durations: number[] = [];
  let maxLead = 0;
  const deliver = () => {
    due.sort((a, b) => a.at - b.at || a.seq - b.seq);
    while (due[0] && due[0].at <= now) { const packet = due.shift()!; for (const cb of listeners[packet.to]!) cb(packet.msg); }
  };
  // >1000 ticks even after a 250-ms local interruption or one long ordered stall.
  for (now = 0; now <= 1300 * tickMs; now += 1) {
    deliver();
    for (const [side, p] of peers.entries()) {
      if (now + 1e-6 < p.next) continue;
      p.next += tickMs;
      if (profile === 'P4' && side === 0 && now >= 400 * tickMs && now < 400 * tickMs + 250) continue;
      p.runner.recordFrame?.(now);
      const before = measure(); const advanced = p.runner.tick(); durations.push(measure() - before);
      if (p.firstMotionMs === null && (p.runner.preview ?? p.match).blobs[side]!.x !== (side === 0 ? 200 : 600)) p.firstMotionMs = now;
      maxLead = Math.max(maxLead, p.runner.ticks - (p.runner.confirmedTicks ?? p.runner.ticks));
      if (!advanced && now > 10 * tickMs) { p.stalls++; if (!p.waiting) p.phases++; }
      p.waiting = !advanced;
    }
  }
  // Drain actual messages, then finish both at one common head using only the same scripted actual inputs.
  now += 1000; deliver();
  const target = Math.max(...peers.map(p => p.runner.ticks)) + 20;
  for (const [side, p] of peers.entries()) for (let t = 0; t < target; t++) p.lockstep.pushRemote({ t: 'input', tick: t, frame: input(t, (1 - side) as Side) });
  for (const p of peers) while (p.runner.ticks < target) p.runner.tick();
  const result = {
    profile, speed, delay, tickMs, maxLead, ticks: target,
    // The opening countdown deliberately ignores movement. Measure network reaction
    // from the first controllable tick, retaining the full match for convergence.
    reactionMs: peers.map(p => p.firstMotionMs === null ? null : p.firstMotionMs - 180 * tickMs),
    stalls: peers.map(p => p.stalls), waitPhases: peers.map(p => p.phases),
    sums: peers.map(p => checksumMatch(p.match)),
    replaySums: peers.map(p => checksumMatch(replayMatch({ seed, rules, frames: p.lockstep.framesThrough(p.runner.stepped) }))),
    states: peers.map(p => p.lockstep.state),
    stats: peers.map(p => p.runner.netStats?.()), durations,
  };
  peers.forEach(p => p.runner.dispose());
  return result;
}

/** Nontrivial correction fixtures shared by Node and both browser engines. */
export function correctionFixtures() {
  const rules = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } };
  const cfg = configFromRules(rules);
  return ['flight', 'contact', 'wall', 'net', 'rng-transition'].map(kind => {
    const rng = seededRng(260), refRng = seededRng(0);
    const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['A', 'B']); restartMatch(match, cfg, rng);
    match.phase = kind === 'rng-transition' ? 'point' : 'play'; match.timer = 1;
    Object.assign(match.ball, { x: 600, y: 430 - 23 - cfg.ballR - 5, vx: 0, vy: 0 });
    if (kind === 'flight') Object.assign(match.ball, { x: 350, y: 100, vx: 1, vy: -2 });
    if (kind === 'wall') Object.assign(match.ball, { x: cfg.ballR + 1, y: 200, vx: -6 });
    if (kind === 'net') Object.assign(match.ball, { x: 400 - cfg.ballR - 10, y: 400, vx: 8 });
    const reference = structuredClone(match); refRng.seek(rng.state()); const initialRng = rng.state();
    let receive: (msg: NetMsg) => void = () => {};
    const runner = createRunner({ match, cfg, rng, lockstep: createLockstep({ side: 0, delay: 0, checksumEvery: 30 }), channel: { send() {}, onMessage(cb) { receive = cb; return () => {}; } }, sampleLocal: () => IDLE, onDesync() {} });
    runner.tick(); const predictedHit = runner.preview.ball.lastHitBy;
    const remote = { ...IDLE, jumpPressed: true, left: kind === 'flight' };
    const events = stepMatch(reference, cfg, [IDLE, remote], refRng);
    receive({ t: 'input', tick: 0, frame: remote }); runner.tick();
    const result = { kind, sum: checksumMatch(match), replay: checksumMatch(reference), rng: rng.state(), refRng: refRng.state(), initialRng, predictedHit, events: events.map(e => e.kind) };
    runner.dispose(); return result;
  });
}
