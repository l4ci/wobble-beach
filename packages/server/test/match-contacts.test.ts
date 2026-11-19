import { describe, expect, it } from 'vitest';
import { ContactLog } from '../src/match-contacts';

describe('ContactLog (relay round 22: contact of refused requests)', () => {
  it('keeps the latest time per ticket and account and forgets only what a flush handled', () => {
    const log = new ContactLog(2);
    log.note('t1', 'a', 10); log.note('t1', 'a', 5); log.note('t1', 'a', 20);
    expect(log.of('t1')).toEqual([['a', 20]]);
    const flushed = log.entries();
    log.note('t1', 'a', 30); // newer than the flush: stays
    log.done(flushed);
    expect(log.of('t1')).toEqual([['a', 30]]);
    log.done(log.entries());
    expect(log.size).toBe(0);
  });

  it('bounds the tickets one account keeps waiting; a known ticket always updates', () => {
    const log = new ContactLog(2);
    expect(log.note('t1', 'a', 1)).toBe(true);
    expect(log.note('t2', 'a', 1)).toBe(true);
    expect(log.note('t3', 'a', 1)).toBe(false);
    expect(log.note('t1', 'a', 9)).toBe(true);
    expect(log.note('t3', 'b', 1)).toBe(true);
    log.done(log.entries());
    expect(log.note('t3', 'a', 2)).toBe(true);
  });
});
