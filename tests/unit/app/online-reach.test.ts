import { describe, expect, it, vi } from 'vitest';
import { watchReach } from '../../../src/app/online-reach';
import type { OnlineReach } from '../../../src/config/online-view';

function fakeWindow(onLine: boolean) {
  const listeners = new Map<string, () => void>();
  return {
    navigator: { onLine },
    addEventListener: (type: string, fn: () => void) => { listeners.set(type, fn); },
    fire: (type: 'online' | 'offline') => listeners.get(type)!(),
  };
}

function setup(onLine = true, start: OnlineReach = 'ok') {
  const w = fakeWindow(onLine);
  let reach = start;
  const changed = vi.fn();
  const watch = watchReach(w, { set: r => { reach = r; }, changed });
  return { w, watch, changed, reach: () => reach, set: (r: OnlineReach) => { reach = r; } };
}

describe('watchReach (#1426 T3)', () => {
  it('a browser that starts offline is offline', () => {
    expect(setup(false).reach()).toBe('offline');
  });
  it('the window online event clears an unreachable server, so the flag never sticks after the network returns', () => {
    const t = setup();
    t.set('unreachable');
    t.w.fire('online');
    expect(t.reach()).toBe('ok');
    expect(t.changed).toHaveBeenCalledTimes(1);
  });
  it('the offline event marks the browser offline and redraws', () => {
    const t = setup();
    t.w.fire('offline');
    expect(t.reach()).toBe('offline');
    expect(t.changed).toHaveBeenCalledTimes(1);
  });
  it('Retry forgets an unreachable server; a browser still offline stays offline', () => {
    const t = setup();
    t.set('unreachable');
    t.watch.retry();
    expect(t.reach()).toBe('ok');
    t.w.navigator.onLine = false;
    t.watch.retry();
    expect(t.reach()).toBe('offline');
  });
});
