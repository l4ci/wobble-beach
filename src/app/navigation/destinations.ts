import { FORMER_ACHIEVEMENTS_PATH, screenMeta, sessionGatedPath } from '../../config/screens';
import { NEWS, newestFirst } from '../../data/news';
import { isLive } from '../../game/match-rules';
import { isMatchPresent } from '../../sim/phase-class';
import { roomFromSearch } from '../../ui/screens/online-status';
import { roomCodeForAddress } from '../room-url';
import { splitReplayLink } from '../account-service';
import type { takeAccountLinks } from '../account-service';
import type { OnlineView } from '../../config/online-view';
import type { LeaderboardFrom, ProfileFrom } from '../../ui/context';
import type { OwnProfileFrom } from '../../ui/screens/own-profile';
import type { ReplayDoc } from '../../storage/replay-codec';
import type { TextKey } from '../../i18n';
import type { NavigationSource } from './url-navigation';

/**
 * Link intake and Back as a pure step: `stepDestination(state, event, facts)` returns the next state, whether the URL
 * navigation proceeds, and the effects to run, in list order. It reads no `location`, `history` or DOM; the adapter in
 * `wire.ts` reads the facts once per event and interprets the effects. Credentials pass through as data only: a
 * pending destination keeps the scrubbed address, and the tokens go out once in `receive-links`.
 */
export type AccountLinks = ReturnType<typeof takeAccountLinks>;
export type PendingDestination = { url: string; source: NavigationSource; returnToOrigin?: boolean };

/** Link and navigation state; written only by `stepDestination`. */
export interface DestinationState {
  readonly pendingDestination: PendingDestination | null;
  readonly offeredRoom: string | null;
  /** A first-load address the session decides (`ScreenMeta.session`), held until the account is known. */
  readonly pendingSession: string | null;
  /** No intake has passed the session check and the player has not acted: only this first-load address may be held. */
  readonly firstLoad: boolean;
  readonly discardRoomOnBack: boolean;
  readonly pendingSharedReplay: ReplayDoc | null;
  readonly resumedSource: NavigationSource | null;
  readonly initialLinks: AccountLinks;
}

type Conn = Pick<OnlineView['conn'], 'phase' | 'code' | 'quick'>;

/** What opened the playtest: the PLAY panel (#3084), a news post by its id (#3082), or null when no history tells. */
export type PlaytestFrom = 'panel' | (string & {}) | null;

/** What the step may not know on its own, read once per event by the adapter. */
export interface NavFacts {
  /** The current address. */
  href: string;
  hasProfile: boolean;
  accountEnabled: boolean;
  accountReady: boolean;
  /** The last session read got no answer (#2520): who plays is unknown until a later read answers. */
  sessionUnknown: boolean;
  conn: Conn;
  /** The match that connects belongs to a tournament between devices (#2892): the player may look around until it starts. */
  bracketMatch?: boolean;
  /** A room of such a tournament before its start, or the form of a new one: the X leads to the list (`#/t`). */
  cupInside?: boolean;
  runnerLive: boolean;
  visible: string | null;
  /** The route the visible screen writes (`routes.route()`). */
  route: string;
  matchPhase: string;
  attract: boolean;
  mode: string;
  settingsTarget: boolean;
  from: { ownProfile: OwnProfileFrom; profile: ProfileFrom; leaderboard: LeaderboardFrom; playtest: PlaytestFrom };
  /** A replay token captured at boot still waits to open. */
  initialReplay: boolean;
}

export type NavEvent =
  /** `url` is the address after the adapter consumed the account tokens; `links` are those tokens. */
  | { kind: 'intake'; url: string; source: NavigationSource; links: AccountLinks }
  | { kind: 'apply'; url: string; source: NavigationSource }
  | { kind: 'back'; button: string }
  | { kind: 'close-profile' }
  | { kind: 'profile-ready' }
  /** `failed`: the account start threw; the held entry resolves unless a session retry is still pending. */
  | { kind: 'account-ready'; failed?: boolean }
  | { kind: 'shared-replay'; doc: ReplayDoc };
/** Events that change state only from what they carry. */
export type QuietEvent =
  | { kind: 'user-acted' }
  | { kind: 'offer-dropped' }
  | { kind: 'leave-declined' }
  | { kind: 'leave-accepted' }
  | { kind: 'back-fallback' };

