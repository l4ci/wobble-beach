import { advanceClock } from '../../../src/game/loop';
import type { Channel } from '../../../src/net/channel';
import type { NetMsg } from '../../../src/net/protocol';
import { IDLE } from '../../../src/sim/input-frame';
import { rallyLog } from '../../engines/golden-logs';
import { BURST_MS, commonCheckpoint, createExperiencePeer, delayOf, HITCH_MS, scripted, SECONDS, speedOf, type ExperienceScenario } from '../../engines/online-experience';
import { lossyLink } from './lossy-link';

const FRAME_MS = 1000 / 60;

/**
 * #2653: both peers in one process on a 1 ms clock, no socket and no browser. Each peer draws at 60 Hz and runs the ticks the
 * game's own accumulator gives it. A hitch takes a peer's frames and message handlers away together, like a blocked main thread.
 */
export function modelExperience(scenario: ExperienceScenario, turbo: boolean, { seconds = SECONDS, phase = 0, idle = false, delay = delayOf(scenario, turbo) } = {}) {
  const log = rallyLog(), dt = 1000 / 60 / speedOf(turbo);
  const within = (starts: readonly number[], length: number, at: number) => starts.some(s => at >= s && at < s + length);
  const link = lossyLink({ seed: 1, loss: at => (within(scenario.burstsMs, BURST_MS, at) ? 1 : 0), latency: (_at, from) => scenario.oneWayMs[from], rto: 250 });
  let now = 0;

  const peers = ([0, 1] as const).map(side => {
    let blocked = false, held: NetMsg[] = [], receive: (m: NetMsg) => void = () => {};
    link.ends[side].onMessage(m => { if (blocked) held.push(m); else receive(m); });
    const channel: Channel = { send: m => link.ends[side].send(m), onMessage: cb => { receive = cb; return () => { receive = () => {}; }; } };
    const peer = createExperiencePeer({ side, delay, turbo, rules: log.rules, seed: log.seed, channel, now: () => now, input: idle ? () => IDLE : scripted(side, phase) });
    // Half a tick of phase keeps rounding from turning one tick per frame into none and two.
    let frame = 0, acc = dt / 2;
    return { peer, step() {
      blocked = side === 0 && within(scenario.hitchesMs, HITCH_MS, now);
      if (blocked) return;
      for (const m of held.splice(0)) receive(m);
      const due = Math.floor(now / FRAME_MS);
      if (due === frame) return;
      const clock = advanceClock(acc, (due - frame) * FRAME_MS, dt);
      acc = clock.acc; frame = due;
      for (let i = 0; i < clock.ticks; i++) peer.tick();
      peer.draw(due * FRAME_MS);
    } };
  });
  const run = (ms: number) => { for (const end = now + ms; now < end;) { now++; link.advance(); for (const p of peers) p.step(); } };

  run(seconds * 1000);
  const results = peers.map(p => p.peer.result()), through = peers.map(p => p.peer.runner.ticks);
  run(3000);   // unmeasured: every drawn tick gets its real inputs
  const drained = peers.every((p, i) => p.peer.runner.confirmedTicks >= through[i]!);
  const checkpoint = commonCheckpoint(peers.map(p => p.peer.sums));
  const states = peers.map(p => p.peer.lockstep.state);
  for (const p of peers) p.peer.runner.dispose();
  return { results, states, through, drained, checkpoint, lost: link.stats.lost };
}
