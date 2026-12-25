import { afterEach, expect, it, vi } from 'vitest';
import { loadBed, type Samples } from '../../tools/sound-preview/src/kit';

const buffer = { sampleRate: 48000, getChannelData: () => new Float32Array([0, 1, 0]) };
const ctx = { decodeAudioData: () => Promise.resolve(buffer) } as unknown as BaseAudioContext;
const answer = (ok: boolean) => ({ ok, status: ok ? 200 : 503, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
afterEach(() => { vi.unstubAllGlobals(); });

it('loads a background once when two callers ask at the same time', async () => {
  const fetch = vi.fn(() => Promise.resolve(answer(true))), samples: Samples = new Map();
  vi.stubGlobal('fetch', fetch);
  await Promise.all([loadBed(ctx, samples, 'bed-moon'), loadBed(ctx, samples, 'bed-moon')]);
  await loadBed(ctx, samples, 'bed-moon');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(samples.has('bed-moon')).toBe(true);
});
it('tries again after a failed load', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(answer(false)).mockResolvedValue(answer(true)), samples: Samples = new Map();
  vi.stubGlobal('fetch', fetch);
  await expect(loadBed(ctx, samples, 'bed-cove')).rejects.toThrow('503');
  await loadBed(ctx, samples, 'bed-cove');
  expect(samples.has('bed-cove')).toBe(true);
});
