import { describe, expect, it } from 'vitest';
import { createPerfRecorder, LOST_MS, SAMPLES_KEPT, type PerfReading } from '../../../src/game/perf-recorder';

const LAN = { kind: 'lan', transport: 'udp' } as const, RELAY = { kind: 'relay', transport: 'tcp' } as const;
const GOOD: PerfReading = { playing: true, linked: true, silentMs: 5, rttMs: 40, jitterMs: 3, waitMs: 0, path: LAN };

/** Plays `ms` of a match at `fps`; each reading comes from `read` with the time since the start of this stretch. */
function player(startedAt = 0) {
  const recorder = createPerfRecorder(startedAt);
  let now = startedAt;
  return {
    recorder,
    now: () => now,
    skip(ms: number) { now += ms; },
    play(ms: number, fps = 60, read: (elapsed: number) => Partial<PerfReading> = () => ({})) {
      const from = now, end = now + ms;
      while (now + 1000 / fps <= end + 1e-6) { now += 1000 / fps; recorder.frame(now, () => ({ ...GOOD, ...read(now - from) })); }
    },
    end: () => recorder.finish(now),
  };
}
const seconds = (ms: number) => Math.round(ms / 1000);

describe('history of an online match (#2967)', () => {
  it('keeps one entry a second with frame rate, delay and variation, and no event in a good match', () => {
    const p = player(); p.play(10_000);
    const h = p.end();
    expect(h.samples.length).toBeGreaterThanOrEqual(9);
    expect(h.samples.length).toBeLessThanOrEqual(10);
    for (const s of h.samples) { expect(s.fps).toBeGreaterThan(57); expect(s.fps).toBeLessThan(63); expect(s.rtt).toBe(40); expect(s.jitter).toBe(3); }
    expect(h.events).toEqual([]);
    expect(h.paths).toEqual([{ at: 0, ...LAN }]);
    expect(seconds(h.length)).toBe(10);
  });

  it('asks for the values at most twice a second', () => {
    const recorder = createPerfRecorder(0);
    let asked = 0;
    for (let i = 1; i <= 1200; i++) recorder.frame(i * 1000 / 120, () => { asked++; return GOOD; });
    expect(asked).toBeLessThanOrEqual(20);
    expect(asked).toBeGreaterThanOrEqual(18);
  });

  it('records a dropout with its time and length', () => {
    const p = player(); p.play(125_000);
    p.play(12_000, 60, ms => ({ silentMs: ms }));
    p.play(5000);
    const [lost, ...rest] = p.end().events;
    expect(rest).toEqual([]);
    expect(lost!.kind).toBe('lost');
    expect(seconds(lost!.at)).toBe(125);
    expect(Math.abs(lost!.ms - 12_000)).toBeLessThanOrEqual(500);
  });

  it('leaves a gap in delay and variation for the time of a dropout, its first second included', () => {
    const p = player(); p.play(10_000);
    p.play(6000, 60, ms => ({ silentMs: ms }));   // the last delay stays 40 in the statistics
    p.play(5000);
    const { samples, events } = p.end(), lost = events[0]!;
    const inside = samples.filter(s => s.at > lost.at + 100 && s.at < lost.at + lost.ms - 100), outside = samples.filter(s => s.at <= lost.at || s.at > lost.at + lost.ms + 1000);
    expect(inside.length).toBeGreaterThanOrEqual(4);
    for (const s of inside) { expect(s.rtt).toBeNull(); expect(s.jitter).toBeNull(); expect(s.fps).toBeGreaterThan(57); }
    for (const s of outside) expect(s.rtt).toBe(40);
  });

  it('keeps a dropout that lasts to the end of the match', () => {
    const p = player(); p.play(20_000); p.play(30_000, 60, ms => ({ silentMs: ms }));
    expect(p.end().events.map(e => [e.kind, seconds(e.at), seconds(e.ms)])).toEqual([['lost', 20, 30]]);
  });

  it('takes the ping rhythm of a waiting opponent for no dropout', () => {
    expect(LOST_MS).toBeGreaterThan(1050);
    const p = player(); p.play(30_000, 60, ms => ({ silentMs: ms % 1050 }));
    expect(p.end().events).toEqual([]);
  });

  it('tells a page that stood still from a lost connection', () => {
    const p = player(); p.play(30_000);
    p.skip(6000);                                     // no frame ran, so the silence below is the page's own
    p.play(16, 60, () => ({ silentMs: 6000 }));
    p.play(1000, 60, () => ({ silentMs: 6000 })); // the packets are still queued behind the first frames
    p.play(5000);
    expect(p.end().events.map(e => [e.kind, seconds(e.at), seconds(e.ms)])).toEqual([['frozen', 30, 6]]);
  });

  it('goes on with a dropout through a page that stood still', () => {
    const p = player(); p.play(10_000);
    p.play(3000, 60, ms => ({ silentMs: ms }));
    p.skip(2000);
    p.play(4000, 60, ms => ({ silentMs: 5000 + ms }));
    p.play(3000);
    expect(p.end().events.map(e => [e.kind, seconds(e.at), seconds(e.ms)])).toEqual([['lost', 10, 9], ['frozen', 13, 2]]);
  });

  it('counts neither silence nor a low frame rate in a pause', () => {
    const p = player(); p.play(10_000);
    p.play(20_000, 30, ms => ({ playing: false, linked: false, silentMs: ms }));
    p.play(1000, 60, ms => ({ silentMs: 20_000 + ms }));   // the first packet after the pause is on its way
    p.play(9000);
    const h = p.end();
    expect(h.events).toEqual([]);
    expect(h.samples.some(s => s.fps === null)).toBe(true);
  });

  it('records a low frame rate from three seconds on', () => {
    const p = player(); p.play(10_000); p.play(2000, 25); p.play(10_000); p.play(8000, 25); p.play(5000);
    const events = p.end().events;
    expect(events.map(e => e.kind)).toEqual(['slow']);
    expect(Math.abs(events[0]!.at - 22_000)).toBeLessThanOrEqual(1000);
    expect(Math.abs(events[0]!.ms - 8000)).toBeLessThanOrEqual(1000);
  });

  it('follows the connection type and the time waited', () => {
    const p = player(); p.play(10_000); p.play(10_000, 60, () => ({ path: RELAY, waitMs: 2300 }));
    const h = p.end();
    expect(h.paths.map(x => [x.kind, seconds(x.at)])).toEqual([['lan', 0], ['relay', 10]]);
    expect(h.waited).toBe(2300);
  });

  it('stays small in a long match and keeps its worst values', () => {
    const p = player(); p.play(600_000, 50); p.play(1000, 50, () => ({ rttMs: 900 })); p.play(1_200_000, 50);
    const h = p.end();
    expect(h.samples.length).toBeLessThanOrEqual(SAMPLES_KEPT);
    expect(h.samples.at(-1)!.at).toBeGreaterThan(1_780_000);
    expect(Math.max(...h.samples.map(s => s.rtt ?? 0))).toBe(900);
  });
});
