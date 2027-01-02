import { createOnlineService, signalUrlFor } from '../online-service';
import { watchReach } from '../online-reach';
import { onlineMatch, onlineView } from '../../game/online-match';
import { t } from '../../i18n';
import type { OnlineView } from '../../config/online-view';
import type { ScreenRouter } from '../../ui/router';
import { onlineCode } from '../game-view-load';
import { createCodeLoader } from '../../ui/late-code';
import { loadPlaytestCode } from '../playtest-load';
import { loadTeamCode } from '../team-load';
import type { AppReturns } from '../online/return-app';
import type { CupReturn } from '../online/return';
import { localStorageKv } from '../../storage/local-storage-repository';
import { KEYS } from '../../storage/keys';
import { saveFile } from '../download';
import * as G from '../../game/session';
import { selectWeeklyEvent } from '../../game/weekly-event';
import { clearMatchVariant } from '../../game/match-variant';
import { mathRng } from '../../sim/rng';
import { FRIENDS_CAN_WATCH } from '../../config/net';
import { toast } from '../../ui/components/toast';
import type { UiContext } from '../../ui/context';
import type { MatchGroup } from './match';
import type { InputGroup } from './input';
import type { MenuGroup } from './menu';
import type { MatchScreens, MenuScreens, ProfileScreens } from './screens';
import { pendingAllSkinParts } from '../skin-parts';
import { RANKED_DEF } from '../../ui/screens/defs';
import type { NavigationGroup } from '../navigation/wire';
import { roomCallsHost, type Destinations } from '../navigation/destinations';
import type { AppCore } from '../core';
import type { WatchLook } from '@wobble/shared/protocol';
import type { AccountGroup } from './account';
import { loadTeamRoom } from '../../ui/screens/online-status';

/** The way back into an online match whose page was closed (#2964). Its code loads with the match code, or at the start when a match is stored. */
export interface ReturnLoader { readonly at: AppReturns | null; load(): Promise<void>; stored(): string | null }

export interface OnlineGroup {
  online: { service: ReturnType<typeof createOnlineService> | null };
  onlineActions: UiContext['actions']['online'] & { challenge: NonNullable<UiContext['actions']['online']['challenge']>; resumeRoom: ReturnType<typeof createOnlineService>['resumeRoom'] };
  returns: ReturnLoader;
  /** How this player looks to others: a tournament between devices shows it (#2892). */
  look(): WatchLook;
  /** The event clock (#1827): known server time, else device time. The weekend notice and the unticketed pay read it. */
  eventNow(): number;
}

export interface OnlineInputs {
  /** A match of this player ends watching another one (#2895). */
  live: { close(): void };
  /** The tournament between devices, which is built after this area. */
  cup(): CupReturn;
  core: AppCore;
  match: Pick<MatchGroup, 'navigation' | 'debug' | 'deps' | 'seasonCalendar' | 'session' | 'lifecycle' | 'tickets'>;
  input: Pick<InputGroup, 'settingsUi' | 'inputApi'>;
  menu: Pick<MenuGroup, 'menu'>;
  matchScreens: Pick<MatchScreens, 'showControlHint' | 'onlineEnd'>;
  menuScreens: Pick<MenuScreens, 'onlineStatus' | 'modeSelect' | 'mainMenu'>;
  profileScreens: Pick<ProfileScreens, 'lazy' | 'leaderboardScreen' | 'rankedChoice' | 'cupScreen' | 'bonusRunScreen'>;
  navigation: Pick<NavigationGroup, 'syncRoomAddress'>;
  destination: { dest: Destinations };
  /** Built after this area. */
  router(): Pick<ScreenRouter, 'visible'>;
  account: Pick<AccountGroup, 'matchTickets' | 'economy' | 'resultQueue' | 'identity' | 'account' | 'rating' | 'rankedMode' | 'board' | 'presence'>;
}

/** Play Ranked in the leaderboard's bar follows the search and the reach of the server, as the Ranked tile does (#2882). */
const renderLeaderboard = (h: Pick<OnlineInputs, 'profileScreens'>): void => { const board = h.profileScreens.leaderboardScreen; if (!board.el.hidden) board.render(); };

/** Online area: the service is built on first use, because it needs `menu` and `controlHint`, which mount after the UI context. */
export function buildOnline(h: OnlineInputs): OnlineGroup {
  const online: OnlineGroup['online'] = { service: null };
  const eventNow = (): number => online.service?.eventNow() ?? Date.now();
  const appReturns = createCodeLoader(() => import('../online/return-app'), { setup: m => m.createAppReturns(h, service) });
  const returns: ReturnLoader = {
    get at() { return appReturns.current(); }, stored: () => { try { return localStorageKv().get(KEYS.onlineReturn); } catch { return null; } },
    // A failed fetch settles it: without this code a match runs as before, only a closed page has no way back.
    load: () => appReturns.use(),
  };
  const service = () => online.service ??= createOnlineService_({ ...h, returns });
  const onlineActions = createOnlineActions({ ...h, service, online, eventNow });
  return { online, onlineActions, returns, look: () => service().look(), eventNow };
}

