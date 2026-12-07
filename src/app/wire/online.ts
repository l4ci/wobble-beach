import { createOnlineService, signalUrlFor } from '../online-service';
import { watchReach } from '../online-reach';
import { onlineMatch } from '../../game/online-match';
import { gameView } from '../game-view-load';
import { loadFailed } from '../load-failed';
import { saveFile } from '../download';
import * as G from '../../game/session';
import { selectWeeklyEvent } from '../../game/weekly-event';
import { clearMatchVariant } from '../../game/match-variant';
import { mathRng } from '../../sim/rng';
import { ICE_SERVERS } from '../../config/net';
import { toast } from '../../ui/components/toast';
import type { UiContext } from '../../ui/context';
import type { MatchGroup } from './match';
import type { InputGroup } from './input';
import type { MenuGroup } from './menu';
import type { MatchScreens, MenuScreens } from './screens';
import type { NavigationGroup, DestinationState } from '../navigation/wire';
import type { AppCore } from '../core';
import type { AccountGroup } from './account';

export interface OnlineGroup {
  online: { service: ReturnType<typeof createOnlineService> | null };
  onlineActions: UiContext['actions']['online'];
  /** The event clock (#1827): known server time, else device time. The weekend notice and the unticketed pay read it. */
  eventNow(): number;
}

interface OnlineInputs {
  core: AppCore;
  match: Pick<MatchGroup, 'debug' | 'deps' | 'seasons' | 'session' | 'lifecycle'>;
  input: Pick<InputGroup, 'settingsUi'>;
  menu: Pick<MenuGroup, 'menu'>;
  matchScreens: Pick<MatchScreens, 'showControlHint'>;
  menuScreens: Pick<MenuScreens, 'onlineStatus' | 'modeSelect'>;
  navigation: Pick<NavigationGroup, 'syncRoomAddress'>;
  destination: { dest: DestinationState };
  account: Pick<AccountGroup, 'matchTickets' | 'economy' | 'resultQueue' | 'identity' | 'rating'>;
}

/** Online area: the service is built on first use, because it needs `menu` and `controlHint`, which mount after the UI context. */
export function buildOnline(h: OnlineInputs): OnlineGroup {
  const online: OnlineGroup['online'] = { service: null };
  const eventNow = (): number => online.service?.eventNow() ?? Date.now();
  const onlineActions = createOnlineActions({ ...h, online, eventNow });
  return { online, onlineActions, eventNow };
}

function createOnlineService_(h: OnlineInputs): ReturnType<typeof createOnlineService> {
  const { S, app } = h.core.host;
  const { inviteToken, recordLinkJoin, secret, recordLocalDeparture } = h.core.profiles;
  const { debug, deps } = h.match;
  return createOnlineService({
    leaving: recordLocalDeparture,
    profileChannel: debug.profileChannel,
    app,
    iceServers: ICE_SERVERS,
    allowTurn: !debug.stunOnlyIce,
    rng: mathRng, seasons: h.match.seasons, now: () => performance.now(), wallNow: () => Date.now(),
    signalUrl: debug.signalUrl || signalUrlFor(location),
    ...(h.account.matchTickets ? { tickets: h.account.matchTickets } : {}),
    account: () => h.account.identity.view.session?.accountId ?? null,
    unsent: e => h.account.resultQueue?.enqueue(e),
    serverEconomy: id => h.account.economy?.view(id) ?? null,
    seatClosed: id => { void h.account.economy?.refresh(id); },
    rated: step => h.account.rating.handOver(step),
    build: debug.build, replay: deps.replay,
    openMatch: () => {
      h.match.lifecycle.started('online', 'new');   // once per handshake: a rematch opens a new match as well
      // Build-time gate as in installDebug: a production build drops the debug fixtures with this branch.
      if (__WB_DEBUG_HOOK__ || import.meta.env.DEV) {
        const fixture = debug.fixture();
        if (fixture === 'flight') { S.match.phase = 'play'; Object.assign(S.match.ball, { x: 350, y: 100, vx: 2, vy: -2 }); }
        if (fixture === 'set-break') {
          S.match.phase = 'play'; S.match.score = [G.effTarget(app) - 1, 0];
          Object.assign(S.match.ball, { x: 500, y: 599, vx: 0, vy: 5 });
        }
      }
      if (h.input.settingsUi.matchStarted()) return;
      h.menu.menu.closeMenu(); h.matchScreens.showControlHint(true); h.match.session.announce(); },
    changed: () => {
      if (!h.menuScreens.onlineStatus.el.hidden) h.menuScreens.onlineStatus.render();
      // Let an explicit lobby action publish its destination before automatic room/status replacement.
      queueMicrotask(() => queueMicrotask(() => { h.navigation.syncRoomAddress(); h.match.session.announce(); }));
    },
    download: saveFile,
    startBot: event => {
      if (event) selectWeeklyEvent(S, event, S.level);
      else { clearMatchVariant(S); S.mode = 'bot'; h.menu.menu.applyModeDefaults(); }
      h.match.session.startMatch();
    },   // nothing saved: a bot match for the wait, not a new default
    notify: text => toast(text),
    rematchStarted: () => secret('rematch'),
    invite: { token: inviteToken, guestId: () => S.profile?.id ?? null, record: recordLinkJoin },
  });
}

function createOnlineActions(h: OnlineInputs & Pick<OnlineGroup, 'online' | 'eventNow'>): UiContext['actions']['online'] {
  const svc = () => h.online.service ??= createOnlineService_(h);
  // Installed at start, not with the lazy service: the card must show an offline browser before any online attempt.
  const reach = watchReach(window, {
    set: r => onlineMatch(h.core.host.app).setReach(r),
    changed: () => { const modes = h.menuScreens.modeSelect; if (!modes.el.hidden) modes.render(); },
  });
  /**
   * An online match begins inside the handshake and cannot wait for code there: the game view (#2088) starts loading with
   * every search, which takes round trips to a second player. A start that still finds it missing fails through the
   * attempt's failure path (`startOnline` throws before any write).
   */
  const searching = <T>(run: () => T): T => { gameView.warm(); return run(); };
  /** The host's Start: waits for the code like a local start, and offers the retry notice when it did not arrive. */
  const hostStart = (repeated = false): void => {
    if (gameView.current()) { svc().start(); return; }
    gameView.load().then(() => svc().start(), () => loadFailed(() => hostStart(true), repeated));
  };
  return { retry: () => searching(() => svc().retry()), retryReach: () => reach.retry(), endPause: () => svc().endPause(), host: (r, playlist) => searching(() => svc().host(r, playlist)), join: (c, v) => { const viaLink = v || h.destination.dest.offeredRoom === c; h.destination.dest.offeredRoom = null; searching(() => svc().join(c, viaLink)); }, quick: playlist => searching(() => svc().quick(playlist)), ranked: () => searching(() => svc().ranked()), start: () => hostStart(), rematch: playlist => svc().rematch(playlist), playBotWhileWaiting: () => svc().playBotWhileWaiting(), leave: () => svc().leave(), currentEvent: () => svc().currentEvent(), eventNow: h.eventNow };
}
