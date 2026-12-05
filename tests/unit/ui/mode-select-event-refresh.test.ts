import { afterEach, describe, expect, it, vi } from 'vitest';
import { playScreen, SIGNED_IN, type Node } from './play-screen-dom';

// The real banner needs a browser DOM; the play screen only places it.
vi.mock('../../../src/ui/components/weekly-event-entry', () => ({
  mountWeeklyEventEntry: (container: Node) => {
    const el = (document as unknown as { createElement(tag: string): Node }).createElement('section');
    container.prepend(el);
    return { el, render() {}, open() {}, close() {}, dispose() {} };
  },
  eventRemaining: () => '',
}));

afterEach(() => { vi.unstubAllGlobals(); });

/** The play screen with a weekly-event clock the test moves, and the render count after the mount. */
function screenAt(start: number) {
  let now = start;
  const screen = playScreen(SIGNED_IN, { weeklyEvent: true, eventNow: () => now });
  screen.deviceEnv.mockClear();
  return { ...screen, advance(ms: number) { now += ms; }, renders: () => screen.deviceEnv.mock.calls.length };
}

/** A Wednesday minute boundary: no weekend bonus, so the screen renders without its notice. */
const MINUTE = Date.UTC(2026, 10, 18, 12, 0);

describe('mode select: weekly-event minute refresh (#1953)', () => {
  it('re-renders once per new minute while the play screen is shown', () => {
    const s = screenAt(MINUTE - 1_500);
    s.doc.tick();
    expect(s.renders()).toBe(1);
    s.advance(1_000); s.doc.tick();
    expect(s.renders()).toBe(1);
    s.advance(1_000); s.doc.tick();   // a new minute
    expect(s.renders()).toBe(2);
  });

  it('does not tick while another screen is shown', () => {
    const s = screenAt(MINUTE);
    s.router.show('m-online-status');
    s.advance(60_000); s.doc.tick();
    expect(s.renders()).toBe(0);
  });

  it('skips without a weekly-event clock', () => {
    const screen = playScreen(SIGNED_IN);
    screen.deviceEnv.mockClear();
    screen.doc.tick();
    expect(screen.deviceEnv).not.toHaveBeenCalled();
  });

  it('forces a refresh on return to a visible tab, even in the same minute', () => {
    const s = screenAt(MINUTE);
    s.doc.tick();
    expect(s.renders()).toBe(1);
    s.doc.setVisibility('hidden');
    expect(s.renders()).toBe(1);
    s.doc.setVisibility('visible');
    expect(s.renders()).toBe(2);
  });
});
