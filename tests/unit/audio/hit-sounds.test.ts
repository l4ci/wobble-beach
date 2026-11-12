import { afterEach, describe, expect, it, vi } from 'vitest';

/** Records the burst/knock/thump calls behind each game sound; the audio context is a stub. */
type Burst = { t0: number; dur: number; freq: number; q: number; vol: number };
type Knock = { type: string; f0: number; f1: number; dur: number; vol: number };
const rec = vi.hoisted(() => ({ bursts: [] as unknown[], knocks: [] as unknown[], thumps: [] as number[], beeps: 0 }));
vi.mock('../../../src/audio/context', () => ({
  audio: { muted: false, volume: 10 },
  audioCtx: () => ({ currentTime: 1 }),
  beep: () => { rec.beeps++; },
  tone: () => {},
  noiseBurst: (_ac: unknown, t0: number, dur: number, freq: number, q: number, vol: number) => { rec.bursts.push({ t0, dur, freq, q, vol }); },
  knock: (_ac: unknown, _t0: number, type: string, f0: number, f1: number, dur: number, vol: number) => { rec.knocks.push({ type, f0, f1, dur, vol }); },
}));
vi.mock('../../../src/audio/sfx', () => ({
  refWhistle: () => {},
  jingle: () => {},
  thump: (p: number) => { rec.thumps.push(p); },
}));

import { gameSounds } from '../../../src/audio/game-sounds';

const bursts = (): Burst[] => rec.bursts as Burst[];
const knocks = (): Knock[] => rec.knocks as Knock[];
afterEach(() => { rec.bursts = []; rec.knocks = []; rec.thumps = []; rec.beeps = 0; });

describe('hitSound', () => {
  it('normal hit: today\'s thump plus a 0.09 s noise burst at level 0.10', () => {
    gameSounds.hitSound(0, false); gameSounds.hitSound(1, false);
    expect(rec.thumps).toEqual([240, 200]);
    expect(bursts()).toEqual([
      { t0: 1, dur: 0.09, freq: 900, q: 0.6, vol: 0.10 },
      { t0: 1, dur: 0.09, freq: 900, q: 0.6, vol: 0.10 },
    ]);
  });
  it('smash: unchanged lower thump, burst at 0.22, clearly stronger than a normal hit', () => {
    gameSounds.hitSound(0, true); gameSounds.hitSound(1, true);
    expect(rec.thumps).toEqual([200, 170]);
    expect(bursts().map(b => b.vol)).toEqual([0.22, 0.22]);
    expect(0.22).toBeGreaterThan(0.10 * 2);
  });
});

describe('wallSound (rubber bounce)', () => {
  it('sine 170→290 Hz over 0.13 s at peak 0.26, plus a 0.03 s click', () => {
    gameSounds.wallSound();
    expect(knocks()).toEqual([{ type: 'sine', f0: 170, f1: 290, dur: 0.13, vol: 0.26 }]);
    expect(bursts()).toEqual([{ t0: 1, dur: 0.03, freq: 2000, q: 1, vol: 0.06 }]);
    expect(rec.beeps).toBe(0);
  });
});

describe('netSound (mesh swish)', () => {
  it('0.14 s noise at 2400 Hz Q 1.4 level 0.2, plus a sine sliding 160→110 Hz over 0.08 s at 0.18', () => {
    gameSounds.netSound();
    expect(bursts()).toEqual([{ t0: 1, dur: 0.14, freq: 2400, q: 1.4, vol: 0.2 }]);
    expect(knocks()).toEqual([{ type: 'sine', f0: 160, f1: 110, dur: 0.08, vol: 0.18 }]);
    expect(rec.beeps).toBe(0);
  });
});