export type NavEffect =
  | { do: 'route'; url: string; source: NavigationSource }
  | { do: 'replace-address'; url: string }
  | { do: 'clear-room-address' }
  | { do: 'resume' }
  | { do: 'intake' }
  | { do: 'cancel-leave' }
  | { do: 'hold-replay-links' }
  | { do: 'cancel-replay-links' }
  | { do: 'open-replay-link'; from: 'initial' | 'address' }
  | { do: 'hold-cloud' }
  | { do: 'receive-links'; links: AccountLinks }
  | { do: 'show-settings' }
  | { do: 'show-account' }
  | { do: 'join-room'; code: string }
  | { do: 'leave-room' }
  | { do: 'drop-online-service' }
  | { do: 'main-menu' }
  | { do: 'open-replay'; doc: ReplayDoc }
  | { do: 'fill-room-code'; code: string }
  | { do: 'notice'; key: TextKey }
  | { do: 'drop-first-match' }
  | { do: 'show-start' }
  | { do: 'leave-profile' }
  | { do: 'show-onboarding' }
  | { do: 'settings-back' }
  | { do: 'close-profile' }
  | { do: 'history-back'; parent?: string; fallback: 'close-profile' | 'click' }
  | { do: 'forget-offer' };

export interface DestinationStep { state: DestinationState; proceed: boolean; effects: NavEffect[] }

export function initDestinations(initialLinks: AccountLinks): DestinationState {
  return { pendingDestination: null, offeredRoom: null, pendingSession: null, firstLoad: true, discardRoomOnBack: false, pendingSharedReplay: null, resumedSource: null, initialLinks };
}

/** The shared-replay viewer's address over the current one. */
export function replayViewerUrl(href: string): URL {
  const url = new URL(href); url.hash = '/replays/view'; return url;
}

/** The room the address shows while no connection names one: the deferred link's room, else the offered one. */
export function addressRoom(s: DestinationState): string | null {
  return s.pendingDestination ? roomFromSearch(new URL(s.pendingDestination.url).search) : s.offeredRoom;
}

const NO_LINKS: AccountLinks = { login: null, deletion: null, hint: null };
const KEEPS_ROOM = ['/settings', '/account', '/profile/account', '/play/online/status', '/quests', FORMER_ACHIEVEMENTS_PATH];
/** Edit on My profile (#2325 T4) closes back to it. */
const OWN_CARD = screenMeta('m-me').path;

/** The address names the live code room: not idle, not failed, not a quick seat. */
function isSameRoom(code: string | null, conn: Conn): boolean {
  return !!code && code === conn.code && conn.phase !== 'idle' && conn.phase !== 'failed' && !conn.quick;
}

/** Quests was an in-place sheet without a history entry (#2307): the step back to the home or pause list that opened it is no departure either. */
const backFromQuests = (from: string | null, path: string): boolean => from === 'm-quests-screen' && (!path || path.endsWith('/pause'));

/** Navigating away from a pre-match room closes its connection; Settings, Account, Quests and the room's own pages keep it. */
function leavesRoomOnNavigation(f: NavFacts, path: string, sameRoom: boolean): boolean {
  // The friends list of a code room leads to the friends screen to find a friend, and a name there to its profile (#3248).
  if ((path === screenMeta('m-friends').path || path.startsWith('/p/')) && !f.conn.quick) return false;
  return f.conn.phase !== 'idle' && !f.bracketMatch && !f.runnerLive && !KEEPS_ROOM.includes(path) && !(sameRoom && (path === '/play/online' || !path)) && !backFromQuests(f.visible, path);
}

/** Screens that a code room stays open behind (#3248). */
const OVER_ROOM: readonly (string | null)[] = ['m-friends', 'm-player', 'm-settings'];
/** Somebody just joined the room of a host who looks elsewhere: back to the board, where a team match is started. A host who comes back into a running match is not called. */
export const roomCallsHost = (before: Conn['phase'], { conn, phase }: { conn: Conn & Pick<OnlineView['conn'], 'role'>; phase: OnlineView['phase'] }, visible: string | null): boolean =>
  !isLive(phase) && before !== 'found' && conn.phase === 'found' && conn.role === 'host' && !conn.quick && OVER_ROOM.includes(visible);

/** Where the X of the profile editor and of the Account window goes, in rule order: a deferred link destination, onboarding, Settings (a Settings target or a live match), else the opener. */
function profileCloseTarget(s: DestinationState, f: NavFacts): 'destination' | 'onboarding' | 'settings' | 'opener' {
  if (s.pendingDestination) return 'destination';
  if (!f.hasProfile) return 'onboarding';
  return f.settingsTarget || f.matchPhase !== 'menu' ? 'settings' : 'opener';
}

