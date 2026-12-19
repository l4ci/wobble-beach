import { describe, expect, it } from 'vitest';
import { createSessionWait } from '../../../src/app/session-wait';

/** The account view's change feed and the count of settled session reads, moved by hand. */
function rig(expected = true) {
  let reads = 0;
  const listeners = new Set<() => void>();
  const pending = createSessionWait({ expected: () => expected, reads: () => reads, onChange: fn => { listeners.add(fn); return () => { listeners.delete(fn); }; } });
  const change = (): void => { for (const fn of [...listeners]) fn(); };
  return { pending, change, listeners, read: () => { reads++; change(); } };
}
const tick = () => new Promise<void>(r => setTimeout(r, 0));
async function settled(p: Promise<void>): Promise<boolean> {
  let done = false; void p.then(() => { done = true; }); await tick(); return done;
}

describe('the account session a match start may wait for (#2671)', () => {
  it('a device without an account waits for nothing and listens to nothing', () => {
    const r = rig(false);
    expect(r.pending()).toBeNull();
    expect(r.listeners.size).toBe(0);
  });

  it('a device with an account waits until a session read has settled, not for other view changes', async () => {
    const r = rig(), wait = r.pending();
    if (!wait) throw new Error('expected a wait');
    expect(r.pending(), 'one wait for every start').toBe(wait);
    expect(r.listeners.size).toBe(1);
    r.change();   // the request went out (busy): nothing is known yet
    expect(await settled(wait)).toBe(false);
    r.read();
    expect(await settled(wait)).toBe(true);
    expect(r.listeners.size, 'the listener is gone').toBe(0);
    expect(r.pending(), 'the read is over').toBeNull();
  });

  it('once a session read has settled nothing waits, even before any start asked', () => {
    const r = rig();
    r.read();
    expect(r.pending()).toBeNull();
    expect(r.listeners.size).toBe(0);
  });
});