function createOnlineService_(h: OnlineInputs & Pick<OnlineGroup, 'returns'>): ReturnType<typeof createOnlineService> {
  const { S, app } = h.core.host;
  const { inviteToken, recordLinkJoin, secret, recordLocalDeparture } = h.core.profiles;
  const { debug, deps } = h.match;
  /** The connection's phase at the last change. */
  let phase: OnlineView['conn']['phase'] = 'idle';
  return createOnlineService({
    leaving: recordLocalDeparture,
    profileChannel: debug.profileChannel, forceWatch: debug.watch, claimSeat: key => h.account.presence.watchSeat(key),
    app,
    matchCode: () => Promise.all([onlineCode.load(), h.matchScreens.onlineEnd.load(), h.returns.load()]), returns: () => h.returns.at,
    playtestCode: () => loadPlaytestCode(h.input.inputApi, S), teamCode: () => Promise.all([loadTeamCode(h.input.inputApi, S), loadTeamRoom()]),
    allowTurn: !debug.stunOnlyIce,
    rng: mathRng, seasons: h.match.seasonCalendar.local, now: () => performance.now(), wallNow: () => Date.now(),
    skinParts: pendingAllSkinParts,
    signalUrl: debug.signalUrl || signalUrlFor(location),
    ...(h.account.matchTickets ? { tickets: h.account.matchTickets } : {}),
    account: () => h.account.identity.view.session?.accountId ?? null,
    // A read that is not done or failed is not the same as nobody: a player who hides the status must not be listed.
    watchedAccount: () => { const { view } = h.account.identity; return view.session?.accountId ?? (view.enabled && (!h.account.account.ready || h.account.identity.sessionRead().failed) ? undefined : null); },
    ...(FRIENDS_CAN_WATCH ? { spectators: () => (S.noSpectators ? 'none' as const : 'friends' as const) } : {}),
    unsent: e => h.account.resultQueue?.enqueue(e),
    ticketPlayed: t => h.match.tickets.onlinePlayed(t),
    serverEconomy: id => h.account.economy?.view(id) ?? null,
    publicIdOf: id => h.account.board.publicIdOf(id),
    seatClosed: id => h.account.economy?.settled(id),
    rated: (step, mode) => h.account.rating.handOver(step, mode),
    chooseRanked: end => {
      if (h.menuScreens.onlineStatus.el.hidden) return false;
      end();
      // The board takes the place of the search in the history: Back must not lead to a search that has ended.
      h.profileScreens.lazy.when(RANKED_DEF.id, () => { h.profileScreens.rankedChoice.open(); h.match.navigation.changed(true); });
      return true;
    },
    rankedStarted: mode => h.account.rankedMode.played(mode),
    build: debug.build, replay: deps.replay,
    openMatch: resumed => {
      h.live.close();
      h.match.lifecycle.started('online', resumed ? 'resume' : 'new');   // once per handshake: a rematch opens a new match as well
      if (resumed) G.pickSetDaytime(app);
      // Build-time gate as in installDebug: a production build drops the debug fixtures with this branch.
      if (__WB_DEBUG_HOOK__ || import.meta.env.DEV) {
        const fixture = debug.fixture();
        if (fixture === 'flight') { S.match.phase = 'play'; Object.assign(S.match.ball, { x: 350, y: 100, vx: 2, vy: -2 }); }
        if (fixture === 'set-break') {
          S.match.phase = 'play'; S.match.score = [G.effTarget(app) - 1, 0];
          Object.assign(S.match.ball, { x: 500, y: 599, vx: 0, vy: 5 });
        }
      }
      h.profileScreens.bonusRunScreen.interrupted();
      if (h.input.settingsUi.matchStarted()) return;
      h.menu.menu.closeMenu(); h.menu.menu.refreshHelp(); h.matchScreens.showControlHint(true); h.match.session.announce(); },
    changed: () => {
      const conn = onlineView(S).conn, calls = roomCallsHost(phase, conn, h.router().visible());
      phase = conn.phase;
      if (calls) { h.menu.menu.showContainer(); h.menuScreens.onlineStatus.open('resume'); toast(t('online.status.joined')); }
      if (!h.menuScreens.onlineStatus.el.hidden) h.menuScreens.onlineStatus.render();
      renderLeaderboard(h);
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

function createOnlineActions(h: OnlineInputs & Pick<OnlineGroup, 'online' | 'eventNow'> & { service(): ReturnType<typeof createOnlineService> }): OnlineGroup['onlineActions'] {
  const svc = h.service;
  // Installed at start, not with the lazy service: the card must show an offline browser before any online attempt.
  const reach = watchReach(window, {
    set: r => onlineMatch(h.core.host.app).setReach(r),
    changed: () => { const modes = h.menuScreens.modeSelect; if (!modes.el.hidden) modes.render(); renderLeaderboard(h); },
  });
  return { retry: () => svc().retry(), retryReach: () => reach.retry(), endPause: () => svc().endPause(), host: (r, playlist) => svc().host(r, playlist), hostTeam: () => svc().hostTeam(), join: (c, v) => { const { dest } = h.destination; const viaLink = v || dest.view.offeredRoom === c; dest.dispatch({ kind: 'offer-dropped' }); svc().join(c, viaLink); }, challenge: room => svc().challenge(room), resumeRoom: room => svc().resumeRoom(room), quick: (playlist, playtest) => svc().quick(playlist, playtest), ranked: mode => svc().ranked(mode), start: () => svc().start(), lineUp: change => svc().lineUp(change), rematch: playlist => { h.match.session.noteOnlinePlaytest(false); svc().rematch(playlist); }, playBotWhileWaiting: () => svc().playBotWhileWaiting(), leave: () => { h.match.session.noteOnlinePlaytest(true); svc().leave(); }, giveUp: () => svc().giveUp(), currentEvent: () => svc().currentEvent(), eventNow: h.eventNow };
}
