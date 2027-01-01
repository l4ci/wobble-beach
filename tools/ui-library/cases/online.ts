import { decl } from './online.decl';
import { cloudOf } from '../cloud-fixture';
export { order } from './online.decl';
import { weeklyEventAt, type RankedMode } from '@wobble/shared/protocol';
import type { LibraryCase, StateExpectation } from '../types';
import type { OnlineFailure, OnlineRating } from '../../../src/config/online-view';
import { RANKED, UNRATED } from '../../../src/config/match-policy';
import { cur, serviceModel, setCurrent, type ServiceOptions } from '../net-fixture';
import { click } from '../acts';
import { specimen } from '../scaffold';
import { mountHomeMenu, screenSrc as src, showToolbar } from '../case-setup';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../../src/config/net';
import { getLang, t, type TextKey } from '../../../src/i18n';
import { PALETTES } from '../../../src/data/colors';
import { CUSTOM_DEFAULT, QUICK_RULES, type RuleInputs } from '../../../src/config/rules';
import type { RatingRead } from '../../../src/ui/contracts/online';
import type { FriendActionResult, FriendsView } from '../../../src/ui/contracts/friends';
import { spectatorChoice, type SpectatorChoice } from '../../../src/ui/components/spectator-choice';
import { ruleChanges } from '../../../src/ui/components/rule-pills';
import { ruleLabels } from '../../../src/ui/screens/online-status';
import { eventRuleInputs } from '../../../src/config/weekly-event';

type Conn = Record<string, unknown>;
const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const menuRoot = (): HTMLElement => document.getElementById('menu')!;
const NOTE = 'View fixture: the real screen reads a controlled OnlineView; transport actions are captured as events. This is not a signaling or lockstep test.';
const CODE = ROOM_CODE_ALPHABET.slice(0, ROOM_CODE_LENGTH);
// `signin` stays last: the failures case ends on it, and t4.spec.ts presses its sign-in button.
const FAILURES: readonly OnlineFailure[] = ['not-found', 'full', 'no-direct', 'version', 'closed', 'room-expired', 'queue-full', 'nobody', 'other', 'event-expired', 'event-unavailable', 'ranked', 'ranked-turbo', 'unreachable', 'replaced', 'signin'];
const obligations = ['Real WebRTC pairing, reconnect and server queue behavior are covered by the net tests, not by these views.'];
/** The host's rules of a found match in these views: Turbo, Best of 3 (two pills, as in the mockup). */
const FOUND_RULES = { rules: { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } } };
const IDLE_CONN = { phase: 'idle', role: null, code: '', privateRoom: false, error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, rankedMode: null, otherWaits: false, searchSince: 0, hostAway: false };

/** Replaces the whole conn block so a state never inherits a flag from the previous one. */
const setConn = (conn: Conn, rest: Record<string, unknown> = {}) => (): void => {
  const { online, render } = cur();
  Object.assign(online, { phase: 'idle', pauseRemote: null, canEndPause: false, pauseHeld: false, connectionAlive: true, message: '', ...rest });
  Object.assign(online.conn, { ...IDLE_CONN, rematch: { mine: false } }, conn);
  render();
};

// ---------------------------------------------------------------- Lobby
const lobby: LibraryCase = {
  ...decl('online-lobby'), title: 'Online lobby · Create and Join', group: 'Screens',
  description: `Two tabs (#3257): Create with the rules, and Join with the code field (Quick-Match, Ranked and the leaderboard live on the Online card of the play screen); custom rules reveal the editor and no longer show a no-rewards notice (custom matches are rewarded); the join button needs a complete code. ${NOTE}`,
  sources: [src('online-lobby.ts', 'mountOnlineLobby / normalizeCode', '#m-online'), { file: 'src/ui/components/rule-controls.ts', symbol: 'ruleControlsHtml / mountRuleControls', selector: '#ol-rules, #ol-speed, #ol-sets, #ol-custom' }], owners: ['m-online'],
   obligations,
  capabilities: 'Real lobby factory; typing and Enter are native.',
  expectations: [
    { state: 'default', selector: '#cardwrap #m-online.cv > #ol-back.pclose' },
    { state: 'default', selector: '#ol-sets .strip-opt:nth-child(3)' },
    { state: 'default', selector: '#ol-create-card #ol-create', absent: '#ol-quick, #ol-ranked, #ol-leaderboard' },
    { state: 'default', selector: '#ol-tabs #ol-tab-create[aria-selected=true]', text: key('online.create.title'), act: createTab },
    { state: 'join-tab', selector: '#ol-join-card:not([hidden]) #ol-lead', text: key('online.join.lead'), act: joinTab },
    { state: 'join-disabled', selector: '#ol-join:disabled', act: joinTab },
    { state: 'custom-rules', selector: '#ol-custom:not([hidden]) .row .inline-icon svg[aria-hidden="true"]', act: customOn },
    { state: 'no-rewards-notice', selector: '#ol-custom:not([hidden])', absent: '#ol-rewards', act: customOn },
    { state: 'join-ready', selector: '#ol-join:not(:disabled)', act: () => { joinTab(); const input = document.getElementById('ol-code') as HTMLInputElement; input.value = CODE.toLowerCase(); input.dispatchEvent(new Event('input', { bubbles: true })); } },
  ],
  mount: fixture => mountLobby(fixture, { none: () => false, choose() {} }),
};
async function mountLobby(fixture: Parameters<LibraryCase['mount']>[0], spectators: SpectatorChoice): Promise<void> {
  const [{ mountOnlineLobby }, svc] = await Promise.all([import('../../../src/ui/screens/online-lobby'), serviceModel(fixture, {})]);
  const handle = mountOnlineLobby(document.getElementById('cardwrap')!, { ...svc.ctx, spectators: spectatorChoice(spectators) });
  svc.ctx.router.register(handle.def, handle.el);
  svc.ctx.router.show('m-online');
  handle.render();
  setCurrent({ ...svc, render: () => handle.render() });
}
const watchers = (index: 0 | 1) => (): void => { customOn(); document.querySelectorAll<HTMLButtonElement>('#ol-spectators button')[index].click(); };
const lobbySpectators: LibraryCase = {
  ...decl('online-lobby-spectators'), title: 'Online lobby · who may watch', group: 'Screens',
  description: `The host of a custom match chooses who may watch it: friends or nobody (#2895). The choice is saved and counts for every private match; Standard rules have no such row. ${NOTE}`,
  sources: [{ file: 'src/ui/components/spectator-choice.ts', symbol: 'spectatorChoice', selector: '#ol-watch' }], owners: ['m-online'], obligations,
  capabilities: 'Real lobby factory; the choice is kept in the frame and reported as an event.',
  expectations: [
    { state: 'spectators-friends', selector: '#ol-watch:not([hidden]) #ol-spectators .strip-opt:first-child[aria-pressed="true"]', text: key('online.spectators.friends'), act: watchers(0) },
    { state: 'spectators-none', selector: '#ol-watch:not([hidden]) #ol-spectators .strip-opt:last-child[aria-pressed="true"]', text: key('online.spectators.none'), act: watchers(1) },
    { state: 'spectators-standard', selector: '#ol-watch[hidden]', act: () => { document.querySelector<HTMLButtonElement>('#ol-rules button')!.click(); } },
  ],
  mount(fixture) {
    let closed = false;
    return mountLobby(fixture, { none: () => closed, choose: none => { closed = none; fixture.emit({ name: 'spectators.choose', value: none ? 'none' : 'friends' }); } });
  },
};
function createTab(): void { document.getElementById('ol-tab-create')!.click(); }
function joinTab(): void { document.getElementById('ol-tab-join')!.click(); }
function customOn(): void {
  createTab();
  const custom = document.querySelectorAll<HTMLButtonElement>('#ol-rules button')[1];
  if (!custom.classList.contains('on')) custom.click();
}

