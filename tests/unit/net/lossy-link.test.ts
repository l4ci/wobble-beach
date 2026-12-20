import { describe, expect, it } from 'vitest';
import { lossyLink } from './lossy-link';

/** Sends one ping per step from both ends and returns the steps at which each end received its first and last one. */
function arrivals(link: ReturnType<typeof lossyLink>, sends: number, steps: number) {
  const seen: [number[], number[]] = [[], []];
  let step = 0;
  link.ends.forEach((end, i) => end.onMessage(() => { seen[i]!.push(step); }));
  for (step = 0; step < steps;) {
    if (step < sends) for (const end of link.ends) end.send({ t: 'ping', n: step });
    step++; link.advance();
  }
  return seen;
}

describe('lossy link: uneven delay and loss bursts (#2653)', () => {
  it('delays each direction by its own latency', () => {
    const link = lossyLink({ seed: 1, loss: 0, latency: (_step, from) => (from === 0 ? 20 : 100), rto: 250 });
    expect(arrivals(link, 1, 200)).toEqual([[100], [20]]);
  });

  it('loses only what is sent during the burst, and holds later messages behind it', () => {
    const link = lossyLink({ seed: 1, loss: step => (step >= 10 && step < 20 ? 1 : 0), latency: 5, rto: 50 });
    const [, got] = arrivals(link, 30, 200);
    expect(got.slice(0, 10)).toEqual(Array.from({ length: 10 }, (_, i) => i + 5));
    expect(got[10]).toBe(10 + 50 + 5);   // sent in the burst, sent again after one timeout
    expect(got.at(-1)).toBe(19 + 50 + 5);   // steps 20-29 were not lost and wait in order
    expect(link.stats.lost).toBe(20);
  });
});
