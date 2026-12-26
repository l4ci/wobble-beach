import { WATCH_VIEW_DEF } from '../../ui/screens/defs';
import { connectWatch, readWatchList } from '../../net/watch';
import type { LiveWatchUi } from '../../ui/contracts/live-watch';
import type { AppCore } from '../core';
import { createLiveWatch, watchUrls } from '../live-watch';
import { signalUrlFor } from '../online-service';
import type { MatchGroup } from './match';
import type { MenuGroup } from './menu';
import type { MenuScreens, ProfileScreens } from './screens';

interface LiveWatchInputs {
  core: AppCore;
  match: Pick<MatchGroup, 'debug'>;
  menu: Pick<MenuGroup, 'menu'>;
  menuScreens: Pick<MenuScreens, 'modeSelect'>;
  profileScreens: Pick<ProfileScreens, 'watchList' | 'watchView' | 'lazy'>;
  router(): { show(id: 'm-watch-view'): void };
}

/** Live matches of others (#2895). Every read is lazy: the screens mount later. */
export function buildLiveWatch(h: LiveWatchInputs): LiveWatchUi {
  const urls = watchUrls(h.match.debug.signalUrl || signalUrlFor(location));
  return createLiveWatch({
    session: h.core.host.S, now: () => performance.now(),
    // A match keeps the play screen as the last one shown, behind the closed menu.
    visible: () => !document.hidden && h.menu.menu.menuOpen(),
    fetchList: () => readWatchList(urls.list),
    connect: id => connectWatch(urls.socket, id),
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: id => { clearTimeout(id as ReturnType<typeof setTimeout>); },
    changed: () => {
      h.menuScreens.modeSelect.renderLive();
      if (!h.profileScreens.watchList.el.hidden) h.profileScreens.watchList.render();
    },
    showMatch: start => { h.profileScreens.lazy.when(WATCH_VIEW_DEF.id, () => { h.router().show('m-watch-view'); start(); h.profileScreens.watchView.render(); }); },
    showList: () => { h.profileScreens.watchList.open(); },
  });
}
