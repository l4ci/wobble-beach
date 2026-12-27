import type { LinkPath } from '../config/net';
import type { PerfEvent, PerfHistory, PerfSample } from '../storage/perf-history';

/** Silence that counts as a dropout. An opponent that waits for us sends only its ping, once a second and at most a tick late. */
export const LOST_MS = 1200;
/** Below this the match feels slow; a phone in battery saver draws 30 times a second. */
export const LOW_FPS = 45;
/** The buffer of a match: one entry a second for five minutes, then half as many entries over twice the time, and so on. */
export const SAMPLES_KEPT = 300;
const READ_MS = 500, WINDOW_MS = 1000, SLOW_MS = 3500, FROZEN_MS = 700, EVENTS_KEPT = 40, PATHS_KEPT = 12;

/** What a reading finds. `playing`: the match runs. `linked`: packets are due, also while a lost link is looked for; false in a pause. */
export interface PerfReading { playing: boolean; linked: boolean; silentMs: number; rttMs: number | null; jitterMs: number | null; waitMs: number; path: LinkPath }
export interface PerfRecorder {
  /** Every painted frame: counts it, and asks `read` at most twice a second. */
  frame(now: number, read: () => PerfReading): void;
  finish(now: number): PerfHistory;
}

const worst = (pick: (a: number, b: number) => number, a: number | null, b: number | null): number | null => a === null ? b : b === null ? a : pick(a, b);
/** Two neighbours as one entry: it keeps the worse values, so a short dip stays in the curve of a long match. */
const merged = (a: PerfSample, b: PerfSample): PerfSample =>
  ({ at: b.at, fps: worst(Math.min, a.fps, b.fps), rtt: worst(Math.max, a.rtt, b.rtt), jitter: worst(Math.max, a.jitter, b.jitter) });

/** The history of one online match (#2967). Times come from the caller's clock; nothing here grows with the length of the match. */
export function createPerfRecorder(startedAt: number): PerfRecorder {
  let samples: PerfSample[] = [], pending: PerfSample | null = null, step = WINDOW_MS, pushedAt = startedAt;
  const events: PerfEvent[] = [], paths: PerfHistory['paths'] = [];
  let last: number | null = null, readAt = startedAt, windowAt = startedAt, frames = 0;
  let playing = true, linked = true, waited = 0;
  /** Nobody could hear a packet before this: the page stood still, or a pause ended. */
  let quietFrom = startedAt;
  let lost: { at: number; seen: number } | null = null, slow: { at: number; end: number } | null = null;

  function add(kind: PerfEvent['kind'], from: number, to: number): void {
    events.push({ kind, at: Math.round(from - startedAt), ms: Math.round(to - from) });
    if (events.length > EVENTS_KEPT) events.splice(events.reduce((min, e, i) => e.ms < events[min]!.ms ? i : min, 0), 1);
  }
  function endLost(to: number): void { if (lost) add('lost', lost.at, to); lost = null; }
  function endSlow(): void { if (slow && slow.end - slow.at >= SLOW_MS) add('slow', slow.at, slow.end); slow = null; }
  function restartWindow(now: number): void { windowAt = now; frames = 0; }

  function hear(now: number, silentMs: number): void {
    const heard = now - silentMs;
    if (lost) {
      if (heard <= lost.at + 50) lost.seen = now;
      else endLost((lost.seen + Math.min(now, heard)) / 2);   // it ended between two readings
      return;
    }
    const from = Math.max(heard, quietFrom);
    if (now - from < LOST_MS) return;
    lost = { at: from, seen: now };
    // The statistics kept the last delay since then: those entries measured nothing. A longer entry keeps its earlier readings.
    if (step === WINDOW_MS) for (const s of samples.slice(-2)) if (startedAt + s.at > from) s.rtt = s.jitter = null;
  }
  function follow(now: number, path: LinkPath): void {
    const before = paths.at(-1);
    if (path.kind === 'unknown' || (before?.kind === path.kind && before.transport === path.transport) || paths.length >= PATHS_KEPT) return;
    paths.push({ at: before ? Math.round(now - startedAt) : 0, kind: path.kind, transport: path.transport });
  }
  function closeWindow(now: number, r: PerfReading): void {
    const fps = playing ? Math.round(frames * 1000 / (now - windowAt)) : null;
    if (fps !== null && fps < LOW_FPS) slow = { at: slow?.at ?? windowAt, end: now }; else endSlow();
    const round = (v: number | null): number | null => linked && !lost && v !== null ? Math.round(v) : null;
    const sample: PerfSample = { at: Math.round(now - startedAt), fps, rtt: round(r.rttMs), jitter: round(r.jitterMs) };
    pending = pending ? merged(pending, sample) : sample;
    restartWindow(now);
    if (now - pushedAt < step) return;
    samples.push(pending); pending = null; pushedAt = now;
    if (samples.length < SAMPLES_KEPT) return;
    samples = samples.flatMap((s, i) => i % 2 ? [merged(samples[i - 1]!, s)] : []);
    step *= 2;
  }

  return {
    frame(now, read) {
      const gap = last === null ? 0 : now - last;
      if (gap >= FROZEN_MS && linked) {
        add('frozen', last!, now); endSlow();
        quietFrom = now; restartWindow(now);
      }
      last = now; frames++;
      if (now - readAt < READ_MS) return;
      readAt = now;
      const r = read();
      if (r.linked && !linked) quietFrom = now;
      if (r.playing !== playing) { endSlow(); restartWindow(now); }
      playing = r.playing; linked = r.linked;
      if (linked) hear(now, r.silentMs); else endLost(now);
      follow(now, r.path);
      waited = Math.max(waited, r.waitMs);
      if (now - windowAt >= WINDOW_MS) closeWindow(now, r);
    },
    finish(now) {
      endLost(now); endSlow();
      if (pending) samples.push(pending);
      return {
        length: Math.round(now - startedAt), waited: Math.round(waited), samples,
        events: events.sort((a, b) => a.at - b.at), paths: paths.length ? paths : [{ at: 0, kind: 'unknown', transport: null }],
      };
    },
  };
}
