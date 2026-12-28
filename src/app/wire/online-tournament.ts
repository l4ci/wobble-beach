import { ROUTES, decodeChallengeRules, encodeChallengeRules, readTourRooms, type TourRoomRow } from '@wobble/shared/protocol';
import { countedOnlineResult } from '../../config/online-result';
import { inMatch } from '../../game/in-match';
import { onlineMatchLog, onlineSeed } from '../../game/online-log';
import { onlineView } from '../../game/online-match';
import type { AppState } from '../../game/state';
import { t } from '../../i18n';
import { connectTournament } from '../../net/tournament-room';
import { encodeInputBody } from '../../storage/input-body';
import { toast } from '../../ui/components/toast';
import type { CupUi, CupView } from '../../ui/contracts/online-tournament';
import { CUP_DEF } from '../../ui/screens/defs';
import { createAccountRequests, type AccountRequests } from '../account-request';
import type { AppCore } from '../core';
import { matchScoreOf } from '../match-overview';
import { signalUrlFor } from '../online-service';
import { createOnlineTournament, type CupLog, type CupPlay, type OnlineTournament } from '../online-tournament';
import { createTournamentList, type TournamentList } from '../tournament-list';
import { createWakeLock } from '../wake-lock';
import type { LiveWatch } from '../live-watch';
import type { AccountGroup } from './account';
import { leaveWatched } from './live-watch';
import type { MatchGroup } from './match';
import type { MenuGroup } from './menu';
import type { OnlineGroup } from './online';
import type { ProfileScreens } from './screens';

export interface CupInputs {
  core: AppCore;
  account: Pick<AccountGroup, 'board' | 'economy' | 'friends' | 'identity'>;
  match: Pick<MatchGroup, 'debug' | 'navigation' | 'session'>;
  menu: Pick<MenuGroup, 'menu'>;
  live: Pick<LiveWatch, 'open' | 'cancel'>;
  online(): Pick<OnlineGroup, 'onlineActions' | 'look' | 'returns'>;
  profileScreens: Pick<ProfileScreens, 'cupScreen' | 'lazy' | 'watchView'>;
  router(): { show(id: 'm-cup'): void; visible(): string | null };
}

/** What this page's online match means for the bracket. */
export function cupPlay(app: AppState): CupPlay {
  const s = app.session, o = onlineView(s), { match } = s;
  const now = { score: [match.score[0], match.score[1]] as [number, number], sets: [match.sets[0], match.sets[1]] as [number, number] };
  if (o.phase === 'ended') {
    const court = match.phase === 'over' ? matchScoreOf(s).result.winner : null, { reason, winner } = countedOnlineResult(o, court);
    const own = o.side as 0 | 1, other = own === 0 ? 1 : 0;
    // Who left or gave up is known, also where an ordinary match would not count.
    const stays = winner ?? (reason === 'left' || reason === 'peerGaveUp' ? own : reason === 'gaveUp' ? other : null);
    const sum = reason === 'over' ? (onlineMatchLog(app)?.end.checksum ?? 0) >>> 0 : 0;
    return { ...now, phase: 'ended', result: stays === null ? { end: 'none', winner: null, sum: 0 } : { end: reason === 'over' ? 'over' : 'left', winner: stays, sum } };
  }
  if (o.phase !== 'idle' || ['waiting', 'connecting', 'found'].includes(o.conn.phase)) return { ...now, phase: 'busy', seed: onlineSeed(app) };
  return { ...now, phase: o.conn.phase === 'failed' ? 'failed' : 'idle' };
}
export function cupLog(app: AppState): CupLog | null {
  const log = onlineMatchLog(app);
  return log && { seed: log.seed, length: log.frames.length, sum: log.end.checksum >>> 0, body: encodeInputBody(log.frames) };
}

/** A pass for the tournament socket: with the account or the device when there is one, else as a guest. */
export async function cupPass(requests: Pick<AccountRequests, 'send'>): Promise<string | null> {
  let reply = await requests.send(ROUTES.tournamentPass, { auth: { session: 'if-held', device: 'if-held' } });
  if (reply.kind === 'unauthorized') reply = await requests.send(ROUTES.tournamentPass, { auth: 'public' });
  const pass = reply.kind === 'ok' ? (reply.body as { pass?: unknown } | null | undefined)?.pass : null;
  return typeof pass === 'string' ? pass : null;
}

/** The rooms the player of this device may see: with the session when there is one, else as a guest. Null: no list, as from a server without it. */
export async function cupRooms(requests: Pick<AccountRequests, 'send'>): Promise<TourRoomRow[] | null> {
  let reply = await requests.send(ROUTES.tournamentRooms, { auth: { session: 'if-held', device: 'none' } });
  if (reply.kind === 'unauthorized') reply = await requests.send(ROUTES.tournamentRooms, { auth: 'public' });
  return reply.kind === 'ok' ? readTourRooms(reply.body) : null;
}

/** The room whose address shows; none over the list and the form. */
export const cupAddress = (v: Pick<CupView, 'page' | 'token'> | undefined): string | null => (v?.page === 'room' ? v.token : null);
/** The X leads to the list: from the form and from a room that did not start. */
export const cupInside = (v: Pick<CupView, 'page' | 'phase'> | undefined): boolean => v !== undefined && v.page !== 'list' && v.phase !== 'running' && v.phase !== 'over';

