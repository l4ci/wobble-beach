import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveWatch } from '../../../src/app/wire/live-watch';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('loads an old list as soon as the browser says that the page shows again (#2895)', async () => {
  const page = Object.assign(new EventTarget(), { hidden: false });
  const fetched = vi.fn(async () => new Response(JSON.stringify({ running: 0, matches: [] })));
  vi.stubGlobal('document', page); vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('navigator', { onLine: true }); vi.stubGlobal('location', new URL('https://game.test/'));
  const live = buildLiveWatch({
    core: { host: { S: {} } }, match: { debug: {} }, menu: { menu: { menuOpen: () => true } },
    profileScreens: { replays: { el: { hidden: true } }, watchView: { el: { hidden: true } } },
  } as unknown as Parameters<typeof buildLiveWatch>[0]);
  const turn = (hidden: boolean) => { page.hidden = hidden; page.dispatchEvent(new Event('visibilitychange')); };
  live.want('list'); await vi.advanceTimersByTimeAsync(0);
  expect(fetched).toHaveBeenCalledTimes(1);
  turn(true); await vi.advanceTimersByTimeAsync(60_500);
  expect(fetched, 'not from a hidden page').toHaveBeenCalledTimes(1);
  // No time passes here, so the timer that looks once a second cannot be the reason.
  turn(false);
  expect(fetched).toHaveBeenCalledTimes(2);
  live.want(null);
});

it('shows the end and the return of the connection on Watch, and asks again (#3081)', async () => {
  const page = new EventTarget(), device = { onLine: true }, renderLive = vi.fn();
  const fetched = vi.fn(async () => new Response(JSON.stringify({ running: 0, matches: [] })));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false })); vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page)); vi.stubGlobal('navigator', device); vi.stubGlobal('location', new URL('https://game.test/'));
  const live = buildLiveWatch({
    core: { host: { S: {} } }, match: { debug: {} }, menu: { menu: { menuOpen: () => true } },
    profileScreens: { replays: { el: { hidden: false }, renderLive }, watchView: { el: { hidden: true } } },
  } as unknown as Parameters<typeof buildLiveWatch>[0]);
  live.want('list'); await vi.advanceTimersByTimeAsync(0);
  expect(live.list.state).toBe('ready');
  device.onLine = false; renderLive.mockClear(); page.dispatchEvent(new Event('offline'));
  expect(live.list.state).toBe('off'); expect(renderLive).toHaveBeenCalled(); expect(fetched).toHaveBeenCalledTimes(1);
  device.onLine = true; page.dispatchEvent(new Event('online')); await vi.advanceTimersByTimeAsync(0);
  expect(live.list.state).toBe('ready'); expect(fetched).toHaveBeenCalledTimes(2);
  live.want(null);
});

describe('a match whose code still loads when something else takes the screen (#2895)', () => {
  /** The two loads of the view, answered by hand. */
  function setup() {
    vi.stubGlobal('document', new EventTarget()); vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('navigator', { onLine: true }); vi.stubGlobal('location', new URL('https://game.test/'));
    const loads: (() => void)[] = [], show = vi.fn(), start = vi.fn();
    const live = buildLiveWatch({
      core: { host: { S: {} } }, match: { debug: {} }, router: () => ({ show }),
      profileScreens: { lazy: { when: (_: string, then: () => void) => { loads.push(then); } }, watchView: { el: { hidden: true }, render() {} },
        watchedMatch: { use: (then: (m: unknown) => void) => { loads.push(() => { then({ createWatchedMatch: () => ({ view: null, start, again() {}, close() {} }) }); }); } } },
    } as unknown as Parameters<typeof buildLiveWatch>[0]);
    return { live, show, start, next: () => { loads.shift()?.(); } };
  }
  it('opens once both loads are there', () => {
    const w = setup(); w.live.open('m1'); w.next(); w.next();
    expect(w.show).toHaveBeenCalledWith('m-watch-view'); expect(w.start).toHaveBeenCalledWith('m1');
  });
  it.each([['the bracket asks for Ready', 'cancel', 0], ['the bracket asks for Ready', 'cancel', 1], ['the own match starts', 'close', 0], ['the own match starts', 'close', 1]] as const)('stays closed when %s (%s after %i loads)', (_, way, after) => {
    const w = setup(); w.live.open('m1');
    for (let i = 0; i < after; i++) w.next();
    w.live[way](); w.next(); w.next();
    expect(w.show).not.toHaveBeenCalled(); expect(w.start).not.toHaveBeenCalled();
    w.live.open('m2'); w.next(); w.next(); expect(w.start).toHaveBeenCalledWith('m2');
  });
});
