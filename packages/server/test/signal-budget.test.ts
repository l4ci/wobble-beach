import { describe, expect, it } from 'vitest';
import { sendBounded, type BoundedSocket } from '../src/signal-budget';

describe('sendBounded', () => {
  const fake = (over: Partial<BoundedSocket> = {}): BoundedSocket & { sent: string[]; terminated: boolean } => {
    const s = { OPEN: 1, readyState: 1, bufferedAmount: 0, sent: [] as string[], terminated: false, send(d: string) { s.sent.push(d); }, terminate() { s.terminated = true; }, ...over };
    return s;
  };

  it('sends while the queued output is within the cap', () => {
    const s = fake({ bufferedAmount: 100 });
    sendBounded(s, 'x', 100);
    expect(s.sent).toEqual(['x']);
    expect(s.terminated).toBe(false);
  });

  it('terminates a slow reader instead of queueing more for it', () => {
    const s = fake({ bufferedAmount: 101 });
    sendBounded(s, 'x', 100);
    expect(s.sent).toEqual([]);
    expect(s.terminated).toBe(true);
  });

  it('sends nothing on a socket that is not open', () => {
    const s = fake({ readyState: 3, bufferedAmount: 1_000 });
    sendBounded(s, 'x', 100);
    expect(s.sent).toEqual([]);
    expect(s.terminated).toBe(false);
  });
});
