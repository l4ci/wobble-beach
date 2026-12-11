import { expect, it, vi } from 'vitest';
const rec = vi.hoisted(() => ({ peaks: [] as number[], stops: [] as number[], bursts: [] as { freq: number; gain: number }[] }));
vi.mock('../../../src/audio/context', () => {
  const node = () => ({ connect() { return this; } });
  const ac = {
    currentTime: 0,
    createOscillator: () => ({ ...node(), type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start() {}, stop(t: number) { rec.stops.push(t); } }),
    createGain: () => ({ ...node(), gain: { setValueAtTime() {}, exponentialRampToValueAtTime(value: number) { if (value > .0001) rec.peaks.push(value); } } }),
  };
  return { audioCtx: () => ac, audioOut: node, noiseBurst: (_ac: unknown, _t: number, _dur: number, freq: number, _q: number, gain: number) => rec.bursts.push({ freq, gain }), tone() {} };
});
import { thump } from '../../../src/audio/sfx';

it('synthesizes three distinct contact envelopes and filters with the mapped gain on both layers', () => {
  for (const variant of [0, 1, 2] as const) thump(240, { variant, gain: .5 });
  expect(rec.peaks).toEqual([.175, .175, .175]);
  for (const [i, stop] of [.15, .17, .19].entries()) expect(rec.stops[i]).toBeCloseTo(stop, 12);
  expect(rec.bursts).toEqual([{ freq: 1500, gain: .06 }, { freq: 1800, gain: .06 }, { freq: 2100, gain: .06 }]);
});