// ---------------------------------------------------------------- Status
async function mountStatus(fixture: Parameters<LibraryCase['mount']>[0], options: ServiceOptions): Promise<void> {
  const [{ mountOnlineStatus }, svc] = await Promise.all([import('../../../src/ui/screens/online-status'), serviceModel(fixture, options)]);
  const handle = mountOnlineStatus(document.getElementById('cardwrap')!, { ...svc.ctx, spectators: spectatorChoice({ none: () => false, choose() {} }) });
  svc.ctx.router.register(handle.def, handle.el);
  svc.ctx.router.show('m-online-status');
  handle.render();
  svc.setRender(() => handle.render());
  window.__onlineStatusFixture = { alternatives: () => { svc.online.conn.alternatives = true; handle.render(); } };
  setCurrent({ ...svc, render: () => handle.render() });
}
const statusSources = [src('online-status.ts', 'mountOnlineStatus / statusModel', '#m-online-status'), { file: 'src/config/online-view.ts', symbol: 'OnlineConnPhase / OnlineFailure' }];
const status = (id: string, title: string, description: string, expectations: StateExpectation[], options: ServiceOptions = {}): LibraryCase => ({
  ...decl(id), title, group: 'Screens', description: `${description} ${NOTE}`, sources: statusSources, owners: ['m-online-status'], expectations, obligations,
  capabilities: 'Real online-status factory; the room link is built from the frame origin; share and clipboard are denied by the frame.', mount: fixture => mountStatus(fixture, options),
});
const relayCase = status('online-turn-unavailable', 'Online status · no relay', 'The relay is full, or it has no place for this network: its two allocations are in use, or it asked too often (#2889); a direct connection is still attempted.', [
  { state: 'relay-unavailable', selector: '#os-detail', text: key('online.turn.unavailable') },
  { state: 'relay-limited', selector: '#os-detail', text: key('online.turn.limited'), act: setConn({ phase: 'connecting', role: 'guest', code: CODE, turnUnavailable: 'address' }) },
], { online: { conn: { phase: 'connecting', role: 'guest', code: CODE, turnUnavailable: 'global' } } });
const CUSTOM_RULES = { rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, points: 21 } } };
const statusCases: LibraryCase[] = [
  status('online-status-spectators', 'Online status · who may watch', `Before a private match both players see who may watch it, as a pill beside the rules (#2895); only the host chooses.`, (['friends', 'none'] as const).flatMap((who): StateExpectation[] => (['guest', 'host'] as const).filter(role => role === 'guest' || who === 'none').map(role => (
    { state: `${role}-${who}`, selector: '#os-rules .pill:last-child', text: () => t('online.rule.spectators', { who: t(`online.spectators.${who}`) }), absent: '#os-rules button', act: setConn({ phase: 'found', role, code: CODE }, { ...CUSTOM_RULES, spectators: who }) })))),
  status('online-status-phases', 'Online status · every connection phase', 'The board "Online" with its X (#1623): Ranked search with the ball spinner and clock, room with code, waiting, connecting, found with the rule pills, and failed.', [
    { state: 'idle', selector: '#os-title[hidden]', act: setConn({ phase: 'idle' }) },
    { state: 'ranked-search', selector: '#cardwrap #m-online-status.cv > #os-back.pclose', act: () => ranked(42_000)() },
    { state: 'ranked-search', selector: '#os-spinner:not([hidden]) .ws-ball' },
    { state: 'ranked-search', selector: '#os-title', text: key('online.status.rankedSearching') },
    { state: 'ranked-search', selector: '#os-detail', text: '0:4' },
    { state: 'room-code', selector: '#os-invite:not([hidden]) #os-code', text: CODE, act: setConn({ phase: 'waiting', role: 'host', code: CODE }) },
    { state: 'room-code', selector: '#os-spinner[hidden]' },
    { state: 'room-code', selector: '#os-invite:not([hidden]) #os-share' },
    { state: 'room-code', selector: '#m-online-status', absent: '#m-online-status .screentitle, #m-online-status .olwrap' },
    { state: 'waiting', selector: '#os-title', text: key('online.status.waiting'), act: setConn({ phase: 'waiting', role: 'host' }) },
    // #os-title carries the state; the rotating loading line is decoration here, never announced (no live region).
    { state: 'waiting', selector: '#os-spinner:not([hidden]) .ws-msg[aria-hidden="true"]', absent: '#os-spinner .ws-msg[role], #os-spinner .ws-msg[aria-live]' },
    { state: 'connecting', selector: '#os-title', text: key('online.status.connecting'), act: setConn({ phase: 'connecting', role: 'host' }) },
    { state: 'connecting', selector: '#os-spinner:not([hidden])' },
    { state: 'found', selector: '#os-title', text: key('online.status.found'), act: setConn({ phase: 'found', role: 'host', code: CODE }, FOUND_RULES) },
    { state: 'found', selector: '#os-rules.rule-pills .pill', text: key('online.rule.turbo') },
    { state: 'found', selector: '#os-spinner[hidden]' },
    { state: 'failed', selector: '#os-title', text: key('online.err.other'), act: setConn({ phase: 'failed', error: null }) },
    { state: 'failed', selector: '#os-actions:not([hidden]) #os-retry.primary:not([hidden])' },
  ]),
  status('online-status-failures', 'Online status · every failure', 'Each OnlineFailure names the failure and offers a next step, with exactly one primary action: retry, quick match, reload or sign in; a replaced page offers none; no-direct and nobody also offer a bot.',
    FAILURES.flatMap((error): StateExpectation[] => [
      { state: error, selector: '#os-title', text: key(`online.err.${error}` as TextKey), act: setConn({ phase: 'failed', error }) },
      // A page that another page of the player replaced offers no way back in: that would take the room away again.
      ...(error === 'replaced' ? [] : [{ state: error, selector: '#os-actions .primary:not([hidden])' }]),
      ...(error === 'version' ? [{ state: error, selector: '#os-reload:not([hidden])' }] : [{ state: error, selector: '#os-reload[hidden]' }]),
      ...(error === 'ranked-turbo' ? [{ state: error, selector: '#os-classic.primary:not([hidden])', text: key('online.status.classicInstead') }] : [{ state: error, selector: '#os-classic[hidden]' }]),
      ...(error === 'signin' ? [{ state: error, selector: '#os-signin:not([hidden])', text: key('online.status.signIn') }] : [{ state: error, selector: '#os-signin[hidden]' }]),
      ...(['unreachable', 'no-direct', 'queue-full', 'other', 'ranked'].includes(error) ? [{ state: error, selector: '#os-retry:not([hidden])', text: key('online.status.retry') }] : [{ state: error, selector: '#os-retry[hidden]' }]),
    ])),
  status('online-status-views', 'Online status · quick, host, guest and found', 'Searching, alternatives (share and bot), hosting with room link, guest connecting and the found screen for both roles.',
     [
      ...([
        ['private-waiting', 'waiting', 'host', 'online.status.waiting'],
        ['private-connecting', 'connecting', 'guest', 'online.status.connecting'],
        ['private-found', 'found', 'host', 'online.status.found'],
        ['private-found-guest', 'found', 'guest', 'online.status.found'],
      ] as const).map(([state, phase, role, title]) => ({ state, selector: '#os-title', text: key(title), absent: '#os-invite:not([hidden]), #os-start:not([hidden])', act: setConn({ phase, role, code: CODE, privateRoom: true }, FOUND_RULES) })),
      { state: 'quick-searching', selector: '#os-title', text: key('online.status.searching'), act: () => setConn({ phase: 'waiting', quick: true, role: 'host', searchSince: performance.now() - 65000 })() },
      { state: 'quick-searching', selector: '#os-detail', text: '1:05', absent: '#os-pop:not([hidden])' },
      { state: 'quick-alternatives', selector: '#os-invite:not([hidden]) #os-copy:not([hidden])', act: setConn({ phase: 'waiting', quick: true, alternatives: true, code: CODE, role: 'host' }) },
      { state: 'quick-alternatives', selector: '#os-bot:not([hidden])', absent: '#os-pop:not([hidden])' },
      { state: 'host-waiting', selector: '#os-invite:not([hidden]) #os-code', text: CODE, act: setConn({ phase: 'waiting', role: 'host', code: CODE }) },
      // #3249: Copy, QR code and Share stand beside the code; the QR code opens from its button.
      { state: 'host-waiting', selector: '#os-invite.invite-row:not([hidden]) button#os-copy:not([hidden])', attribute: ['aria-label', key('online.status.copy')] },
      { state: 'host-waiting', selector: '#os-invite button#os-qr-open:not([hidden])', attribute: ['aria-label', key('online.qr.title')] },
      { state: 'host-waiting', selector: '#os-pop[hidden]' },
      { state: 'guest-connecting', selector: '#os-detail', text: key('online.status.room', { code: CODE }), act: setConn({ phase: 'connecting', role: 'guest', code: CODE }) },
      { state: 'guest-host-away', selector: '#os-title', text: key('online.status.hostTold'), act: setConn({ phase: 'connecting', role: 'guest', code: CODE, hostAway: true }) },
      { state: 'guest-host-away', selector: '#os-detail', text: key('online.status.hostToldDetail') },
      { state: 'found-host', selector: '#os-start:not([hidden])', act: setConn({ phase: 'found', role: 'host', code: CODE, pairType: 'host' }, FOUND_RULES) },
      { state: 'found-host', selector: '#os-players .osp' }, { state: 'found-host', selector: '#os-players .osp .flag-icon img' }, { state: 'found-host', selector: '#os-rules .pill' }, { state: 'found-host', selector: '#os-link', text: key('online.link.lan') },
      { state: 'found-guest', selector: '#os-detail', text: key('online.status.waitStart', { name: 'Ada' }), act: setConn({ phase: 'found', role: 'guest', code: CODE }, FOUND_RULES) },
      { state: 'found-guest', selector: '#os-start[hidden]' },
    ], { online: { phase: 'idle', conn: { phase: 'found', role: 'host', code: CODE, pairType: 'host' } } }),
];

