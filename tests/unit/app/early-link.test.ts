import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EARLY_MAX, EARLY_PAUSE_MS, EARLY_WAIT_MS, watchEarlyLink } from '../../../src/app/online/early-link';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function setup() {
  const st = { running: true, waiting: false, left: (): boolean => false }, log: string[] = [];
  const early = watchEarlyLink({
    running: () => st.running, waiting: () => st.waiting, prepare: more => { log.push('prepare'); st.left = more; more(); }, recovered: () => { log.push('recovered'); }, now: () => Date.now(),
    timers: { set: (fn, ms) => setTimeout(fn, ms), clear: h => { clearTimeout(h as ReturnType<typeof setTimeout>); } },
  });
  const gap = (ms: number) => { st.waiting = true; vi.advanceTimersByTime(ms); st.waiting = false; vi.advanceTimersByTime(200); };
  return { st, log, early, gap };
}

describe('watchEarlyLink (#2970)', () => {
  it('does nothing for a short wait, also when many follow each other', () => {
    const { log, gap } = setup();
    for (let i = 0; i < 20; i++) gap(EARLY_WAIT_MS - 100);
    expect(log).toEqual([]);
  });
  it('starts one try for one wait, however long it lasts, and ends it when play goes on', () => {
    const { log, early, gap, st } = setup();
    st.waiting = true; vi.advanceTimersByTime(EARLY_WAIT_MS + 200);
    expect(log).toEqual(['prepare']);
    expect(early.active).toBe(true);
    gap(60_000);
    expect(log).toEqual(['prepare', 'recovered']);
    expect(early.active).toBe(false);
  });
  it('pauses between two tries', () => {
    const { log, gap } = setup();
    gap(2000); gap(2000);
    expect(log).toEqual(['prepare', 'recovered']);
    vi.advanceTimersByTime(EARLY_PAUSE_MS);
    gap(2000);
    expect(log).toEqual(['prepare', 'recovered', 'prepare', 'recovered']);
  });
  it('counts the connections of a try that has to repeat, and starts no other one once they are used up', () => {
    const { log, gap, st } = setup();
    st.waiting = true; vi.advanceTimersByTime(1000);
    expect(Array.from({ length: EARLY_MAX }, () => st.left())).toEqual([...Array<boolean>(EARLY_MAX - 1).fill(true), false]);
    gap(0); vi.advanceTimersByTime(EARLY_PAUSE_MS); gap(2000);
    expect(log).toEqual(['prepare', 'recovered']);
  });
  it('gives one match a limited number of tries', () => {
    const { log, gap } = setup();
    for (let i = 0; i < EARLY_MAX + 5; i++) { gap(2000); vi.advanceTimersByTime(EARLY_PAUSE_MS); }
    expect(log.filter(x => x === 'prepare')).toHaveLength(EARLY_MAX);
  });
  it('ends with the match and leaves no timer', () => {
    const { log, st } = setup();
    st.running = false; st.waiting = true;
    vi.advanceTimersByTime(5000);
    expect(log).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
