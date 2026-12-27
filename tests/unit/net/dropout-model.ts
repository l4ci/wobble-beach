import { CUSTOM_DEFAULT, speedFactor, type RuleInputs } from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import { advanceClock } from '../../../src/game/loop';
import { onlineMatch } from '../../../src/game/online-match';
import type { TickDeps } from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { startDelayMs } from '../../../src/net/clock-align';
import { delayFor } from '../../../src/net/handshake';
import type { Cosmetics } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import { movingFinger } from './experience-model';
import { resendingLink } from './resending-link';

const FRAME_MS = 1000 / 60;
const cos = (name: string): Cosmetics => ({ name, color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });

export interface Dropout {
  /** How long the path is bad, from `DROP_AT_MS` on. */
  gapMs: number;
  /** Share of packets lost meanwhile: 1 is "nothing at all". */
  loss: number;
  /** Whose packets are lost: `host` and `guest` name the sender. */
  who: 'host' | 'guest' | 'both';
  align: boolean;
  /** The host pauses in the middle of the gap, and goes on this long after the path is back. */
  pauseUntilAfterMs?: number;
  rttMs?: number;
  jitterMs?: number;
  seed?: number;
  /** The browser gives the link up this long after the gap began, and no new one is found. */
  linkLostAfterMs?: number;
  /** The packets of the guest are lost as well, but only from this long after the gap began. */
  guestLaterMs?: number;
  /** The link counts as lost after 4 s and the match goes on over a new one, this long after the gap began. */
  relinkAfterMs?: number;
  turbo?: boolean;
  /** Share of single packets lost all the time, as on any mobile connection. */
  strayLoss?: number;
  /** A Custom match to this many points, so that it is over soon. */
  points?: 5;
}
export const DROP_AT_MS = 6000, WATCH_MS = 12_000;

/**
 * Two real online matches (#2968) on a 1 ms clock, each with its own 60 Hz screen, over `resendingLink`. A frame that owes a tick
 * and runs none is a stall: the picture stands. Nothing knows of the dropout but the link.
 */
