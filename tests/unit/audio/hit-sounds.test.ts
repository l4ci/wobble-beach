import { afterEach, describe, expect, it, vi } from 'vitest';

/** Records the burst/knock/thump calls behind each game sound; the audio context is a stub. */
type Burst = { t0: number; dur: number; freq: number; q: number; vol: number };
type Knock = { type: string; f0: number; f1: number; dur: number; vol: number };
const rec = vi.hoisted(() => ({ bursts: [] as unknown[], knocks: [] as unknown[], thumps: [] as { pitch: number; gain?: number; variant?: number }[], beeps: 0 }));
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
  thump: (pitch: number, voice?: { gain: number; variant: number }) => { rec.thumps.push({ pitch, ...voice }); },
}));

import { gameSounds } from '../../../src/audio/game-sounds';

const bursts = (): Burst[] => rec.bursts as Burst[];
const knocks = (): Knock[] => rec.knocks as Knock[];
afterEach(() => { rec.bursts = []; rec.knocks = []; rec.thumps = []; rec.beeps = 0; vi.restoreAllMocks(); });

describe('hitSound', () => {
  // The cast lets this behavioral test run against the old two-argument API too.
  const hit = gameSounds.hitSound as (side: 0 | 1, smash: boolean, speed: number) => void;
  it('maps soft to fast hits across 12 dB with an audible floor and two semitones', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    hit(0, false, 0); hit(0, false, 24);
    const [soft, fast] = rec.thumps;
    console.info('hit-speed-metrics', JSON.stringify({ gainDb: 20 * Math.log10((fast!.gain ?? 1) / (soft!.gain ?? 1)), pitchSemitones: 12 * Math.log2(fast!.pitch / soft!.pitch) }));
    expect(soft!.gain ?? 1).toBeGreaterThan(0);
    expect(20 * Math.log10((fast!.gain ?? 1) / (soft!.gain ?? 1))).toBeCloseTo(12, 8);
    expect(12 * Math.log2(fast!.pitch / soft!.pitch)).toBeCloseTo(2, 8);
    expect(bursts()[1]!.vol / bursts()[0]!.vol).toBeCloseTo(10 ** (12 / 20), 8);
  });
  it('uses three different recipes and never repeats one across sides or smash changes', () => {
    let r = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => ((r++ * 7) % 17) / 17);
    for (let i = 0; i < 80; i++) hit((i % 2) as 0 | 1, i % 3 === 0, 14);
    const variants = rec.thumps.map(v => v.variant);
    console.info('hit-variant-metrics', JSON.stringify({ variants: new Set(variants).size, repeats: variants.slice(1).filter((v, i) => v === variants[i]).length }));
    expect(new Set(variants).size).toBe(3);
    for (let i = 1; i < variants.length; i++) expect(variants[i]).not.toBe(variants[i - 1]);
  });
  it('smash keeps its lower pitch and stronger slap at the same speed', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    hit(0, false, 16); hit(0, true, 16);
    expect(rec.thumps[1]!.pitch).toBeLessThan(rec.thumps[0]!.pitch);
    expect(rec.thumps[1]!.gain ?? 1).toBeGreaterThan(rec.thumps[0]!.gain ?? 1);
    expect(bursts()[1]!.vol).toBeGreaterThan(bursts()[0]!.vol * 2);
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
