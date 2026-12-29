import { screenMeta } from '../../config/screens';
import { visibleFeatures } from '../../profile/features';
import { REPLAYS_DEF, WATCH_VIEW_DEF } from '../../ui/screens/defs';
import { readWatchList } from '../../net/watch';
import type { AppCore } from '../core';
import { createLiveWatch, watchUrls, type LiveWatch } from '../live-watch';
import { signalUrlFor } from '../online-service';
import type { MatchGroup } from './match';
import type { MenuGroup } from './menu';
import type { ProfileScreens } from './screens';

interface LiveWatchInputs {
  core: AppCore;
  match: Pick<MatchGroup, 'debug' | 'navigation'>;
  menu: Pick<MenuGroup, 'menu'>;
  profileScreens: Pick<ProfileScreens, 'replays' | 'watchView' | 'watchedMatch' | 'lazy'>;
  router(): { show(id: 'm-watch-view' | 'm-step1'): void };
}

/** Live matches of others (#2895). Every read is lazy: the screens mount later. */
export function buildLiveWatch(h: LiveWatchInputs): LiveWatch {
  const urls = watchUrls(h.match.debug.signalUrl || signalUrlFor(location));
  const live = createLiveWatch({
    session: h.core.host.S, now: () => performance.now(),
    // A match keeps the last screen shown behind the closed menu.
    visible: () => !document.hidden && h.menu.menu.menuOpen(),
    online: () => navigator.onLine !== false,
    fetchList: pass => readWatchList(urls.list, pass),
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: id => { clearTimeout(id as ReturnType<typeof setTimeout>); },
    changed: () => {
      if (!h.profileScreens.replays.el.hidden) h.profileScreens.replays.renderLive();
      // The frame loop renders the view only while a match runs on it: a failure before that shows from here.
      if (!h.profileScreens.watchView.el.hidden) h.profileScreens.watchView.tick();
    },
    showMatch: (start, wanted) => { h.profileScreens.lazy.when(WATCH_VIEW_DEF.id, () => { if (wanted()) h.profileScreens.watchedMatch.use(m => { if (!wanted()) return; h.router().show('m-watch-view'); start((d, host) => m.createWatchedMatch(d, host, (id, pass) => m.connectWatch(urls.socket, id, pass))); h.profileScreens.watchView.render(); }); }); },
    showList: () => {
      // Purist hides Watch (#3081); a match opened from a friend or a bracket leads home there.
      const watch = visibleFeatures(h.core.host.S).replays;
      leaveWatched(h, () => { if (watch) h.profileScreens.replays.open('live'); else h.router().show('m-step1'); }, screenMeta(watch ? REPLAYS_DEF.id : 'm-step1').path);
    },
  });
  document.addEventListener('visibilitychange', () => { live.refresh(); });
  for (const change of ['online', 'offline']) addEventListener(change, () => { live.connection(); });
  return live;
}

interface LeaveInputs { match: Pick<MatchGroup, 'navigation'>; profileScreens: Pick<ProfileScreens, 'watchView'> }
/** Runs `open`. From a watched match the screen at `path` is the entry before that one, so no match that is over stays behind it. */
export function leaveWatched(h: LeaveInputs, open: () => void, path: string | undefined): void {
  if (h.profileScreens.watchView.el.hidden) open(); else h.match.navigation.back(open, path);
}