/** A Ranked search that has waited `ms` already (the status screen reads `performance.now()`). */
const ranked = (ms: number) => setConn({ phase: 'waiting', quick: true, policy: RANKED, searchSince: performance.now() - ms });
/**
 * A new Ranked search whose own-rating read answers `r` (the line appears once the read settles). The search ends first:
 * two acts in a row can read the same coarse `performance.now()`, and the screen reads the rating only once per search start.
 */
const rankedRating = (r: RatingRead, ms = 5_000) => (): void => { cur().setRating(r); setConn({})(); ranked(ms)(); };
/** The same search on a server with both ranked modes (#2926): the title and the rating line name the mode. */
const inMode = (rankedMode: RankedMode, r: RatingRead) => (): void => {
  cur().setRating(r); setConn({})();
  setConn({ phase: 'waiting', quick: true, policy: RANKED, rankedMode, searchSince: performance.now() - 5_000 })();
};
/** That search while the server says that somebody waits in the other mode. */
const otherWaits = (rankedMode: RankedMode, ms: number) => (): void => {
  cur().setRating({ state: 'rated', rating: 1031, provisional: false }); setConn({})();
  setConn({ phase: 'waiting', quick: true, policy: RANKED, rankedMode, otherWaits: true, searchSince: performance.now() - ms })();
};
const named = (path: TextKey, mode: 'Classic' | 'Turbo', params: Record<string, string> = {}) => () => t(path, { mode: t(`menu.online.ranked${mode}`), ...params });
const rankedModeCase = status('online-status-ranked-mode', 'Online status · Ranked Classic and Turbo', 'While the server has two ranked modes (#2926), the search names its mode and shows the rating of that mode only. From 10 s it says when somebody waits in the other mode and offers the change; from 30 s Quick match stands beside it. A server that has no Turbo any more says so and offers Classic (online-status-failures, ranked-turbo).', [
  { state: 'search-classic', selector: '#os-title', text: named('online.status.rankedSearchingIn', 'Classic'), act: inMode('classic', { state: 'rated', rating: 1204, provisional: false }) },
  { state: 'search-classic', selector: '#os-rating:not([hidden])', text: named('online.rating.ratedIn', 'Classic', { rating: '1204' }) },
  { state: 'search-turbo', selector: '#os-title', text: named('online.status.rankedSearchingIn', 'Turbo'), act: inMode('turbo', { state: 'rated', rating: 1031, provisional: true }) },
  { state: 'search-turbo', selector: '#os-rating:not([hidden])', text: named('online.rating.provisionalIn', 'Turbo', { rating: '1031' }) },
  { state: 'turbo-unrated', selector: '#os-rating:not([hidden])', text: named('online.rating.unratedIn', 'Turbo'), act: inMode('turbo', { state: 'unrated' }) },
  ...([['classic-waits', 'turbo', 'Classic', 14_000], ['turbo-waits', 'classic', 'Turbo', 14_000], ['classic-waits-30', 'turbo', 'Classic', 41_000]] as const).flatMap(([state, rankedMode, other, ms]): StateExpectation[] => [
    { state, selector: '#os-other:not([hidden])', text: named('online.status.otherWaiting', other), act: otherWaits(rankedMode, ms) },
    { state, selector: '#os-switch.primary:not([hidden])', text: named('online.status.switchMode', other) },
    { state, selector: ms < 30_000 ? '#os-quick-instead[hidden]' : '#os-quick-instead:not(.primary):not([hidden])' },
  ]),
  { state: 'found-turbo', selector: '#os-title', text: key('online.status.found'), act: setConn({ phase: 'found', role: 'host', quick: true, policy: RANKED, rankedMode: 'turbo' }) },
  { state: 'found-turbo', selector: '#os-detail', text: () => `${t('menu.online.ranked')} ${t('menu.online.rankedTurbo')}` },
]);
const rankedCase = status('online-status-ranked', 'Online status · Ranked search', 'A Ranked search shows the elapsed time, the own rating under it (or "no rating yet"; hidden when the read fails) and no bot or share offer; from 30 s it offers Quick match as an explicit choice.', [
  { state: 'ranked-waiting', selector: '#os-title', text: key('online.status.rankedSearching'), act: ranked(5_000) },
  { state: 'ranked-waiting', selector: '#os-detail', text: '0:0' },
  { state: 'ranked-waiting', selector: '#os-quick-instead[hidden]' },
  { state: 'ranked-waiting', selector: '#os-bot[hidden]' },
  { state: 'ranked-waiting-30', selector: '#os-quick-instead:not([hidden])', text: key('online.status.quickInstead'), act: ranked(65_000) },
  { state: 'ranked-waiting-30', selector: '#os-detail', text: '1:0' },
  { state: 'ranked-rated', selector: '#os-rating:not([hidden])', text: () => t('online.rating.rated', { rating: '1500' }), act: rankedRating({ state: 'rated', rating: 1499.6, provisional: false }) },
  { state: 'ranked-unrated', selector: '#os-rating:not([hidden])', text: key('online.rating.unrated'), act: rankedRating({ state: 'unrated' }) },
  { state: 'ranked-rating-error', selector: '#os-rating[hidden]', act: rankedRating({ state: 'error' }) },
  { state: 'ranked-rating-error', selector: '#os-title', text: key('online.status.rankedSearching') },
], { online: { conn: { phase: 'waiting', quick: true, policy: RANKED, searchSince: performance.now() - 65_000 } } });

