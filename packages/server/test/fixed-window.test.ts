import { describe, expect, it } from 'vitest';
import { createFixedWindow } from '../src/fixed-window';

describe('createFixedWindow', () => {
  it('allows up to the message budget per key and starts a new window after the window length', () => {
    let t = 0;
    const b = createFixedWindow(() => t, 60_000, { messages: 2, bytes: 1000 }, true);
    expect([b.take('a', 1), b.take('a', 1), b.take('a', 1)]).toEqual([true, true, false]);
    expect(b.take('b', 1)).toBe(true);
    t = 59_999;
    expect(b.take('a', 1)).toBe(false);
    t = 60_000;
    expect(b.take('a', 1)).toBe(true);
  });

  it('allows up to the byte budget', () => {
    const b = createFixedWindow(() => 0, 60_000, { messages: 100, bytes: 10 }, true);
    expect([b.take('a', 6), b.take('a', 4), b.take('a', 1)]).toEqual([true, true, false]);
  });

  it('charges a refused call only when asked to', () => {
    const charged = createFixedWindow(() => 0, 60_000, { messages: 100, bytes: 10 }, true);
    expect([charged.take('a', 6), charged.take('a', 6), charged.take('a', 4)]).toEqual([true, false, false]);
    const free = createFixedWindow(() => 0, 60_000, { messages: Infinity, bytes: 10 }, false);
    expect([free.take('a', 6), free.take('a', 6), free.take('a', 4), free.take('a', 1)]).toEqual([true, false, true, false]);
  });

  it('forgets released keys and pruned windows', () => {
    let t = 0;
    const b = createFixedWindow(() => t, 60_000, { messages: 1, bytes: 1000 }, true);
    b.take('a', 1); b.take('b', 1);
    b.release('a');
    expect(b.take('a', 1)).toBe(true);
    t = 60_000;
    b.prune();
    expect(b.take('b', 1)).toBe(true);
  });
});