/** An account link (login, deletion) opens Settings first unless the menu or bracket already shows; a live or finished match needs it as the way back. */
const accountLinkShowsSettings = (f: NavFacts): boolean => !f.attract && isMatchPresent(f.matchPhase);   // the attract match (#1240) is no match to return to

/**
 * The route a Close button returns to, jumping over sibling tabs. `undefined` keeps the one-step browser Back.
 * The achievements and My profile return to their opener, home or the pause list; news Close to the home entry; profile Close to the entry that opened the profile.
 * Watch (#3081) returns to the home entry, over every match and replay watched from it.
 * A tournament between devices (#2892) returns to the play screen, over the matches played in it; its form and a room that waits return to its list.
 * The choice of the ranked mode (#2926) returns there as well, over the searches started from it.
 * The playtest (#2982) returns to the news post (#3082) or the PLAY panel (#3084) it was opened from, without a known one to the newest post: a way into it is there.
 * So do the Bonus Run (#2976) and two against two (#3000), over the matches started from them.
 * Leaderboard Back opened from the home screen returns there, from a direct address to the lobby.
 */
function closeParent(button: string, s: DestinationState, f: NavFacts): string | undefined {
  const mode = f.mode === '2p' ? 'local' : f.mode;
  if (button === 'me-back') return f.from.ownProfile === 'pause' ? `/match/${mode}/pause` : '';
  if (button === 'm-news-back' || button === 'm-replays-back') return '';
  if (button === 'pt-back') return f.from.playtest === 'panel' ? screenMeta('m-sub').path : `/news/${f.from.playtest ?? newestFirst(NEWS)[0].id}`;
  if (button === 'cup-back' && f.cupInside) return '/t';
  if (button === 'cup-back' || button === 'rk-back' || button === 'tm-back' || button === 'br-back') return screenMeta('m-sub').path;
  if (button === 'lb-back') return f.from.leaderboard === 'menu' ? '' : screenMeta('m-online').path;
  // Link, onboarding, Settings and live-match closes keep their own rules.
  if (button === 'pf-back' && profileCloseTarget(s, f) === 'opener') {
    const from = f.from.profile;
    return from === 'step2' ? `/play/${mode}` : from === 'tour' ? screenMeta('m-tour').path : from === 'card' ? OWN_CARD : '';
  }
  return undefined;
}

type Draft = { -readonly [K in keyof DestinationState]: DestinationState[K] };

/** Continues the deferred link destination once its prerequisites hold. */
function resume(s: Draft, f: NavFacts, out: NavEffect[]): void {
  const pending = s.pendingDestination;
  if (!pending) return;
  if (!f.hasProfile) {
    if (f.initialReplay) { s.pendingDestination = null; out.push({ do: 'open-replay-link', from: 'initial' }); }
    else out.push({ do: 'show-start' });
    return;
  }
  s.pendingDestination = null; s.resumedSource = pending.source;
  // A link the player came through (a room, a screen route) replaces the new player's first match (#2160); a plain start
  // records its own home address here too, and keeps it.
  const link = new URL(pending.url);
  if (roomFromSearch(link.search) !== null || !['', '#', '#/'].includes(link.hash)) out.push({ do: 'drop-first-match' });
  out.push({ do: 'replace-address', url: pending.url }, { do: 'resume' });
}

function closeProfile(s: Draft, f: NavFacts, out: NavEffect[]): void {
  switch (profileCloseTarget(s, f)) {
    case 'destination': out.push({ do: 'leave-profile' }); resume(s, f, out); return;
    case 'onboarding': out.push({ do: 'leave-profile' }, { do: 'show-onboarding' }); return;
    case 'settings': out.push({ do: 'leave-profile' }, { do: 'settings-back' }); return;
    case 'opener': out.push({ do: 'close-profile' });
  }
}

/** Who plays is settled: accounts off, or the account resolved with an answered session read. */
function sessionKnown(f: NavFacts): boolean { return !f.accountEnabled || (f.accountReady && !f.sessionUnknown); }