// ---------------------------------------------------------------- Overlays (over the canvas)
async function mountOverlays(fixture: Parameters<LibraryCase['mount']>[0], options: ServiceOptions, which: readonly ('pause' | 'end' | 'bar')[]): Promise<void> {
  const [pauseMod, endMod, barMod, cardMod, svc] = await Promise.all([
    import('../../../src/ui/screens/online-pause'), import('../../../src/ui/screens/online-end'), import('../../../src/ui/screens/online-quick-bar'),
    import('../../../src/ui/screens/pause'), serviceModel(fixture, options),
  ]);
  const handles = [
    ...(which.includes('pause') ? [pauseMod.mountOnlinePause(svc.ctx)] : []), ...(which.includes('end') ? [endMod.mountOnlineEnd(svc.ctx)] : []),
    ...(which.includes('bar') ? [barMod.mountOnlineQuickBar(svc.ctx)] : []),
  ];
  // During a match the production menu layer carries `.hidden`; without it #menu would sit over the overlay buttons.
  menuRoot().classList.add('hidden');
  // The player's own pause card (#1621): a local online pause always opens it (game/session.ts pauseGame). Mounted behind the
  // hidden menu layer; `card(true)` opens it as the app does, so the online pause shows as today's note beside it, not as a board.
  if (which.includes('pause')) {
    const pauseCard = cardMod.mountPause(menuRoot(), svc.ctx);
    svc.ctx.router.register(pauseCard.def, pauseCard.el);
    handles.push(pauseCard);
  }
  const render = (): void => handles.forEach(handle => handle.render());
  svc.setRender(render);
  render();
  setCurrent({ ...svc, render });
  if (which.includes('end')) window.addEventListener('resize', render);   // no frame loop here: the board follows the window (#2809)
  // The match phase from outside, as the session moves it: the end board opens on `ended` and closes on any other phase (#1661).
  // `menu` opens the menu layer over the match as the app does (`card`): settings over an ended match uses the same layer.
  window.__onlineOverlayFixture = { phase: name => { svc.online.phase = name as typeof svc.online.phase; render(); }, menu: open => card(open)() };
  window.__onlineEventFixture = { rollover: (refresh = true) => {
    options.eventClock = svc.online.playlist?.endsAt ?? 0;
    if (refresh) render();
  } };
}
const overlay = (id: string, title: string, description: string, which: readonly ('pause' | 'end' | 'bar')[], options: ServiceOptions, expectations: StateExpectation[], file: string): LibraryCase => ({
  ...decl(id), title, group: 'Screens', description: `${description} ${NOTE}`, sources: [src(file, 'overlay over the canvas')], owners: which.map(w => ({ pause: 'online-pause', end: 'online-end', bar: 'online-quick-bar' })[w]),
   expectations, obligations: [...obligations, 'Overlapping terminal and pause layers over the live canvas, and the duplicate-announcement check, are not exercised.'],
  capabilities: 'Real overlay factories mounted over the frozen noon backdrop; overlays have no router screen.', mount: fixture => mountOverlays(fixture, options, which),
});
const phase = (phaseName: string, rest: Record<string, unknown> = {}) => setConn({ phase: 'idle' }, { phase: phaseName, ...rest });
/** Opens or closes the player's own pause card over the match, with the body class app/settings-ui.ts sets beside it. */
const card = (open: boolean) => (): void => {
  const { ctx, render } = cur();
  if (open) ctx.router.show('m-pause');
  menuRoot().classList.toggle('hidden', !open);
  document.body.classList.toggle('pause-online-note', open);
  render();
};
const both = (...acts: (() => void)[]) => (): void => acts.forEach(a => a());
const ribbon = (id: TextKey) => ({ selector: '#online-pause-title', text: key(id) });
const withCard = 'body:has(#menu:not(.hidden) #m-pause:not([hidden])) #online-pause:not([hidden])';
const base = { sessionMode: 'online' as const };
/** An online end after a match played out on the court (fixture score 2:1 for side 0, the local player): the ribbon names the result. */
const played = { ...base, matchPhase: 'over' };
/** What the fixture's Add friend answers next, and the confirmed opponent (a new one starts the button over). */
let friendAnswer: FriendActionResult = { ok: true, result: 'sent' }, friendFor: string | null = null;
/** The fixture friends list of the mounted case; a state lists the opponent in it. */
let friendList: FriendsView = { status: 'off', reply: null, pending: [] };
const friendListed = (list: 'friends' | 'outgoing') => (): void => {
  // A new opponent per state: states may run one after another on one board, and a press on it wins over the list.
  const reply = friendList.reply, publicId = list === 'friends' ? 'MalikPublicId000000003' : 'MalikPublicId000000004';
  if (!reply) throw new Error('No online-end-friend case is mounted');
  friendFor = publicId;
  const player = { publicId, name: 'Malik', country: 'DE', level: 4, look: null };
  Object.assign(friendList, { reply: list === 'friends' ? { ...reply, friends: [{ ...player, score: { won: 1, lost: 0 } }] } : { ...reply, outgoing: [{ player, at: 1 }] } });
  cur().render();
};
const title = (id: TextKey) => ({ selector: '#online-end-title', text: key(id) });
/** The simulation's phase: `play` for an end before the match played out (a lost link, an abort), which counts for nobody. */
const court = (phaseName: string) => (): void => { const { ctx, render } = cur(); (ctx.query as { phase: string }).phase = phaseName; render(); };
/** Both players in full outfits on the end board (#2809); Purist mode shows the default look, as the session assigns it. */
const dressed = (purist = false) => (): void => {
  const { ctx, render } = cur(), q = ctx.query as { matchOverview: typeof ctx.query.matchOverview };
  const wear = (parts: string[]) => ({ id: 'bumps', parts: purist ? [] : parts });
  ctx.session.purist = purist;
  q.matchOverview = { ...q.matchOverview, maxSets: 1, participants: [
    { name: 'Ada', color: PALETTES.Orange.base, difficulty: null, skin: wear(['cowboyhat', 'handlebar', 'cowboyvest']) },
    { name: 'Bo', color: PALETTES.Blau.base, difficulty: null, skin: wear(['tophat', 'bowtie', 'blacksuit']) },
  ] };
  (ctx.query as { matchScore: typeof ctx.query.matchScore }).matchScore = { sets: [1, 0], setScores: [[15, 9]], stats: { longest: 4, smashes: [3, 1], faults: [0, 1] }, result: { givenUp: false, giver: null, winner: 0 } };
  render();
};
const RATED = { kind: 'rated', before: 1012, after: 1030, provisional: false }, LOST_RATING = { kind: 'rated', before: 1030, after: 1012, provisional: false };
/** Side 0 won a ranked match; `side` is the local player, who gets the rating row and the one reward card. */
const onlineFigures = (side: 0 | 1, rating: unknown, purist = false) => async (): Promise<void> => {
  const award = await (await import('./chrome')).awardView(side === 0 ? 'Ada' : 'Bo', 100, side === 0);
  (cur().ctx.session as { lastAwards: unknown }).lastAwards = side === 0 ? [award, null] : [null, award];
  both(court('over'), dressed(purist), () => patchOnline({ side, endReason: 'over', message: '', connectionAlive: true, rating }, { policy: RANKED, rematch: { mine: false }, error: null }))();
};
const overlayCases: LibraryCase[] = [
  overlay('online-end-figures', 'Online end · both wobbles on the board', 'Both players stand on the top edge of the end board in what they wore (#2809), the host left and the guest right: the counted winner large and cheering, the loser smaller and sad, both alike when nothing counts.', ['end'],
    { ...played, account: 'signed-in', online: { phase: 'ended', connectionAlive: true, endReason: 'over', conn: { policy: RANKED } } }, [
      { state: 'win', selector: '#online-end .board-figure[data-place="winner"]:first-child + [data-place="loser"]', act: onlineFigures(0, RATED) },
      { state: 'loss', selector: '#online-end .board-figure[data-place="winner"]:first-child + [data-place="loser"]', act: onlineFigures(1, LOST_RATING) },
      { state: 'loss', ...title('online.end.title.loss') },
      { state: 'purist', selector: '#online-end .board-figure[data-place="winner"]', act: onlineFigures(0, RATED, true) },
      { state: 'no-result', selector: '#online-end .board-figure[data-place="even"] + [data-place="even"]', act: both(dressed(), court('play'), () => patchOnline({ side: 0, endReason: 'disconnected', connectionAlive: false, rating: null, message: t('online.msg.disconnected') }, { policy: UNRATED })) },
    ], 'online-end.ts'),
  overlay('online-match-phases', 'Online match · every OnlineView phase', 'idle and playing show nothing; paused-remote and reconnecting show the board over the dim with the state in its ribbon; paused-local opens the player\'s own pause card, so the note keeps its corner beside it (no second board); ended shows the end overlay.', ['pause', 'end'], base,
     [
      { state: 'idle', selector: '#online-pause[hidden]', act: phase('idle') }, { state: 'idle', selector: '#online-end[hidden]' },
      { state: 'playing', selector: '#online-pause[hidden]', act: phase('playing') }, { state: 'playing', selector: '#online-end[hidden]' },
      { state: 'paused-local', selector: '#op-note', text: key('online.pause.local'), act: both(phase('paused-local', { pauseLeft: 45 }), card(true)) },
      { state: 'paused-local', selector: withCard },
      { state: 'paused-remote', selector: '#op-note', text: key('online.pause.menu'), act: both(card(false), phase('paused-remote', { pauseRemote: 'menu', pauseLeft: 45 })) },
      { state: 'paused-remote', ...ribbon('online.pause.title.remote') },
      { state: 'reconnecting', selector: '#op-note', text: key('online.pause.reconnecting', { n: 12 }), act: phase('reconnecting', { reconnectLeft: 12 }) },
      { state: 'reconnecting', ...ribbon('online.pause.title.reconnecting') },
      { state: 'ended', selector: '#online-end:not([hidden])', act: phase('ended') },
    ], 'online-pause.ts'),
  overlay('online-pause-remote', 'Online pause · remote reason, held and end', 'The other side paused from the menu or by losing focus; both paused holds the countdown; an eligible pause can be ended.', ['pause'],
    { ...base, online: { phase: 'paused-remote', pauseRemote: 'menu', pauseLeft: 45, canEndPause: true } }, [
      { state: 'menu', selector: '#op-note', text: key('online.pause.menu') },
      { state: 'menu', ...ribbon('online.pause.title.remote') },
      { state: 'focus', selector: '#op-note', text: key('online.pause.focus'), act: () => patchOnline({ pauseRemote: 'focus' }) },
      { state: 'held', selector: '#op-note', text: key('online.pause.held', { n: 45 }), act: () => patchOnline({ pauseHeld: true }) },
      { state: 'can-end', selector: '#op-end:not([hidden]):not(:disabled)' },
    ], 'online-pause.ts'),
  overlay('online-end', 'Online end · result, rematch, lost link, error and custom rules', 'The end board on the game overlay host (#1204 T11), no X: the ribbon names the result (win, loss, no result), the body repeats the set score and stats line of a match played out, then the note line, the rating row of a ranked match and the reward card; the footer holds Leave on the left and Rematch or New room on the right. States: rematch available (a won unranked match), requested (waiting), connection lost (new room), an error note; custom rules show no no-rewards notice; a ranked match locks Rematch with its note and shows the rating row (ranked-rated); a lost match (match-lost) and an end before the match played out (aborted: no result, New room).', ['end'],
    { ...played, online: { phase: 'ended', connectionAlive: true, endReason: 'over' } }, [
      { state: 'rematch-available', selector: '#oe-rematch:not(:disabled):not([hidden])' },
      { state: 'rematch-available', ...title('online.end.title.win') },
      { state: 'rematch-available', selector: '#online-end .go-score:not([hidden]) .go-sets', text: '2 : 1' },
      { state: 'rematch-available', selector: '#online-end .board-foot .left #oe-leave', text: key('online.end.leave'), absent: '#online-end .pclose' },
      { state: 'ranked-no-rematch', selector: '#oe-rematch:disabled', act: () => patchOnline({ connectionAlive: true }, { policy: RANKED, rematch: { mine: false }, error: null }) },
      { state: 'ranked-no-rematch', selector: '#oe-note', text: key('online.end.rankedNote') },
      { state: 'rematch-requested', selector: '#oe-rematch:disabled', text: key('online.end.waiting'), act: () => patchOnline({}, { rematch: { mine: true } }) },
      { state: 'connection-lost', selector: '#oe-newroom:not([hidden])', act: () => patchOnline({ connectionAlive: false }, { rematch: { mine: false } }) },
      { state: 'error-note', selector: '#oe-note', text: key('online.err.room-expired'), act: () => patchOnline({ connectionAlive: true }, { error: 'room-expired' }) },
      { state: 'no-rewards-notice', selector: '#oe-rematch', absent: '#oe-rewards', act: () => patchOnline({ connectionAlive: true, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { on: true, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 } } }, { error: null }) },
      { state: 'match-lost', ...title('online.end.title.loss'), act: () => patchOnline({ side: 1 }, { error: null }) },
      { state: 'match-lost', selector: '#online-end .go-score:not([hidden])' },
      { state: 'aborted', ...title('online.end.title.void'), act: both(court('play'), () => patchOnline({ side: 0, endReason: 'disconnected', connectionAlive: false, message: t('online.msg.disconnected') }, { policy: UNRATED })) },
      { state: 'aborted', selector: '#oe-newroom:not([hidden])', text: key('online.end.newRoom') },
      { state: 'aborted', selector: '#online-end .go-score[hidden]' },
      // Last state: tests/ui-library/rating-row-narrow.spec.ts measures the row after the verify run.
      { state: 'ranked-rated', selector: '#oe-rating:not([hidden]) .delta', text: '+18', act: both(court('over'), () => patchOnline({ side: 0, endReason: 'over', message: '', connectionAlive: true, rating: { kind: 'rated', before: 1012, after: 1030, provisional: false } }, { policy: RANKED, rematch: { mine: false }, error: null })) },
      { state: 'ranked-rated', selector: '#oe-rating .rv[data-n="after"]', text: '1030' },
      { state: 'ranked-rated', ...title('online.end.title.win') },
    ], 'online-end.ts'),
  overlay('online-end-ranked-mode', 'Online end · Ranked Classic and Turbo', 'The result of a ranked match on a server with two ranked modes (#2926): a pill names the mode, the row shows the rating change of this mode only, and the button starts another search in it.', ['end'],
    { ...played, account: 'signed-in', online: { phase: 'ended', connectionAlive: true, endReason: 'over', rating: { kind: 'rated', before: 1012, after: 1031, provisional: false }, conn: { policy: RANKED, rankedMode: 'classic' } } }, (['Classic', 'Turbo'] as const).flatMap(name => [
      { state: name.toLowerCase(), selector: '#oe-mode:not([hidden])', text: () => `${t('menu.online.ranked')} ${t(`menu.online.ranked${name}`)}`, act: () => patchOnline({}, { rankedMode: name.toLowerCase() as RankedMode }) },
      { state: name.toLowerCase(), selector: '#oe-rating .delta', text: '+19' },
      { state: name.toLowerCase(), selector: '#oe-rematch:not(:disabled)', text: named('online.end.againIn', name) },
    ]), 'online-end.ts'),
  overlay('online-end-ranked', 'Online end · Nochmal Ranked', 'After a ranked match, signed in: the locked Rematch becomes Nochmal Ranked, which leaves the pairing and starts a new ranked search (emits online.leave, online.ranked). The no-rematch note is hidden then (maintainer, #1425). Signed out it stays the locked Rematch with the note (online-end, ranked-no-rematch).', ['end'],
    { ...played, account: 'signed-in', online: { phase: 'ended', connectionAlive: true, endReason: 'over', conn: { policy: RANKED } } }, [
      { state: 'ranked-again', selector: '#oe-rematch:not(:disabled):not([hidden])', text: key('online.end.rankedAgain') },
      { state: 'ranked-again', ...title('online.end.title.win') },
      { state: 'ranked-again', selector: '#oe-note[hidden]' },
      { state: 'ranked-again', selector: '#oe-newroom[hidden]' },
    ], 'online-end.ts'),
  // Add friend (#2326): a signed-in player against an account opponent whose public id the server confirmed for the match.
  {
    ...overlay('online-end-friend', 'Online end · Add friend', 'Signed in, against an account opponent whose public id the server confirmed for this match: Add friend under the rating sends a request (emits friends.send). Then the button reads Request sent; a refusal names its reason beside the disabled button. From the friends list: an opponent already a friend gets no button, and a request already out reads Request sent. Hidden for a guest and for an opponent without a confirmed id (the other online-end cases). The Tab ring keeps Rematch first.',
      ['end'], { ...played, account: 'signed-in', online: { phase: 'ended', connectionAlive: true, endReason: 'over', conn: { policy: UNRATED } } }, [
        { state: 'add-friend', selector: '#oe-friend-row:not([hidden]) #oe-friend:not(:disabled)', role: 'button', text: key('screens.friends.add') },
        { state: 'friend-sent', selector: '#oe-friend:disabled', text: key('screens.friends.sent'), act: () => click('#oe-friend') },
        { state: 'friend-refused', selector: '#oe-friend-note', text: key('screens.friends.refusal.cooldown'), also: '#oe-friend:disabled', act: async () => {
          friendAnswer = { ok: false, error: 'cooldown' }; friendFor = 'MalikPublicId000000002'; cur().render(); click('#oe-friend'); await Promise.resolve(); await Promise.resolve();
        } },
        // From the friends list: an opponent already a friend gets no button, a request already out reads Request sent.
        { state: 'already-friends', selector: '#oe-friend-row[hidden]', also: '#oe-rematch:not([hidden])', act: friendListed('friends') },
        { state: 'request-out', selector: '#oe-friend-row:not([hidden]) #oe-friend:disabled', text: key('screens.friends.sent'), act: friendListed('outgoing') },
      ], 'online-end.ts'),
    async mount(fixture) {
      friendList = { status: 'ready', reply: { friends: [], incoming: [], outgoing: [], allowRequests: true }, pending: [] };
      await mountOverlays(fixture, { ...played, account: 'signed-in', online: { phase: 'ended', connectionAlive: true, endReason: 'over', conn: { policy: UNRATED } }, friends: friendList }, ['end']);
      friendAnswer = { ok: true, result: 'sent' }; friendFor = 'MalikPublicId000000001';
      const { ctx, render } = cur();
      cloudOf(ctx).friendOffer = { publicId: () => friendFor, send: async id => { fixture.emit({ name: 'friends.send', value: id }); return friendAnswer; } };
      render();
    },
  },
];
// ---------------------------------------------------------------- Search indicator (#1719): one pill over every screen
type QuickBarBackdrop = 'match' | 'game-over' | 'home' | 'card';
/**
 * The indicator over a settled match (the real HUD and toolbar of canvas-hud), over the real result board of that match,
 * over the real home screen with its toolbar, or over a real menu card (settings) with its title ribbon.
 */
