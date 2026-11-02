import { describe, expect, it } from 'vitest';
import { createBudget, sendBounded, type BoundedSocket } from '../src/signal-budget';

describe('createBudget', () => {
  it('allows up to the message budget per key and starts a new window after a minute', () => {
    let t = 0;
    const b = createBudget(() => t, { messages: 2, bytes: 1000 });
    expect([b.take('a', 1), b.take('a', 1), b.take('a', 1)]).toEqual([true, true, false]);
    expect(b.take('b', 1)).toBe(true);
    t = 59_999;
    expect(b.take('a', 1)).toBe(false);
    t = 60_000;
    expect(b.take('a', 1)).toBe(true);
  });

  it('allows up to the byte budget', () => {
    const b = createBudget(() => 0, { messages: 100, bytes: 10 });
    expect([b.take('a', 6), b.take('a', 4), b.take('a', 1)]).toEqual([true, true, false]);
  });

  it('forgets released keys and pruned windows', () => {
    let t = 0;
    const b = createBudget(() => t, { messages: 1, bytes: 1000 });
    b.take('a', 1); b.take('b', 1);
    b.release('a');
    expect(b.take('a', 1)).toBe(true);
    t = 60_000;
    b.prune();
    expect(b.take('b', 1)).toBe(true);
  });
});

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
