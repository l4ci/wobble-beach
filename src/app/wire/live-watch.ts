import { screenMeta } from '../../config/screens';
import { WATCH_LIST_DEF, WATCH_VIEW_DEF } from '../../ui/screens/defs';
import { connectWatch, readWatchList } from '../../net/watch';
import type { AppCore } from '../core';
import { createLiveWatch, watchUrls, type LiveWatch } from '../live-watch';
import { signalUrlFor } from '../online-service';
import type { MatchGroup } from './match';
import type { MenuGroup } from './menu';
import type { MenuScreens, ProfileScreens } from './screens';

interface LiveWatchInputs {
  core: AppCore;
  match: Pick<MatchGroup, 'debug' | 'navigation'>;
  menu: Pick<MenuGroup, 'menu'>;
  menuScreens: Pick<MenuScreens, 'modeSelect'>;
  profileScreens: Pick<ProfileScreens, 'watchList' | 'watchView' | 'watchedMatch' | 'lazy'>;
  router(): { show(id: 'm-watch-view'): void };
}

/** Live matches of others (#2895). Every read is lazy: the screens mount later. */
export function buildLiveWatch(h: LiveWatchInputs): LiveWatch {
  const urls = watchUrls(h.match.debug.signalUrl || signalUrlFor(location));
  const live = createLiveWatch({
    session: h.core.host.S, now: () => performance.now(),
    // A match keeps the play screen as the last one shown, behind the closed menu.
    visible: () => !document.hidden && h.menu.menu.menuOpen(),
    fetchList: pass => readWatchList(urls.list, pass),
    connect: (id, pass) => connectWatch(urls.socket, id, pass),
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: id => { clearTimeout(id as ReturnType<typeof setTimeout>); },
    changed: () => {
      h.menuScreens.modeSelect.renderLive();
      if (!h.profileScreens.watchList.el.hidden) h.profileScreens.watchList.render();
      // The frame loop renders the view only while a match runs on it: a failure before that shows from here.
      if (!h.profileScreens.watchView.el.hidden) h.profileScreens.watchView.tick();
    },
    showMatch: (start, wanted) => { h.profileScreens.lazy.when(WATCH_VIEW_DEF.id, () => { if (wanted()) h.profileScreens.watchedMatch.use(m => { if (!wanted()) return; h.router().show('m-watch-view'); start(m.createWatchedMatch); h.profileScreens.watchView.render(); }); }); },
    showList: () => { leaveWatched(h, () => { h.profileScreens.watchList.open(); }, screenMeta(WATCH_LIST_DEF.id).path); },
  });
  document.addEventListener('visibilitychange', () => { live.refresh(); });
  return live;
}

interface LeaveInputs { match: Pick<MatchGroup, 'navigation'>; profileScreens: Pick<ProfileScreens, 'watchView'> }
/** Runs `open`. From a watched match the screen at `path` is the entry before that one, so no match that is over stays behind it. */
export function leaveWatched(h: LeaveInputs, open: () => void, path: string | undefined): void {
  if (h.profileScreens.watchView.el.hidden) open(); else h.match.navigation.back(open, path);
}
