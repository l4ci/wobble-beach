import { afterEach, describe, expect, it, vi } from 'vitest';

/** Each referee whistle adds one air-noise burst (level = whistle level × 0.35): read the timing from it. */
const bursts = vi.hoisted(() => [] as { t0: number; dur: number; vol: number }[]);
const fakeNode = (): Record<string, unknown> => {
  const n: Record<string, unknown> = {
    gain: { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
    frequency: { value: 0 }, connect: () => n, start: () => {}, stop: () => {},
  };
  return n;
};
const ctx = { currentTime: 2, createGain: fakeNode, createOscillator: fakeNode };
vi.mock('../../../src/audio/context', () => ({
  audio: { muted: false, volume: 10 },
  audioCtx: () => ctx,
  audioOut: () => fakeNode(),
  noiseBurst: (_ac: unknown, t0: number, dur: number, _f: number, _q: number, vol: number) => { bursts.push({ t0, dur, vol }); },
  tone: () => {},
}));

import { gameSounds } from '../../../src/audio/game-sounds';
import { jingle } from '../../../src/audio/sfx';

afterEach(() => { bursts.length = 0; });
const rel = () => bursts.map(b => ({ at: +(b.t0 - 2).toFixed(2), dur: b.dur, level: +(b.vol / 0.35).toFixed(3) }));

describe('whistles', () => {
  it('point whistle: 0.50 s at level 0.12', () => {
    gameSounds.pointSound('whistle');
    expect(rel()).toEqual([{ at: 0, dur: 0.5, level: 0.12 }]);
  });
  it('end whistle: two 0.12 s at 0.11 (0 and 0.18 s), then 0.47 s at 0.12 at 0.38 s', () => {
    jingle();
    expect(rel()).toEqual([
      { at: 0, dur: 0.12, level: 0.11 },
      { at: 0.18, dur: 0.12, level: 0.11 },
      { at: 0.38, dur: 0.47, level: 0.12 },
    ]);
  });
});
