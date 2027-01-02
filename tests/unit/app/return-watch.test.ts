import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReturnWatch } from '../../../src/app/return-watch';

function setup() {
  let next: FrameRequestCallback | null = null, time = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { next = cb; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { next = null; });
  const s = { now: 'full', laidOut: 'full', moved: false };
  const changed = vi.fn(() => { s.laidOut = s.now; }), moveBack = vi.fn(() => { s.moved = false; });
  const watch = createReturnWatch({ now: () => s.now, laidOut: () => s.laidOut, moved: () => s.moved, moveBack, changed });
  const frames = (n: number) => { for (let i = 0; i < n && next; i++) { const cb = next; next = null; cb(time += 16); } };
  return { s, watch, changed, moveBack, frames, running: () => next !== null };
}
afterEach(() => vi.unstubAllGlobals());

describe('watch after a return to the app (#3314)', () => {
  it('reports nothing when nothing changed, and stops after about a second', () => {
    const t = setup();
    expect(t.running()).toBe(false);
    t.watch.start(); t.frames(60);
    expect(t.running()).toBe(true);
    t.frames(10);
    expect(t.running()).toBe(false);
    expect(t.changed).not.toHaveBeenCalled();
    expect(t.moveBack).not.toHaveBeenCalled();
  });

  it('follows an old size that stands still first and is corrected late', () => {
    const t = setup();
    t.s.now = t.s.laidOut = 'short';
    t.watch.start(); t.frames(45);
    expect(t.changed).not.toHaveBeenCalled();
    t.s.now = 'full'; t.frames(70);
    expect(t.changed).toHaveBeenCalledOnce();
    expect(t.s.laidOut).toBe('full');
  });

  it('passes over sizes in between', () => {
    const t = setup();
    t.watch.start();
    for (const size of ['a', 'b', 'c', 'b']) { t.s.now = size; t.frames(2); }
    t.s.now = 'full'; t.frames(70);
    expect(t.changed).not.toHaveBeenCalled();
  });

  it('takes the last reading when the size never stands still', () => {
    const t = setup();
    t.watch.start();
    for (let i = 0; i < 80; i++) { t.s.now = `size ${i}`; t.frames(1); }
    expect(t.running()).toBe(false);
    expect(t.changed).toHaveBeenCalledOnce();
  });

  it('moves a moved page back before its offset counts', () => {
    const t = setup();
    t.s.now = 'down'; t.s.moved = true;
    t.moveBack.mockImplementation(() => { t.s.moved = false; t.s.now = 'full'; });
    t.watch.start(); t.frames(80);
    expect(t.moveBack).toHaveBeenCalledOnce();
    expect(t.changed).not.toHaveBeenCalled();
  });

  it('tries once per return to move the page back, then lays it out where it is', () => {
    const t = setup();
    t.s.now = 'down'; t.s.moved = true;
    t.moveBack.mockImplementation(() => undefined);
    t.watch.start(); t.frames(80);
    expect(t.moveBack).toHaveBeenCalledOnce();
    expect(t.changed).toHaveBeenCalledOnce();
    t.watch.start(); t.frames(80);
    expect(t.moveBack).toHaveBeenCalledTimes(2);
  });

  it('starts afresh on a second signal and stops on request', () => {
    const t = setup();
    t.watch.start(); t.frames(50); t.watch.start(); t.frames(50);
    expect(t.running()).toBe(true);
    t.watch.stop();
    expect(t.running()).toBe(false);
  });
});