async function mountQuickBar(fixture: Parameters<LibraryCase['mount']>[0], options: ServiceOptions, backdrop: QuickBarBackdrop): Promise<void> {
  const [barMod, svc, { scoreBlockBox }, { fitView }] = await Promise.all([
    import('../../../src/ui/screens/online-quick-bar'), serviceModel(fixture, options), import('../../../src/render/hud'), import('../../../src/render/view'),
  ]);
  let scoreBox: (() => ReturnType<typeof scoreBlockBox>) | undefined;
  if (backdrop === 'match' || backdrop === 'game-over') {
    const { toolbar, sets } = await (await import('./canvas')).mountMatchBackdrop(fixture);
    // The backdrop draws the full-size HUD (no hudSize), as the box does with `undefined`.
    scoreBox = () => scoreBlockBox(fitView, undefined, sets, toolbar.bounds());
    if (backdrop === 'game-over') {
      // The bot match just ended: the real result board; the pill and the toast stack keep its ribbon clear (#1719).
      const { mountGameOver } = await import('../../../src/ui/screens/game-over');
      const query = svc.ctx.query as { -readonly [K in keyof typeof svc.ctx.query]: (typeof svc.ctx.query)[K] };
      query.phase = 'over';
      query.matchScore = { sets: [1, 0], setScores: [[15, 11]], stats: { longest: 4, smashes: [2, 0], faults: [0, 1] }, result: { givenUp: false, giver: null, winner: 0 } };
      mountGameOver(svc.ctx).render();
    }
  } else if (backdrop === 'card') {
    // A menu card with its title ribbon: the card starts under the pill while it shows (#1719).
    const [{ mountSettings }, { settingsFixture, settingsBindings }] = await Promise.all([
      import('../../../src/ui/screens/settings'), import('../fixtures'),
    ]);
    const model = settingsFixture(fixture, 'default');
    const settings = mountSettings(fixture.card, model.ctx, undefined, settingsBindings);
    model.ctx.router.register(settings.def, settings.el);
    model.rerender(settings.render);
    showToolbar(model.ctx);
    settings.show({ kind: 'screen', screen: 'm-step1', profileIdentity: null });
  } else {
    const { updateProfileButton } = await import('../../../src/ui/screens/profile');
    const home = mountHomeMenu(svc.ctx, menuRoot());
    svc.ctx.router.show('m-step1');
    if (svc.ctx.session.profile) updateProfileButton(svc.ctx.session.profile, 1450);
    home.render();
    // The home has no match to return to; the app hides the menu button here and shows the settings.
    document.getElementById('menubtn')!.classList.add('hidden');
    showToolbar(svc.ctx);
  }
  const bar = barMod.mountOnlineQuickBar({ ...svc.ctx, scoreBox });
  const render = (): void => bar.render();
  svc.setRender(render);
  render();
  setCurrent({ ...svc, render });
  // The app renders the bar every frame; here the frame after a resize, when the backdrop has its new fit.
  window.addEventListener('resize', () => requestAnimationFrame(render));
}
// Opens on the found state, as before #1719 (t4.spec.ts plays it); the states switch between both.
const QUICK = { quick: true, background: true, acceptLeft: 12, role: 'host' as const };
const barStates: StateExpectation[] = [
  { state: 'searching', selector: '#online-quick-bar:not([hidden]) #oq-text', text: key('online.bar.searching'), act: () => patchOnline({}, { acceptLeft: null, searchSince: performance.now() - 65000 }) },
  { state: 'searching', selector: '#oq-elapsed:not([hidden])', text: '1:05' },
  { state: 'searching', selector: '#oq-cancel:not([hidden])', absent: '#oq-play:not([hidden])' },
  { state: 'found', selector: '#oq-play:not([hidden])', text: key('online.bar.play'), act: () => patchOnline({}, { acceptLeft: 12 }) },
  { state: 'found', selector: '#oq-text', text: key('online.bar.found', { name: 'Bo', n: 12 }) },
  { state: 'found', selector: '#oq-elapsed[hidden]' },
];
const quickBar = (id: string, where: string, description: string, options: ServiceOptions, backdrop: QuickBarBackdrop): LibraryCase => ({
  ...decl(id), title: `Search indicator · ${where}`, group: 'Screens', description: `${description} ${NOTE}`,
  sources: [src('online-quick-bar.ts', 'mountOnlineQuickBar / quickBarDock', '#online-quick-bar'), { file: 'src/render/hud.ts', symbol: 'scoreBlockBox' }],
  owners: ['online-quick-bar'], expectations: barStates,
  obligations: [...obligations, 'The search itself and the wait before the bot offer are the online-status cases.'],
  capabilities: {
    match: 'Real indicator over the settled canvas-hud match (score, names, set diamonds, in-match toolbar).',
    'game-over': 'Real indicator over the real game-over board on the settled canvas-hud match.',
    home: 'Real indicator over the real home screen and its toolbar; the scene backdrop is the frozen noon fixture.',
    card: 'Real indicator over the real settings card and its toolbar; the scene backdrop is the frozen noon fixture.',
  }[backdrop],
  mount: fixture => mountQuickBar(fixture, options, backdrop),
});
const quickBarCases: LibraryCase[] = [
  quickBar('online-quick-bar', 'over a match', 'A quick-match search running in the background during a bot match: a small pill at the top, in the corner beside the score where it fits (landscape, desktop), else centred under the score (portrait). States: searching (pulsing dot, X cancels), found (the opponent and the seconds left, Play).',
    { sessionMode: 'bot', online: { conn: QUICK } }, 'match'),
  quickBar('online-quick-bar-home', 'over the home screen', 'The same pill in front of the home screen and every menu: centred under the top control row, clear of the profile pill, the gold, the settings and the news icons. A toast starts under it while it shows.',
    { profile: true, sessionMode: 'bot', online: { conn: QUICK } }, 'home'),
  quickBar('online-quick-bar-game-over', 'over the game-over board', 'The bot match has ended while the search runs. Docked under the score (portrait), the result board and the toast stack start under the pill, so its ribbon stays readable; docked in the corner (landscape) nothing moves.',
    { profile: true, sessionMode: 'bot', online: { conn: QUICK } }, 'game-over'),
  quickBar('online-quick-bar-card', 'over a menu card', 'The pill in front of a menu card (here settings): the card starts under the pill, so its title ribbon stays clear; the toasts start under it too.',
    { profile: true, sessionMode: 'bot', online: { conn: QUICK } }, 'card'),
];

