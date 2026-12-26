import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildLiveWatch } from '../../../src/app/wire/live-watch';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('loads an old list as soon as the browser says that the page shows again (#2895)', async () => {
  const page = Object.assign(new EventTarget(), { hidden: false });
  const fetched = vi.fn(async () => new Response(JSON.stringify({ running: 0, matches: [] })));
  vi.stubGlobal('document', page); vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('location', new URL('https://game.test/'));
  const live = buildLiveWatch({
    core: { host: { S: {} } }, match: { debug: {} }, menu: { menu: { menuOpen: () => true } }, menuScreens: { modeSelect: { renderLive: () => {} } },
    profileScreens: { watchList: { el: { hidden: true } }, watchView: { el: { hidden: true } } },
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