/** The place this tab holds. One tournament at a time, so one entry; the session storage keeps it over a reload and never hands it to another tab. */
const KEY = 'wb.cup';
export function cupSeats(store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const read = (): { room: string; seat: string } | null => {
    try { const v = JSON.parse(store.getItem(KEY) ?? 'null') as { room?: unknown; seat?: unknown } | null; return typeof v?.room === 'string' && typeof v.seat === 'string' ? { room: v.room, seat: v.seat } : null; } catch { return null; }
  };
  return {
    room: () => read()?.room ?? null,
    get: (room: string) => { const v = read(); return v?.room === room ? v.seat : null; },
    set: (room: string, seat: string | null) => {
      try { if (seat !== null) store.setItem(KEY, JSON.stringify({ room, seat })); else if (read()?.room === room) store.removeItem(KEY); } catch { /* storage closed: a reload then loses the place */ }
    },
  };
}

/** Tournaments between devices (#2892). Every read is lazy: the screens and the online service come later. */
export function buildOnlineTournament(h: CupInputs): OnlineTournament & Pick<CupUi, 'list' | 'refresh'> & { resume(): void } {
  const { app } = h.core.host;
  const base = (h.match.debug.signalUrl || signalUrlFor(location)).replace(/\/signal$/, '');
  const requests = createAccountRequests({
    origin: base.replace(/^ws/, 'http'), fetch: (input, init) => fetch(input, init), build: h.match.debug.build(),
    identity: () => h.account.identity.view.session, deviceToken: () => h.core.host.accountCloud?.deviceSecret() ?? null,
  });
  const seats = cupSeats(sessionStorage), awake = createWakeLock(document, navigator.wakeLock);
  const screen = () => h.profileScreens.cupScreen;
  const onScreen = (): boolean => h.router().visible() === CUP_DEF.id;
  const list: TournamentList = createTournamentList({
    now: () => performance.now(), visible: () => !document.hidden, account: () => h.account.identity.view.session?.accountId ?? null,
    published: () => h.account.board.published() || (h.account.board.view().status === 'ready' ? false : null),
    statusShown: () => { const { reply } = h.account.friends.view(); return reply ? reply.showStatus !== false : null; },
    // The form names friends only once their list was read.
    read: () => { h.account.friends.poll(); return cupRooms(requests); }, decodeRules: decodeChallengeRules, changed: () => { if (list.view().state === 'ready') cup.answered(); if (onScreen()) screen().render(); },
  });
  /** The address of the room at the last change. */
  let addressed: string | null = null;
  const open = (): void => { h.menu.menu.showContainer(); h.router().show('m-cup'); screen().render(); };
  /** The bracket on screen; from a match that this player watches it is the entry before that one. */
  const show = (): void => {
    const { token } = cup.view();
    h.live.cancel();
    h.profileScreens.lazy.when(CUP_DEF.id, () => { leaveWatched(h, open, `/t/${token}`); });
  };
  const cup = createOnlineTournament({
    now: () => performance.now(),
    later: (run, ms) => setTimeout(run, ms), cancel: timer => { clearTimeout(timer as ReturnType<typeof setTimeout>); },
    pass: () => cupPass(requests),
    connect: () => connectTournament(`${base}/tournament`),
    look: () => h.online().look(),
    seats, encodeRules: encodeChallengeRules, decodeRules: decodeChallengeRules, mayOpen: () => list.view().canOpen,
    match: {
      taken: () => inMatch(app),
      play: ({ rules, pays, ...room }) => { h.live.cancel(); h.online().onlineActions.challenge({ ...room, bracket: pays ? 'paid' : 'unpaid', rules: { ...rules, mode: 'online' } }); },
      state: () => cupPlay(app), log: () => cupLog(app),
      quit: () => { h.online().onlineActions.leave(); h.match.session.toMainMenu(); },
    },
    watch: (id, pass) => { h.live.open(id, { pass, back: show, full: () => { screen().noPlace(); show(); } }); },
    paid: () => { const id = app.session.profile?.id; if (id) void h.account.economy?.refresh(id); },
    changed: () => {
      awake.want(cup.view().phase === 'running');
      // A room opened from the list or the form is a step of its own, so the browser's Back leads to the list as well. Later changes keep the entry.
      const at = cupAddress(cup.view()), entered = addressed === null && at !== null;
      addressed = at;
      if (!onScreen()) return;
      screen().render();
      h.match.navigation.changed(!entered);
    },
    show: () => {
      if (inMatch(app)) { toast(t('cup.waits')); return; }
      show();
    },
  });
  document.addEventListener('visibilitychange', () => { cup.visible(!document.hidden); awake.want(cup.view().phase === 'running'); });
  addEventListener('online', () => { cup.visible(true); });
  const { leave } = cup;
  return Object.assign(cup, { list: list.view, refresh: list.refresh, leave: () => {
    const { phase, token } = cup.view();
    leave();   // also clears a screen whose place is gone, moved or not reached: nobody gave anything up then
    if (token && (phase === 'room' || phase === 'running')) h.online().returns.at?.cupLeft(token);
  }, resume: () => { const room = seats.room(); if (room) cup.join(room); } });
}