/** Every way a session ends, over a court the simulation already played out (fixture 2:1 for the local side): only a settled `over` counts it. */
const ending = (endReason: string, message: () => string, rest: Record<string, unknown> = {}) => (): void =>
  patchOnline({ endReason, message: message(), forfeitWinner: null, afkEnd: null, connectionAlive: endReason === 'over', ...rest });
const reasonOverlays: LibraryCase[] = [
  overlay('online-end-reasons', 'Online end · every end reason after the court reached over', 'The simulation reaches over before the deciding checkpoint is verified (#1652 review). Only a session that ended over counts the court result (Sieg!, set score); a desync, a lost link, an abandon or a give-up in that window drop it and the board reads Ungewertet with no set score. A pause forfeit and an agreed AFK end name their own winner.', ['end'],
    { ...played, online: { phase: 'ended', connectionAlive: true, endReason: 'over' } }, [
      { state: 'over', ...title('online.end.title.win'), act: ending('over', () => '') },
      { state: 'over', selector: '#online-end .go-score:not([hidden]) .go-sets', text: '2 : 1' },
      { state: 'desync', ...title('online.end.title.void'), act: ending('desync', () => t('online.msg.desync', { tick: 900 })) },
      { state: 'desync', selector: '#online-end .go-score[hidden]' },
      { state: 'desync', selector: '#oe-note', text: () => t('online.msg.desync', { tick: 900 }) },
      { state: 'disconnected', ...title('online.end.title.void'), act: ending('disconnected', () => t('online.msg.disconnected')) },
      { state: 'disconnected', selector: '#online-end .go-score[hidden]' },
      { state: 'abandoned', ...title('online.end.title.void'), act: ending('abandoned', () => t('online.msg.abandoned')) },
      { state: 'left', ...title('online.end.title.void'), act: ending('left', () => t('online.msg.left')) },
      { state: 'gaveUp', ...title('online.end.title.void'), act: ending('gaveUp', () => '', { departureEnd: null }) },
      { state: 'gaveUp', selector: '#oe-note', text: key('online.end.gaveUp.none') },
      { state: 'peerGaveUp', ...title('online.end.title.void'), act: ending('peerGaveUp', () => '', { departureEnd: null }) },
      { state: 'peerGaveUp', selector: '#oe-note', text: key('online.end.peerGaveUp.none') },
      { state: 'scoreless', ...title('online.end.title.void'), act: ending('scoreless', () => t('online.msg.scoreless')) },
      { state: 'simultaneous', ...title('online.end.title.void'), act: ending('simultaneous', () => t('online.msg.simultaneous')) },
      { state: 'forfeit', ...title('online.end.title.win'), act: ending('forfeit', () => t('online.msg.forfeit', { name: 'Ada' }), { forfeitWinner: 0 }) },
      { state: 'forfeit', selector: '#online-end .go-score[hidden]' },
      { state: 'afk', ...title('online.end.title.loss'), act: ending('afk', () => '', { afkEnd: { kind: 'scored', winner: 1, basis: 'points', sets: [0, 1], score: [6, 15] } }) },
    ], 'online-end.ts'),
];
const departureOverlays: LibraryCase[] = [
  overlay('online-end-departure', 'Online end · opponent left', 'A departure after a point awards the remaining player a win at the current score; the leaver loses.', ['end'],
    { ...base, online: { phase: 'ended', connectionAlive: false, departureEnd: { winner: 0, sets: [0, 0], score: [1, 3] } } }, [
      { state: 'departure-win', selector: '#oe-note', text: key('online.end.departure.win') },
      { state: 'departure-win', ...title('online.end.title.win') },
      { state: 'departure-win', selector: '#online-end .go-score[hidden]' },
      { state: 'departure-win', selector: '#oe-note', text: key('online.end.departure.score', { sets: '0:0', score: '1:3' }) },
      { state: 'departure-loss', selector: '#oe-note', text: key('online.end.departure.lose'), act: () => patchOnline({ departureEnd: { winner: 1, sets: [0, 0], score: [1, 3] } }) },
      { state: 'departure-loss', ...title('online.end.title.loss') },
    ], 'online-end.ts'),
];
/** A give-up (#2412) as the end board reads it: `gaveUp` is this side, `peerGaveUp` the other; the link stays open. */
const gaveUp = (endReason: 'gaveUp' | 'peerGaveUp', departureEnd: { winner: 0 | 1; sets: [number, number]; score: [number, number] } | null, conn: Record<string, unknown> = {}) => (): void =>
  patchOnline({ endReason, message: '', connectionAlive: true, forfeitWinner: null, afkEnd: null, departureEnd }, { policy: UNRATED, rematch: { mine: false, theirs: false }, error: null, ...conn });