export function dropoutMatch({ gapMs, loss, who, align, pauseUntilAfterMs, rttMs = 60, jitterMs = 5, seed = 1, relinkAfterMs, linkLostAfterMs = relinkAfterMs === undefined ? undefined : 4000, guestLaterMs = Infinity, turbo = false, strayLoss = 0, points }: Dropout) {
  let now = 0;
  const rules: RuleInputs = { mode: 'online', turbo, setsMode: 1, custom: { ...CUSTOM_DEFAULT, ...(points ? { on: true, points } : {}) } };
  const tickMs = FRAME_MS / speedFactor(rules), delay = delayFor(rttMs, tickMs), back = DROP_AT_MS + gapMs, noise = seededRng(seed + 100);
  const wayMs = () => rttMs / 2 + noise.next() * jitterMs, fresh = resendingLink({ seed: seed + 1, loss: () => 0, wayMs });
  const link = resendingLink({ seed, wayMs,
    loss: (at, from) => (at >= DROP_AT_MS && at < back && (who === 'both' || who === (from === 0 ? 'host' : 'guest') || (from === 1 && at >= DROP_AT_MS + guestLaterMs)) ? loss : strayLoss) });
  const peers = ([0, 1] as const).map(side => {
    const app = createAppState({ createFxState, rng: seededRng(side + 1) }), m = onlineMatch(app), o = app.session.online, finger = movingFinger(side, seed * 63);
    const sinks = new Proxy({ hud: app.session.hud, faces: app.session.faces, mode: () => 'online', rand: () => 0.5, blobColor: () => '#fff', nameOf: () => 'x' }, { get: (own, k) => Reflect.get(own, k) ?? (() => {}) });
    const deps = { rng: seededRng(99), controls: () => [finger(o.runner!.ticks), finger(0)], updateDecor() {}, sinks } as unknown as TickDeps;
    const start = () => m.start({ side, channel: link.ends[side], build: 'b', now: () => now, aligned: () => align,
      ...(side === 0 && align ? { startDelayMs: startDelayMs(rttMs + jitterMs, { delay, tickMs }) } : {}),
      result: { rules, seed: 4242 + seed, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay, cosmetics: [cos('Hanna'), cos('Gus')] } });
    const beginsAt = side === 0 ? 0 : Math.round(rttMs / 2), offset = side === 0 ? 0 : 7;
    let frame = Math.floor((beginsAt - offset) / FRAME_MS), acc = tickMs / 2;
    const slowMs = new Map<number, number>(), stalls: number[] = [], phases: { at: number; phase: string }[] = [], ends: string[] = [];
    return { m, o, app, slowMs, stalls, phases, ends, step() {
      if (now < beginsAt) return;
      if (now === Math.max(1, beginsAt)) start();
      const due = Math.floor((now - offset) / FRAME_MS);
      if (due <= frame) return;
      const pace = m.pace();
      if (pace < 1) slowMs.set(pace, (slowMs.get(pace) ?? 0) + (due - frame) * FRAME_MS);
      const clock = advanceClock(acc, (due - frame) * FRAME_MS, tickMs / pace);
      acc = clock.acc; frame = due;
      for (let i = 0; i < clock.ticks; i++) {
        const before = o.runner?.ticks ?? 0, playing = o.phase === 'playing';
        m.tick(deps);
        if (playing && before > 0 && o.runner?.ticks === before) stalls.push(now);
      }
      if (phases.at(-1)?.phase !== o.phase) phases.push({ at: now, phase: o.phase });
    } };
  });
  const [host, guest] = peers as [typeof peers[0], typeof peers[0]];
  const from = back + (pauseUntilAfterMs ?? 0);
  let apartAt = from;
  const apart = () => (host.o.runner?.ticks ?? 0) - (guest.o.runner?.ticks ?? 0);
  const run = (until: number, stop = () => false) => { while (now < until && !stop()) {
    now++;
    if (linkLostAfterMs !== undefined && now === DROP_AT_MS + linkLostAfterMs) for (const p of peers) p.m.linkLost();
    if (pauseUntilAfterMs !== undefined) { if (now === DROP_AT_MS + gapMs / 2) host.m.pause('menu'); if (now === back + pauseUntilAfterMs) host.m.resume(); }
    if (relinkAfterMs !== undefined && now === DROP_AT_MS + relinkAfterMs) for (const [i, p] of peers.entries()) p.m.linkRestored(fresh.ends[i]!);
    link.advance(); fresh.advance();
    for (const p of peers) p.step();
    if (now >= from && Math.abs(apart()) > 2) apartAt = now;
  } };
  const corrections = () => peers.map(p => p.o.runner!.netStats().corrections);

  run(3000);
  const c0 = corrections();
  run(DROP_AT_MS);
  const before = { apart: apart(), corrections: corrections().map((n, i) => (n - c0[i]!) / 3), ticks: peers.map(p => p.o.runner!.ticks) };
  run(back);
  const during = peers.map((p, i) => p.o.runner!.ticks - before.ticks[i]!);
  run(from + 2000);
  const apart2s = apart(), c2 = corrections();
  run(from + WATCH_MS);
  const after = { apart2s, apart: apart(), corrections: corrections().map((n, i) => (n - c2[i]!) / (WATCH_MS - 2000) * 1000) };
  const inStepAfterMs = apartAt === from + WATCH_MS ? Infinity : apartAt - from;
  return {
    peers, run, before, during, after, delay, link, now: () => now,
    /** From the return of the path (or the end of the pause) to the last frame that stood, per side. */
    smoothAfterMs: peers.map(p => Math.max(0, ...p.stalls.filter(at => at >= from).map(at => at - from))),
    /** The same until the sides are at most two ticks apart for good; Infinity: not in the time that is watched. */
    inStepAfterMs,
    stallsBefore: peers.map(p => p.stalls.filter(at => at > 1000 && at < DROP_AT_MS).length),
    /** Frames that stood later than 2 s after it. */
    lateStalls: peers.map(p => p.stalls.filter(at => at >= from + 2000).length),
    /** Plays on until both sides have their result; the last checkpoint both hold. */
    finish(limitMs = 400_000) {
      run(now + limitMs, () => peers.every(p => p.o.phase === 'ended'));
      const common = Math.max(-1, ...[...host.o.checkpoints.keys()].filter(t => guest.o.checkpoints.has(t)));
      return peers.map(p => ({ end: p.o.endReason, afterDropout: p.phases.at(-1)!.at > back, score: [...p.app.session.match.score], sets: [...p.app.session.match.sets], sum: p.o.checkpoints.get(common),
        log: JSON.stringify(p.o.lockstep!.framesThrough(p.o.runner!.stepped)) }));
    },
  };
}
