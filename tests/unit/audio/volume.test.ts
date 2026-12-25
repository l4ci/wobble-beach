import { describe, expect, it } from 'vitest';
import { audio, audioOut, setVolume, volumeGain } from '../../../src/audio/context';

describe('effects volume', () => {
  it('full is unity gain (the old loudness), zero is silent', () => {
    expect(volumeGain(10)).toBe(1);
    expect(volumeGain(0)).toBe(0);
    expect(volumeGain(5)).toBeLessThan(volumeGain(6));
  });
  it('setVolume moves the shared master gain at once', () => {
    const gain = { value: 1 };
    const node = { connect: <T>(next: T) => next }, out = { ...node, gain }, gains = [out];
    const ac = { createGain: () => gains.pop() ?? { ...node, gain: { value: 1 } }, createWaveShaper: () => ({ ...node, curve: null }), destination: {} } as unknown as AudioContext;
    audio.volume = 10;
    expect(audioOut(ac)).toBe(out);
    expect(gain.value).toBe(1);
    setVolume(0);
    expect(audio.volume).toBe(0);
    expect(gain.value).toBe(0);
    setVolume(10);
    expect(gain.value).toBe(1);
  });
});