const giveUpOverlays: LibraryCase[] = [
  overlay('online-end-give-up', 'Online end · give up', 'The end board after a give-up, for both players: the leaver reads the loss (or that nothing is paid before the first point), the staying player reads the win (or that nothing counts). The link stays open, so an unranked match offers the rematch to each side; a ranked one keeps its locked Rematch.', ['end'],
    { ...base, online: { phase: 'ended', connectionAlive: true, endReason: 'gaveUp', departureEnd: { winner: 1, sets: [0, 0], score: [1, 3] } } }, [
      { state: 'gave-up-points', selector: '#oe-note', text: key('online.end.gaveUp.lose') },
      { state: 'gave-up-points', selector: '#oe-note', text: key('online.end.departure.score', { sets: '0:0', score: '1:3' }) },
      { state: 'gave-up-points', ...title('online.end.title.loss') },
      { state: 'gave-up-points', selector: '#oe-rematch:not(:disabled):not([hidden])' },
      { state: 'gave-up-nothing', selector: '#oe-note', text: key('online.end.gaveUp.none'), act: gaveUp('gaveUp', null) },
      { state: 'gave-up-nothing', ...title('online.end.title.void') },
      { state: 'peer-gave-up-win', selector: '#oe-note', text: key('online.end.peerGaveUp.win'), act: gaveUp('peerGaveUp', { winner: 0, sets: [0, 0], score: [1, 3] }) },
      { state: 'peer-gave-up-win', ...title('online.end.title.win') },
      { state: 'peer-gave-up-win', selector: '#oe-rematch:not(:disabled):not([hidden])' },
      { state: 'peer-gave-up-nothing', selector: '#oe-note', text: key('online.end.peerGaveUp.none'), act: gaveUp('peerGaveUp', null) },
      { state: 'peer-gave-up-nothing', ...title('online.end.title.void') },
      { state: 'gave-up-rematch-asked', selector: '#oe-rematch:disabled', text: key('online.end.waiting'), act: gaveUp('gaveUp', { winner: 1, sets: [0, 0], score: [1, 3] }, { rematch: { mine: true, theirs: false } }) },
      { state: 'gave-up-ranked', selector: '#oe-rematch:disabled', text: key('online.end.rematch'), act: gaveUp('gaveUp', { winner: 1, sets: [0, 0], score: [1, 3] }, { policy: RANKED }) },
      { state: 'gave-up-ranked', selector: '#oe-note', text: key('online.end.rankedNote') },
    ], 'online-end.ts'),
];
const afkSide = (warning: boolean, left: number) => ({ warning, left });
const afk = (self: boolean, other: boolean, rest: Record<string, unknown> = {}) => () => patchOnline({ phase: 'playing', pauseLeft: 0, pauseHeld: false, pauseRemote: null, afkEnd: null, ...rest, afk: [afkSide(self, 20), afkSide(other, 12)] });
const afkOverlays: LibraryCase[] = [
  overlay('online-afk-warning', 'Online AFK · inactivity warnings', 'The warning line over a running match: you are inactive, the other side is inactive, both, and a pause that the sooner AFK countdown owns. The words sit in a live region, the ticking count is silent.', ['pause'],
    { ...base, online: { phase: 'playing', afk: [afkSide(true, 20), afkSide(false, 0)] } }, [
      { state: 'self', selector: '#op-afk:not([hidden]) #op-afk-text', text: key('online.afk.self') },
      { state: 'self', selector: '#op-afk-count', text: key('online.afk.count', { n: 20 }) },
      { state: 'self', ...ribbon('online.pause.title.afk') },
      { state: 'other', selector: '#op-afk-text', text: key('online.afk.other', { name: 'Bo' }), act: afk(false, true) },
      { state: 'both', selector: '#op-afk-text', text: key('online.afk.self'), act: afk(true, true) },
      { state: 'both', selector: '#op-afk-text', text: key('online.afk.other', { name: 'Bo' }) },
      { state: 'paused-owned', selector: '#op-afk:not([hidden])', act: both(afk(true, false, { phase: 'paused-local', pauseLeft: 45 }), card(true)) },
      { state: 'paused-owned', selector: withCard },
      { state: 'paused-owned', selector: '#op-note', text: key('online.pause.local') },
      { state: 'hidden', selector: '#op-afk[hidden]', act: both(card(false), afk(false, false)) },
    ], 'online-pause.ts'),
  overlay('online-end-afk', 'Online end · agreed AFK result', 'The end overlay after an inactivity end: a scored win or loss with the agreed sets and points, and the two unscored endings (nothing played, simultaneous).', ['end'],
    { ...base, online: { phase: 'ended', connectionAlive: true, afkEnd: { kind: 'scored', winner: 0, basis: 'sets', sets: [2, 0], score: [15, 8] } } },
     [
      { state: 'scored-win', selector: '#oe-note:not([hidden])', text: key('online.end.afk.win') },
      { state: 'scored-win', ...title('online.end.title.win') },
      { state: 'scored-win', selector: '#oe-note', text: key('online.end.afk.score', { sets: '2:0', score: '15:8' }) },
      { state: 'scored-loss', selector: '#oe-note', text: key('online.end.afk.lose', { name: 'Bo' }), act: () => patchOnline({ afkEnd: { kind: 'scored', winner: 1, basis: 'points', sets: [0, 2], score: [6, 15] } }) },
      { state: 'scored-loss', ...title('online.end.title.loss') },
      { state: 'unscored-untouched', selector: '#oe-note', text: key('online.end.afk.untouched'), act: () => patchOnline({ afkEnd: { kind: 'unscored', reason: 'untouched' } }) },
      { state: 'unscored-untouched', ...title('online.end.title.void') },
      { state: 'unscored-simultaneous', selector: '#oe-note', text: key('online.end.afk.tie'), act: () => patchOnline({ afkEnd: { kind: 'unscored', reason: 'simultaneous' } }) },
    ], 'online-end.ts'),
];
function patchOnline(rest: Record<string, unknown>, conn: Record<string, unknown> = {}): void {
  const { online, render } = cur();
  Object.assign(online, rest); Object.assign(online.conn, conn);
  render();
}
void click;

const EVENT = weeklyEventAt(Date.parse('2026-11-12T12:00:00Z'));
const eventName = () => t(EVENT.nameKey);
const eventPills = (): string[] => ruleChanges(eventRuleInputs(EVENT, 'online')).map(p => p.label);
const eventCases: LibraryCase[] = [
  status('online-event-status', 'Online event · search, empty queue and found', 'Captured event identity remains visible while searching and after pairing; empty queues offer explicit Standard quick match and bot choices.', [
    { state: 'event-search', selector: '#os-title', text: eventName },
    { state: 'event-search', selector: '#os-standard[hidden]' },
    { state: 'event-no-opponent', selector: '#os-bot:not([hidden])', act: () => patchOnline({}, { alternatives: true }) },
    { state: 'event-no-opponent', selector: '#os-title', text: eventName },
    { state: 'event-no-opponent', selector: '#os-standard:not([hidden])', text: key('event.standardQuick') },
    { state: 'event-found', selector: '#os-title', text: eventName, act: () => patchOnline({}, { phase: 'found', role: 'host', quick: false }) },
    { state: 'event-found', selector: '#os-standard[hidden]' },
    // One pill per event rule that differs from the default (#1623 AC-5); a factor of 1 has none.
    { state: 'event-found', selector: '#os-rules .pill:first-child', text: () => eventPills()[0] },
    { state: 'event-found', selector: '#os-rules .pill:last-child', text: () => eventPills().at(-1)!, absent: `#os-rules .pill:nth-child(${eventPills().length + 1})` },
  ], { online: { playlist: EVENT, conn: { phase: 'waiting', role: 'host', quick: true } } }),
  overlay('online-event-bar', 'Online event · background search and acceptance', 'The captured playlist name stays on the background search and opponent-acceptance bar.', ['bar'],
    { sessionMode: 'bot', online: { playlist: EVENT, conn: { phase: 'waiting', quick: true, background: true, role: 'host' } } }, [
      { state: 'event-background', selector: '#oq-text', text: eventName },
      { state: 'event-accept', selector: '#oq-text', text: eventName, act: () => patchOnline({}, { acceptLeft: 12, phase: 'found' }) },
      { state: 'event-accept', selector: '#oq-play:not([hidden])' },
    ], 'online-quick-bar.ts'),
  ...[false, true].map(expired => overlay(`online-event-end${expired ? '-expired' : ''}`, `Online event · ${expired ? 'new event consent' : 'same-week rematch'}`, 'Read-only current name and full rules precede the explicit rematch action. A running match retains its original descriptor.', ['end'],
    { ...played, eventClock: expired ? EVENT.endsAt : EVENT.endsAt - 1, online: { playlist: EVENT, phase: 'ended', connectionAlive: true, endReason: 'over' } }, [
      { state: expired ? 'event-new-week' : 'event-rematch', selector: '#oe-rematch:enabled', text: () => t(expired ? 'event.playNew' : 'online.end.rematch') },
      // The event's name and its full rules as pills sit above the footer (#1624); the board shows the result first.
      { state: expired ? 'event-new-week' : 'event-rematch', selector: '#online-end .oe-event:not([hidden]) .oe-event-name', text: () => t((expired ? weeklyEventAt(EVENT.endsAt) : EVENT).nameKey) },
      { state: expired ? 'event-new-week' : 'event-rematch', selector: '#online-end .oe-event .rule-pills .pill:first-child', text: () => ruleLabels(eventRuleInputs(expired ? weeklyEventAt(EVENT.endsAt) : EVENT, 'online'))[0]! },
      { state: expired ? 'event-new-week' : 'event-rematch', ...title('online.end.title.win') },
    ], 'online-end.ts')),
];

