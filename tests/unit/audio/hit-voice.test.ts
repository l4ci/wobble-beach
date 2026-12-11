import { describe, expect, it } from 'vitest';
import { createHitVoice } from '../../../src/audio/hit-voice';

const neutral = () => .5;
describe('audio-local hit voice', () => {
  it('clamps speed, keeps a floor, and maps each step monotonically in dB and semitones', () => {
    const voice = createHitVoice(neutral);
    expect(voice(-50).gain).toBeCloseTo(10 ** (-12 / 20), 12);
    let last = voice(0);
    for (let speed = 1; speed <= 24; speed++) {
      const next = voice(speed);
      expect(20 * Math.log10(next.gain / last.gain)).toBeCloseTo(.5, 10);
      expect(12 * Math.log2(next.pitch / last.pitch)).toBeCloseTo(2 / 24, 10);
      last = next;
    }
    expect(voice(100).gain).toBe(1);
    expect(voice(NaN).gain).toBe(voice(0).gain);
  });
  it.each([0, .5, 1 - Number.EPSILON])('cannot repeat even under a constant random source %s', value => {
    const voice = createHitVoice(() => value);
    let previous = -1;
    for (let i = 0; i < 100; i++) {
      const next = voice(14);
      expect(next.variant).toBeGreaterThanOrEqual(0);
      expect(next.variant).toBeLessThan(3);
      expect(next.variant).not.toBe(previous);
      previous = next.variant;
    }
  });
  it('applies independent ±4% pitch and ±1.5 dB gain jitter to every speed', () => {
    for (const speed of [0, 12, 24]) {
      const center = createHitVoice(neutral)(speed);
      const low = createHitVoice(() => 0)(speed);
      const high = createHitVoice(() => 1 - Number.EPSILON)(speed);
      expect(low.pitch / center.pitch).toBeCloseTo(.96, 12);
      expect(high.pitch / center.pitch).toBeCloseTo(1.04, 12);
      expect(20 * Math.log10(low.gain / center.gain)).toBeCloseTo(-1.5, 12);
      expect(20 * Math.log10(high.gain / center.gain)).toBeCloseTo(1.5, 12);
    }
    console.info('hit-jitter-metrics', JSON.stringify({ pitchPercent: [-4, 4], volumeDb: [-1.5, 1.5] }));
  });
});