/** False means a link (account, replay, held session-gated entry) handled this intake. */
function intake(s: Draft, e: Extract<NavEvent, { kind: 'intake' }>, f: NavFacts, out: NavEffect[]): boolean {
  let url = new URL(e.url);
  if (s.discardRoomOnBack) {
    s.discardRoomOnBack = false; out.push({ do: 'clear-room-address' });
    url.searchParams.delete('room');
  }
  const links = e.source === 'initial' ? s.initialLinks : e.links;
  s.initialLinks = NO_LINKS;
  if ((links.login || links.deletion) && f.accountEnabled) {
    s.pendingSharedReplay = null;
    out.push({ do: 'cancel-leave' }, { do: 'hold-replay-links' });
    // Holding the replay links takes a replay token out of the address.
    const held = splitReplayLink(url.href);
    if (held) url = new URL(held.address, url);
    // Retain only the sanitized destination; credentials remain inside AccountService.
    const next = new URL(url);
    // A hash-only email link retains the current connection's room query.
    // That code describes its origin; a different code remains an invitation.
    const code = roomFromSearch(next.search);
    const invitation = code !== null && code !== roomCodeForAddress(f.conn);
    const returnToOrigin = e.source === 'history' && !next.hash.startsWith('#/') && !invitation;
    if (!next.hash.startsWith('#/')) next.hash = invitation ? '/play/online' : e.source === 'initial' ? '' : f.route;
    s.pendingDestination ??= { url: next.href, source: e.source, returnToOrigin };
    out.push({ do: 'hold-cloud' });
    if (e.links.login || e.links.deletion) out.push({ do: 'receive-links', links: e.links });
    if (accountLinkShowsSettings(f)) out.push({ do: 'show-settings' });
    out.push({ do: 'show-account' });
    return false;
  }
  if (e.source === 'initial' && f.initialReplay) { out.push({ do: 'open-replay-link', from: 'initial' }, { do: 'cancel-leave' }); return false; }
  if (splitReplayLink(url.href)) { out.push({ do: 'open-replay-link', from: 'address' }, { do: 'cancel-leave' }); return false; }
  if (s.pendingSharedReplay && url.hash === '#/replays/view') return true;
  // Only the first-load address waits for the session (a profile exists, no room link); every later navigation routes with
  // the session as it is then. Without a profile the onboarding comes first and records the destination below.
  if (e.source === 'initial' && s.firstLoad) {
    s.firstLoad = false;
    if (sessionGatedPath(url.hash.replace(/^#/, '')) && f.hasProfile && !roomFromSearch(url.search) && !sessionKnown(f)) {
      s.pendingSession = url.href; return false;
    }
  }
  // Without a profile every destination, the Account window included, waits for the onboarding.
  if (!f.hasProfile && url.hash !== '#/onboarding') s.pendingDestination = { url: url.href, source: e.source };
  return true;
}

function applyDestination(s: Draft, e: Extract<NavEvent, { kind: 'apply' }>, f: NavFacts, out: NavEffect[]): void {
  const url = new URL(e.url);
  const route = (to: URL, source: NavigationSource) => out.push({ do: 'route', url: to.href, source });
  out.push({ do: 'cancel-replay-links' });
  if (s.pendingSharedReplay && url.hash === '#/replays/view') {
    const doc = s.pendingSharedReplay; s.pendingSharedReplay = null;
    s.offeredRoom = null; s.pendingDestination = null;
    out.push({ do: 'drop-online-service' }, { do: 'clear-room-address' }, { do: 'main-menu' }, { do: 'open-replay', doc }); return;
  }
  s.pendingSharedReplay = null;
  const source = s.resumedSource ?? e.source;
  s.resumedSource = null;
  if (!f.hasProfile) { route(url, source); return; }
  const code = roomFromSearch(url.search);
  const sameRoom = isSameRoom(code, f.conn);
  if (code && source === 'initial' && !sameRoom) {
    // A room link on first load joins from the lobby's side: Back without a history entry lands in the lobby (#1666).
    s.offeredRoom = null; out.push({ do: 'join-room', code }); return;
  }
  const path = url.hash.replace(/^#/, '');
  // Leaving a pre-match room closes its connection; Settings retains the room origin.
  if (leavesRoomOnNavigation(f, path, sameRoom)) { s.offeredRoom = null; out.push({ do: 'leave-room' }); }
  if (code && !sameRoom && (!path || /^\/(play\/online|match\/online)(?:\/|$)/.test(path))) {
    s.offeredRoom = code;
    const lobby = new URL(url); lobby.hash = '/play/online'; route(lobby, source);
    out.push({ do: 'fill-room-code', code }); return;
  }
  if (code && !sameRoom) out.push({ do: 'clear-room-address' });
  if (sameRoom && (path === '/play/online' || !path)) {
    const status = new URL(url); status.hash = '/play/online/status'; route(status, source); return;
  }
  if (url.searchParams.has('room') && !code) {
    out.push({ do: 'clear-room-address' });
    const lobby = new URL(url); lobby.hash = '/play/online'; route(lobby, source);
    out.push({ do: 'notice', key: 'screens.navigation.unavailable' }); return;
  }
  route(url, source);
  // The route runs with the offer still in place; it is dropped after it.
  if (!code && s.offeredRoom) out.push({ do: 'forget-offer' });
}

function back(s: Draft, button: string, f: NavFacts, out: NavEffect[]): void {
  if ((button === 'pf-back' || button === 'ac-back') && s.pendingDestination) {
    // A consumed same-tab token added an entry over the existing origin.
    // Return through that entry instead of replacing the Account window with a duplicate Settings URL.
    if (s.pendingDestination.returnToOrigin) { s.pendingDestination = null; out.push({ do: 'history-back', fallback: 'close-profile' }); }
    else closeProfile(s, f, out);
    return;
  }
  if (button === 'os-back') {
    s.offeredRoom = null; s.pendingDestination = null; s.discardRoomOnBack = true;
    out.push({ do: 'leave-room' }, { do: 'clear-room-address' });
  }
  // Over the pause list the X of My profile and of the achievements jumps over the other tab.
  out.push({ do: 'history-back', parent: closeParent(button, s, f), fallback: 'click' });
}

export function stepDestination(s: DestinationState, e: QuietEvent): DestinationStep;
export function stepDestination(s: DestinationState, e: NavEvent, f: NavFacts): DestinationStep;
export function stepDestination(prev: DestinationState, e: NavEvent | QuietEvent, f?: NavFacts): DestinationStep {
  const s: Draft = { ...prev };
  const out: NavEffect[] = [];
  let proceed = true;
  switch (e.kind) {
    case 'user-acted': s.pendingSession = null; s.firstLoad = false; break;
    case 'offer-dropped': s.offeredRoom = null; break;
    case 'leave-declined': s.pendingSharedReplay = null; break;
    case 'leave-accepted': s.pendingDestination = null; s.offeredRoom = null; out.push({ do: 'leave-room' }, { do: 'main-menu' }); break;
    case 'back-fallback': s.discardRoomOnBack = false; break;
    case 'intake': proceed = intake(s, e, f!, out); break;
    case 'apply': applyDestination(s, e, f!, out); break;
    case 'back': back(s, e.button, f!, out); break;
    case 'close-profile': closeProfile(s, f!, out); break;
    case 'profile-ready': if (f!.hasProfile) resume(s, f!, out); break;
    case 'account-ready':
      // A failed boot read keeps the entry held; a later read that answers sends account-ready again (#2520).
      if (s.pendingSession && (sessionKnown(f!) || (e.failed && !f!.sessionUnknown))) { out.push({ do: 'replace-address', url: s.pendingSession }, { do: 'resume' }); s.pendingSession = null; }
      break;
    case 'shared-replay':
      // The payload stays in memory; the viewer compares its final state. The usual history transaction guards a live departure.
      s.pendingSharedReplay = e.doc;
      out.push({ do: 'replace-address', url: replayViewerUrl(f!.href).href }, { do: 'intake' });
      break;
  }
  return { state: s, proceed, effects: out };
}

/** Holds the state privately: other areas read it and send events, only the step writes it. */
export function createDestinations(initialLinks: AccountLinks) {
  let state = initDestinations(initialLinks);
  /** Steps, commits the state, then runs each effect strictly in list order; an effect may dispatch again and sees the committed state. */
  function dispatch(e: QuietEvent, perform?: (fx: NavEffect) => void): boolean;
  function dispatch(e: NavEvent, facts: NavFacts, perform: (fx: NavEffect) => void): boolean;
  function dispatch(e: NavEvent | QuietEvent, a?: NavFacts | ((fx: NavEffect) => void), b?: (fx: NavEffect) => void): boolean {
    const facts = typeof a === 'function' ? undefined : a;
    const perform = typeof a === 'function' ? a : b;
    const step = stepDestination(state, e as NavEvent, facts as NavFacts);
    state = step.state;
    for (const fx of step.effects) perform?.(fx);
    return step.proceed;
  }
  return { get view(): DestinationState { return state; }, dispatch };
}
export type Destinations = ReturnType<typeof createDestinations>;