// ---------------------------------------------------------------- Rating change (#1424)
const RATING_STATES = ['gain', 'loss', 'first', 'provisional', 'pending', 'unrated', 'unknown'] as const;
const RATING_OF: Record<(typeof RATING_STATES)[number], OnlineRating | null> = {
  gain: { kind: 'rated', before: 1012, after: 1030, provisional: false }, loss: { kind: 'rated', before: 1030, after: 1016, provisional: false },
  first: { kind: 'rated', before: null, after: 1000, provisional: true }, provisional: { kind: 'rated', before: 980, after: 1004, provisional: true },
  pending: null, unrated: { kind: 'unrated' }, unknown: { kind: 'unknown' },
};
const ratingCase: LibraryCase = {
  ...decl('rating-change'), presentation: 'atom', title: 'Rating change · the row of a ranked end screen', group: 'Controls',
  description: 'The one element that shows the rating step after a ranked match: a gain, a loss, a first rating, a provisional rating, still being checked, no change (also a ranked match that moved no rating) and unknown (the leaver, or no step from the server). Digits only appear for gain, loss, first and provisional.',
  sources: [{ file: 'src/ui/components/rating-change.ts', symbol: 'ratingRowModel / renderRatingChange', selector: '.rating' }], owners: ['rating-change'],
   obligations: ['The row sits on the end overlay; its place there is the online-end case.'],
  capabilities: 'Production ratingRowModel() and renderRatingChange() over each outcome.',
  expectations: [
    { state: 'gain', selector: '[data-rating="gain"] .rv[data-n="before"]', text: '1012' },
    { state: 'gain', selector: '[data-rating="gain"] .rv[data-n="after"]', text: '1030' },
    { state: 'gain', selector: '[data-rating="gain"] .delta:not(.neg)', text: '+18' },
    { state: 'loss', selector: '[data-rating="loss"] .delta.neg', text: '\u221214' },
    { state: 'first', selector: '[data-rating="first"]', text: () => t('online.rating.first') },
    { state: 'first', selector: '[data-rating="first"] .lb-prov' }, { state: 'first', selector: '[data-rating="first"] .rv[data-n="after"]', text: '1000', absent: '[data-rating="first"] .delta' },
    { state: 'provisional', selector: '[data-rating="provisional"] .lb-prov', text: '?' },
    { state: 'provisional', selector: '[data-rating="provisional"] .delta', text: '+24' },
    { state: 'pending', selector: '[data-rating="pending"]', text: key('online.rating.pending') },
    { state: 'unrated', selector: '[data-rating="unrated"]', text: key('online.rating.noChange') },
    { state: 'unknown', selector: '[data-rating="unknown"]', text: key('online.rating.unknown') },
  ],
  async mount({ card }) {
    const { ratingRowModel, renderRatingChange } = await import('../../../src/ui/components/rating-change');
    const root = specimen(card, 'ratingChange');
    for (const name of RATING_STATES) {
      const cell = document.createElement('div'); cell.dataset.rating = name; cell.style.margin = '6px 0';
      const row = document.createElement('div'); row.className = 'rating'; cell.append(row); root.append(cell);
      renderRatingChange(row, ratingRowModel(true, RATING_OF[name]));
    }
  },
};

// ---------------------------------------------------------------- Rule pills (#1623)
const PILL_RULES: Record<'none' | 'turbo' | 'best-of' | 'custom', RuleInputs> = {
  none: QUICK_RULES, turbo: { ...QUICK_RULES, turbo: true }, 'best-of': { ...QUICK_RULES, setsMode: 5 },
  custom: { ...QUICK_RULES, custom: { on: true, speed: 1.5, sets: 3, points: 21, deuce: false, gravity: 0.7, ball: 1.6, touches: 99, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 } },
};
const rulePillsCase: LibraryCase = {
  ...decl('rule-pills'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Rule pills · changed rules and the tournament rule line', group: 'Controls',
  description: 'Display-only pills (24 px, no control) for the rules that differ from the default: none for the default rules, Turbo, Best of 5, and every custom rule changed at once. A rule with a menu drawing carries it. The tournament rule line (#1667) shows all seven base Custom rules (net height, bounce and wobble size join only when changed) and marks the changed ones: all Standard, two changed, and every rule changed in German at a phone board width.',
  sources: [{ file: 'src/ui/components/rule-pills.ts', symbol: 'ruleChanges / customRulePills / rulePills', selector: '.rule-pills .pill' }], owners: ['rule-pills'],
  obligations: ['The pills sit on the online status board; their place there is the online-status-phases case (found). The tournament line sits on the tournament setup (rules-custom) and the bracket (custom-rules).'],
  capabilities: 'Production ruleChanges(), customRulePills() and rulePills() over each rule set; the caption above each row names the fixture.',
  expectations: [
    { state: 'none', selector: '[data-rules="none"] .rule-pills', absent: '[data-rules="none"] .pill' },
    { state: 'turbo', selector: '[data-rules="turbo"] .pill', text: key('online.rule.turbo') },
    { state: 'turbo', selector: '[data-rules="turbo"] .pill .inline-icon svg[aria-hidden="true"]' },
    { state: 'best-of', selector: '[data-rules="best-of"] .pill', text: key('online.rule.bestOf', { n: 5 }) },
    { state: 'custom', selector: '[data-rules="custom"] .pill:nth-child(7)', text: key('online.rule.touches', { n: '∞' }) },
    { state: 'all-standard', selector: '[data-rules="all-standard"] .pill:nth-child(7)', absent: '[data-rules="all-standard"] .pill.changed' },
    { state: 'some-changed', selector: '[data-rules="some-changed"] .pill:nth-child(3).changed', text: key('menu.setup.to', { n: 21 }) },
    { state: 'some-changed', selector: '[data-rules="some-changed"] .pill:nth-child(2):not(.changed)' },
    { state: 'long-locale', selector: '[data-rules="long-locale"] .pill:nth-child(7).changed', text: 'Berührungen ∞' },
    // Golden point drops points and lead, so the five remaining base pills come first, then the late rules in order.
    { state: 'late-rules', selector: '[data-rules="late-rules"] .pill:nth-child(6).changed', text: key('menu.setup.golden') },
    { state: 'late-rules', selector: '[data-rules="late-rules"] .pill:nth-child(10).changed', text: key('online.rule.jump', { n: 1.25 }) },
  ],
  async mount({ card }) {
    const [{ customRulePills, ruleChanges, rulePills }, { setLang }] = await Promise.all([import('../../../src/ui/components/rule-pills'), import('../../../src/i18n')]);
    const root = specimen(card, 'rulePills');
    const cell = (name: string, html: string, width?: string): void => {
      const box = document.createElement('div'); box.dataset.rules = name; box.style.margin = '10px 0';
      const caption = document.createElement('small'); caption.textContent = name; caption.style.display = 'block';
      const row = document.createElement('div'); row.className = 'rule-pills'; row.innerHTML = html;
      if (width) Object.assign(row.style, { width, justifyContent: 'flex-start' });
      box.append(caption, row); root.append(box);
    };
    for (const [name, rules] of Object.entries(PILL_RULES)) cell(name, rulePills(ruleChanges(rules)));
    // The tournament rule line (#1667): all seven base Custom rules (net height, bounce and wobble size join only when changed), changed ones marked; German at the 320 px phone's board width.
    cell('all-standard', rulePills(customRulePills(CUSTOM_DEFAULT)));
    cell('some-changed', rulePills(customRulePills({ ...CUSTOM_DEFAULT, on: true, points: 21, gravity: 0.7 })));
    const lang = getLang();
    setLang('de'); cell('long-locale', rulePills(customRulePills(PILL_RULES.custom.custom)), '272px'); setLang(lang);
    // Golden point drops the points and lead pills; time limit, catch-up, speed-up rally and jump power join only while set (#1694 to #1698).
    cell('late-rules', rulePills(customRulePills({ ...CUSTOM_DEFAULT, on: true, golden: true, time: 90, catchup: true, speedup: true, jump: 1.25 })));
  },
};

export const online: LibraryCase[] = [lobby, lobbySpectators, relayCase, ...statusCases, rankedCase, rankedModeCase, ...overlayCases, ...quickBarCases, ...afkOverlays, ...departureOverlays, ...giveUpOverlays, ...reasonOverlays, ...eventCases, ratingCase, rulePillsCase];

declare global { interface Window { __onlineStatusFixture?: { alternatives(): void }; __onlineEventFixture?: { rollover(refresh?: boolean): void }; __onlineOverlayFixture?: { phase(name: string): void; menu(open: boolean): void } } }

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = online;
