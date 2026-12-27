import { advanceClock } from '../../../src/game/loop';
import type { Channel } from '../../../src/net/channel';
import type { NetMsg } from '../../../src/net/protocol';
import { startDelayMs } from '../../../src/net/clock-align';
import { IDLE } from '../../../src/sim/input-frame';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, Side } from '../../../src/sim/types';
import { rallyLog } from '../../engines/golden-logs';
import { BURST_MS, commonCheckpoint, createExperiencePeer, delayOf, HITCH_MS, scripted, SECONDS, speedOf, type ExperienceScenario } from '../../engines/online-experience';
import { lossyLink } from './lossy-link';

const FRAME_MS = 1000 / 60;

/** A finger that never rests: its place on the court changes on nearly every tick, so each wrong guess of the other side shows. */
export const movingFinger = (side: Side, phase: number) => (tick: number): InputFrame => {
  const t = tick + phase + side * 37;
  return { ...IDLE, dragX: Math.round((side === 0 ? 200 : 600) + Math.sin(t / 13) * 90 + Math.sin(t / 5) * 40), jump: t % 70 < 6, jumpPressed: t % 70 === 0 };
};

export interface ModelOptions {
  seconds?: number; phase?: number; idle?: boolean; delay?: number;
  /** Starts the sides as the game does (#2925): the guest begins when the host's start message arrives. Absent: both at once. */
  apart?: boolean;
  /** Runs the clock alignment of the game. */
  align?: boolean;
  /** The server switches the alignment off at this time. Default: never. */
  alignOffAtMs?: number;
  /** Every message takes 0 to this many ms longer. */
  jitterMs?: number;
  /** The guest's screen refreshes this many ms after the host's. */
  screenOffsetMs?: number;
  finger?: boolean;
  /** The guest's first tick comes this much later than the start message (a slow page). */
  guestLateMs?: number;
  loss?: number;
  /** One way in ms from each side at a time; replaces `oneWayMs` for the messages, not for the start. */
  wayAt?: (atMs: number, from: Side) => number;
  /** The guest's clock runs this part faster than the host's (0.005: half a percent). */
  guestFaster?: number;
  /** Both sides are paused from the first to the second of these times; the guest goes on one way later, when it hears of it. */
  pausedMs?: readonly [number, number];
  /** At this time both sides change over to a new link. */
  relinkAtMs?: number;
}

/**
 * #2653: both peers in one process on a 1 ms clock, no socket and no browser. Each peer draws at 60 Hz and runs the ticks the
 * game's own accumulator gives it. A hitch takes a peer's frames and message handlers away together, like a blocked main thread.
 */
export function modelExperience(scenario: ExperienceScenario, turbo: boolean, { seconds = SECONDS, phase = 0, idle = false, delay = delayOf(scenario, turbo), apart = false, align = false, alignOffAtMs = Infinity, jitterMs = 0, screenOffsetMs = 0, finger = false, guestLateMs = 0, loss = 0, wayAt, guestFaster = 0, pausedMs, relinkAtMs }: ModelOptions = {}) {
  const log = rallyLog(), dt = 1000 / 60 / speedOf(turbo);
  const within = (starts: readonly number[], length: number, at: number) => starts.some(s => at >= s && at < s + length);
  const noise = seededRng(phase + 1);
  const link = lossyLink({ seed: 1, loss: at => (within(scenario.burstsMs, BURST_MS, at) ? 1 : loss), latency: (at, from) => (wayAt?.(at, from) ?? scenario.oneWayMs[from]) + (jitterMs ? noise.next() * jitterMs : 0), rto: 250 });
  const beginsAt = [0, apart ? scenario.oneWayMs[0] + jitterMs / 2 + guestLateMs : 0] as const;
  let now = 0;

  const peers = ([0, 1] as const).map(side => {
    let blocked = false, held: NetMsg[] = [], receive: (m: NetMsg) => void = () => {};
    link.ends[side].onMessage(m => { if (blocked) held.push(m); else receive(m); });
    const channel: Channel = { send: m => link.ends[side].send(m), onMessage: cb => { receive = cb; return () => { receive = () => {}; }; } };
    const peer = createExperiencePeer({ side, delay, turbo, rules: log.rules, seed: log.seed, channel, now: () => now, held: () => pausedMs !== undefined && now >= pausedMs[0] && now < pausedMs[1] + (side === 1 ? wayAt?.(now, 0) ?? scenario.oneWayMs[0] : 0), input: idle ? () => IDLE : finger ? movingFinger(side, phase) : scripted(side, phase),
      ...(align ? { align: { startDelayMs: side === 0 ? startDelayMs(scenario.oneWayMs[0] + scenario.oneWayMs[1] + jitterMs, { delay, tickMs: dt }) : 0, on: () => now < alignOffAtMs } } : {}) });
    // Half a tick of phase keeps rounding from turning one tick per frame into none and two.
    const offset = side === 1 ? screenOffsetMs : 0;
    let frame = Math.floor((beginsAt[side] - offset) / FRAME_MS), acc = dt / 2;
    /** Gaps in frames between two ticks, and most ticks in one frame: a doubled or a dropped tick shows here. */
    const cadence = { mostPerFrame: 0, longestGapFrames: 0, slowest: 1, slowMs: 0 };
    let lastTickFrame: number | null = null;
    return { peer, cadence, step() {
      blocked = side === 0 && within(scenario.hitchesMs, HITCH_MS, now);
      if (blocked) return;
      for (const m of held.splice(0)) receive(m);
      const due = Math.floor((now - offset) / FRAME_MS);
      if (due <= frame) return;
      const pace = peer.runner.pace();
      cadence.slowest = Math.min(cadence.slowest, pace);
      if (pace < 1) cadence.slowMs += (due - frame) * FRAME_MS;
      const clock = advanceClock(acc, (due - frame) * FRAME_MS * (side === 1 ? 1 + guestFaster : 1), dt / pace);
      acc = clock.acc; frame = due;
      for (let i = 0; i < clock.ticks; i++) peer.tick();
      cadence.mostPerFrame = Math.max(cadence.mostPerFrame, clock.ticks);
      if (clock.ticks) { if (lastTickFrame !== null) cadence.longestGapFrames = Math.max(cadence.longestGapFrames, due - lastTickFrame); lastTickFrame = due; }
      peer.draw(due * FRAME_MS + offset);
    } };
  });
  const run = (ms: number) => { for (const end = now + ms; now < end;) { now++; if (now === relinkAtMs) for (const p of peers) p.peer.runner.relinked(); link.advance(); for (const p of peers) p.step(); } };

  run(seconds * 1000);
  const results = peers.map(p => p.peer.result()), through = peers.map(p => p.peer.runner.ticks);
  run(3000);   // unmeasured: every drawn tick gets its real inputs
  const drained = peers.every((p, i) => p.peer.runner.confirmedTicks >= through[i]!);
  const checkpoint = commonCheckpoint(peers.map(p => p.peer.sums));
  const states = peers.map(p => p.peer.lockstep.state);
  for (const p of peers) p.peer.runner.dispose();
  return { results, states, cadence: peers.map(p => p.cadence), ticksApart: through[0]! - through[1]!, through, drained, checkpoint, lost: link.stats.lost };
}
