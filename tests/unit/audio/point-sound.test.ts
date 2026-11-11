import { afterEach, describe, expect, it, vi } from 'vitest';

/** Records which synth each point-sound style schedules; the audio context is a stub. */
const calls = vi.hoisted(() => ({ whistle: 0, tone: [] as number[], jingle: 0 }));
vi.mock('../../../src/audio/context', () => ({
  audio: { muted: false, volume: 10 },
  audioCtx: () => ({ currentTime: 1 }),
  beep: () => {},
  noiseBurst: () => {},
  tone: (_ac: unknown, _t0: number, _type: string, f0: number) => { calls.tone.push(f0); },
}));
vi.mock('../../../src/audio/sfx', () => ({
  refWhistle: () => { calls.whistle++; },
  thump: () => {},
  jingle: () => { calls.jingle++; },
}));

import { gameSounds } from '../../../src/audio/game-sounds';

afterEach(() => { calls.whistle = 0; calls.tone = []; calls.jingle = 0; });

describe('pointSound(style)', () => {
  it('whistle: one referee whistle, no tones', () => {
    gameSounds.pointSound('whistle');
    expect(calls.whistle).toBe(1); expect(calls.tone).toEqual([]);
  });
  it('bell: one bell tone, no whistle', () => {
    gameSounds.pointSound('bell');
    expect(calls.whistle).toBe(0); expect(calls.tone).toHaveLength(1);
  });
  it('bu-bup: two notes, the second higher', () => {
    gameSounds.pointSound('bubup');
    expect(calls.whistle).toBe(0); expect(calls.tone).toHaveLength(2);
    expect(calls.tone[1]).toBeGreaterThan(calls.tone[0]);
  });
});

describe('matchEndSound(style)', () => {
  it('whistle: the three-whistle jingle', () => {
    gameSounds.matchEndSound('whistle');
    expect(calls.jingle).toBe(1); expect(calls.tone).toEqual([]);
  });
  it('bell: a bell triplet, same pitch', () => {
    gameSounds.matchEndSound('bell');
    expect(calls.jingle).toBe(0); expect(calls.tone).toHaveLength(3);
    expect(new Set(calls.tone).size).toBe(1);
  });
  it('bu-bup: an upward triplet', () => {
    gameSounds.matchEndSound('bubup');
    expect(calls.jingle).toBe(0); expect(calls.tone).toHaveLength(3);
    expect(calls.tone[0]).toBeLessThan(calls.tone[1]); expect(calls.tone[1]).toBeLessThan(calls.tone[2]);
  });
});
