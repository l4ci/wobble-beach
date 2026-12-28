import type {} from '../match-viewers-fixture';
import type { WatchLook, WatchMatch } from '@wobble/shared/protocol';
import { t, type TextKey } from '../../../src/i18n';
import type { LiveMatchesView, LiveMatchView, LiveWatchUi } from '../../../src/ui/contracts/live-watch';
import { click } from '../acts';
import { cardRoot, screenSrc as src } from '../case-setup';
import { serviceModel, type ServiceOptions } from '../net-fixture';
import { weeklyEventPorts } from '../screen-fixture';
import type { FixtureContext, LibraryCase, StateExpectation } from '../types';
import { decl } from './watch.decl';
export { order } from './watch.decl';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const menuRoot = (): HTMLElement => document.getElementById('menu')!;
const NOTE = 'View fixture: the running matches come from a controlled port, nothing is loaded and no match is simulated.';

const look = (name: string, country: string, color: string, ...parts: string[]): WatchLook => ({ name, country, color, ball: 'classic', skin: { id: 'bumps', parts } });
const match = (id: string, kind: WatchMatch['kind'], score: [number, number], viewers: number, looks: [WatchLook, WatchLook], full = false): WatchMatch => ({ id, kind, looks, score, viewers, full });
/** Every kind of match, two very long names, and one without a free place. */
const matches = (): WatchMatch[] => [
  match('m1', 'quick', [12, 9], 23, [look('Marlin', 'DE', 'Orange'), look('Skipper', 'NL', 'Blau')]),
  match('m2', 'ranked', [18, 20], 4, [look('Coral', 'FR', 'Pink'), look('Ocean', 'ES', 'Grün')]),
  match('m3', 'event', [3, 1], 100, [look('Sunny', 'IT', 'Gelb'), look('Pebble', 'PL', 'Lila')], true),
  match('m4', 'quick', [0, 0], 0, [look('Wilhelmina Sandburg', 'AT', 'Türkis'), look('Bartholomew Wave', 'GB', 'Rot')]),
];
const READY: LiveMatchesView = { state: 'ready', offered: true, running: 4, matches: matches(), full: false };
const EMPTY: LiveMatchesView = { state: 'ready', offered: true, running: 0, matches: [], full: false };

let patch: { list(next: Partial<LiveMatchesView>): void; match(next: Partial<LiveMatchView>): void } | null = null;
const act = () => { if (!patch) throw new Error('No live fixture is mounted'); return patch; };

/** A controlled port: what the player asks for is emitted, and a full match says so. */
function livePort(fixture: FixtureContext, list: LiveMatchesView, watched: LiveMatchView | null, render: () => void): LiveWatchUi {
  const emit = (name: string, value?: unknown): void => fixture.emit({ name, value });
  const port = {
    list, match: watched, want: () => {}, refresh: () => {}, retry: () => emit('watch.retry'), open: (id: string) => emit('watch.open', id), others: () => emit('watch.list'),
    noPlace: () => { port.list = { ...port.list, full: true }; emit('watch.noPlace'); }, again: () => emit('watch.again'), close: () => emit('watch.close'),
  };
  patch = {
    list: next => { port.list = { ...port.list, ...next }; render(); },
    match: next => { port.match = { ...port.match!, ...next }; render(); },
  };
  return port;
}
const actionsFor = (fixture: FixtureContext, svc: Awaited<ReturnType<typeof serviceModel>>): void => {
  (svc.ctx.actions as { openWatchList(): void }).openWatchList = () => fixture.emit({ name: 'watch.list' });
};

/** As in the game: no match to return to, so its menu button is away. */
const noMatchBehind = (): void => { document.getElementById('menubtn')!.classList.add('hidden'); };
async function mountStrip(fixture: FixtureContext): Promise<void> {
  const [{ mountModeSelect }, svc] = await Promise.all([import('../../../src/ui/screens/mode-select'), serviceModel(fixture, { account: 'signed-in' })]);
  let renderLive = (): void => {};
  svc.ctx.live = livePort(fixture, READY, null, () => renderLive()); actionsFor(fixture, svc);
  // The banner is on the play screen every week, so the rows are measured with it.
  svc.ctx.weeklyEvent = weeklyEventPorts(fixture, () => Date.parse('2026-11-12T12:00:00Z'));
  const modes = mountModeSelect(menuRoot(), svc.ctx);
  renderLive = modes.renderLive;
  svc.ctx.router.register(modes.def, modes.el); svc.ctx.router.show('m-sub'); modes.render();
  noMatchBehind();
}
async function mountList(fixture: FixtureContext, list: LiveMatchesView, options: ServiceOptions = {}): Promise<void> {
  const [{ mountWatchList }, svc] = await Promise.all([import('../../../src/ui/screens/watch-list'), serviceModel(fixture, { profile: true, ...options })]);
  let render = (): void => {};
  svc.ctx.live = livePort(fixture, list, null, () => render()); actionsFor(fixture, svc);
  (svc.ctx as { screens: unknown }).screens = { onlineStatus: { open: (from: string) => fixture.emit({ name: 'onlineStatus.open', value: from }) } };
  const handle = mountWatchList(cardRoot(), svc.ctx);
  // The disabled Quick-Match belongs to a search that starts while the empty list shows.
  searching = () => { svc.online.conn.phase = 'waiting'; svc.online.conn.quick = true; render(); };
  render = () => handle.render();
  svc.ctx.router.register(handle.def, handle.el); handle.open(); noMatchBehind();
}
let searching = (): void => {};
const LIVE: LiveMatchView = { phase: 'live', looks: matches()[0]!.looks, kind: 'quick', viewers: 23, score: [12, 9], winner: null, rematch: false };
async function mountView(fixture: FixtureContext, watched: LiveMatchView): Promise<void> {
  const [{ mountWatchView }, svc] = await Promise.all([import('../../../src/ui/screens/watch-view'), serviceModel(fixture)]);
  let render = (): void => {};
  svc.ctx.live = livePort(fixture, READY, watched, () => render()); actionsFor(fixture, svc);
  const handle = mountWatchView(menuRoot(), svc.ctx);
  render = () => handle.tick();
  svc.ctx.router.register(handle.def, handle.el); svc.ctx.router.show('m-watch-view'); handle.render(); noMatchBehind();
}

const stripText = (state: string, text: () => string, next?: Partial<LiveMatchesView>): StateExpectation => ({ state, selector: '#mg-online > .online-card > #live-strip:not([hidden]) small', text, ...(next && { act: () => act().list(next) }) });
const stripCase: LibraryCase = {
  ...decl('mode-select-live'), title: 'Mode select · watch live', group: 'Screens',
  description: `The strip under the three Online tiles (#2895) opens the list of running matches (emits watch.list). It says how many matches run, that none runs, that the number loads, or that the server does not answer; it opens the list in each of these. A server with live watching off has no strip. All rows fit at 1280×800, 390×844 and 844×390. ${NOTE}`,
  sources: [{ file: 'src/ui/components/live-strip.ts', symbol: 'mountLiveStrip', selector: '#live-strip' }], owners: ['m-sub'], obligations: [],
  capabilities: 'Real mode-select factory; controlled list port.',
  expectations: [
    stripText('running', key('watch.running', { n: 4 })),
    { state: 'running', selector: '#live-strip strong', text: key('watch.title') },
    stripText('running-one', key('watch.running', { n: 1 }), { running: 1 }),
    stripText('none', key('watch.none'), EMPTY),
    stripText('loading', key('watch.loading'), { state: 'loading' }),
    stripText('failed', key('watch.failed'), { state: 'failed' }),
    { state: 'off', selector: '#mg-online #oc-quick', absent: '#live-strip:not([hidden])', act: () => act().list({ state: 'off', offered: false }) },
  ],
  mount: mountStrip,
};

const listCase = (id: string, title: string, description: string, list: LiveMatchesView, expectations: StateExpectation[], options?: ServiceOptions): LibraryCase => ({
  ...decl(id), title: `Watch live · ${title}`, group: 'Screens', description: `${description} ${NOTE}`, sources: [src('watch-list.ts', 'mountWatchList', '#m-watch')], owners: ['m-watch'],
  obligations: ['The connection to the server and its refresh every 10 seconds are covered by unit and engine tests.'], capabilities: 'Real list factory; controlled list port.',
  expectations, mount: fixture => mountList(fixture, list, options),
});
const card = (id: string, inside = ''): string => `#wl-grid:not([hidden]) > [data-live="${id}"] ${inside}`;
const listCases: LibraryCase[] = [
  listCase('watch-list', 'matches', 'Running matches a player may watch: both wobbles, the score and the number of spectators, the kind of match below the names. A match without a free place is grey and says Full; a tap on it shows the notice above the list. New numbers replace the old ones in place. A match alone stands in the middle.', READY, [
    { state: 'matches', selector: card('m1', '[data-live-open]:not([hidden])') },
    // A ranked match of the Turbo mode (#2926) in place of the Classic one.
    { state: 'ranked-turbo', selector: card('m2', '.rp-sub'), text: key('menu.online.rankedTurboMatch'), act: () => act().list({ matches: matches().map(m => m.id === 'm2' ? { ...m, turbo: true as const, score: [8, 6] as [number, number] } : m) }) },
    { state: 'matches', selector: card('m1', '.live-count b'), text: '23' },
    { state: 'matches', selector: card('m2', '.rp-score'), text: '18:20' },
    { state: 'matches', selector: card('m2', '.rp-sub'), text: key('menu.online.ranked') },
    { state: 'matches', selector: card('m4', '.beach-figure:nth-child(3) > canvas[data-ready]') },
    // A private match of a friend stands first; only friends of its players get it from the server.
    { state: 'private', selector: '#wl-grid > [data-live="m0"]:first-child .rp-sub', text: key('watch.private'), act: () => act().list({ full: false, running: 5, matches: [match('m0', 'private', [7, 5], 2, [look('Juno', 'DE', 'Lila', 'antlers'), look('Reef', 'DK', 'Blau')]), ...matches()] }) },
    { state: 'full-match', selector: '[data-live="m3"][data-full] [data-live-full]:not([hidden])', text: key('watch.full'), absent: '[data-live="m3"] [data-live-open]:not([hidden]), #wl-full:not([hidden])' },
    { state: 'full-notice', selector: '#wl-full:not([hidden])', text: key('watch.fullText'), act: () => click('[data-live="m3"] [data-live-full]') },
    { state: 'refreshed', selector: card('m1', '.rp-score'), text: '13:9', act: () => act().list({ full: false, matches: matches().map(m => m.id === 'm1' ? { ...m, score: [13, 9], viewers: 24 } : m) }) },
    { state: 'single', selector: '#wl-grid > [data-live="m1"]:only-child', act: () => act().list({ full: false, running: 1, matches: matches().slice(0, 1) }) },
  ]),
  listCase('watch-list-empty', 'no match', 'Nobody plays: the own wobble alone on the beach, and Quick-Match (emits online.quick). While a search runs already the button is disabled.', EMPTY, [
    { state: 'empty', selector: '#wl-none:not([hidden]) .st-none', text: key('watch.none') },
    { state: 'empty', selector: '#wl-none .st-empty .beach-figure > canvas[data-ready]' },
    { state: 'empty', selector: '#wl-quick:enabled', text: key('menu.online.quick') },
    { state: 'empty-searching', selector: '#wl-quick:disabled', act: () => searching() },
  ]),
  listCase('watch-list-loading', 'loading', 'The first answer is on its way.', { ...EMPTY, state: 'loading' }, [{ state: 'loading', selector: '#wl-none:not([hidden]) [role="status"]', text: key('watch.loading') }]),
  listCase('watch-list-failed', 'load error', 'The server does not answer: Retry loads again (emits watch.retry). A list that is already there stays when one refresh fails.', { ...EMPTY, state: 'failed' }, [
    { state: 'failed', selector: '#wl-none:not([hidden]) .st-none-text', text: key('watch.failedText') },
    { state: 'failed', selector: '#wl-retry', text: key('menu.online.retry') },
  ]),
];

const viewCase = (id: string, title: string, description: string, watched: LiveMatchView, expectations: StateExpectation[]): LibraryCase => ({
  ...decl(id), title: `Watch live · ${title}`, group: 'Screens', description: `${description} ${NOTE}`, sources: [src('watch-view.ts', 'mountWatchView', '#m-watch-view')], owners: ['m-watch-view'],
  obligations: ['The court with its scoreboard behind the view is not part of this frame; the engine spec plays a real match to a spectator.'], capabilities: 'Real spectator view factory; controlled match port.',
  expectations, mount: fixture => mountView(fixture, watched),
});
const ENDED = '#wv-end:not([hidden])';
const viewCases: LibraryCase[] = [
  viewCase('watch-view', 'spectator view', 'The court stays free: Live and the number of spectators top left, the X to the list top right. A line at the bottom says that the match connects or that the players have a pause.', LIVE, [
    { state: 'live', selector: '.live-pill:not([hidden]) .live-badge', text: key('watch.live'), absent: '#wv-status:not([hidden]), #wv-end:not([hidden])' },
    { state: 'live', selector: '.live-pill .live-count b', text: '23' },
    { state: 'connecting', selector: '#wv-status:not([hidden])', text: key('watch.connecting'), absent: '.live-pill:not([hidden])', act: () => act().match({ phase: 'connecting', looks: null }) },
    { state: 'waiting', selector: '#wv-status:not([hidden])', text: key('watch.waiting'), act: () => act().match({ phase: 'waiting', looks: LIVE.looks }) },
  ]),
  viewCase('watch-view-end', 'end of the match', 'The winner in the ribbon, both wobbles with the final score, then the main menu or other matches (emits watch.list). A match that a player left before its last point has no winner. While both players are still together, a line says that their rematch shows here too; it goes when one of them leaves.', { ...LIVE, phase: 'over', score: [15, 11], winner: 0 }, [
    { state: 'winner', selector: `${ENDED} #wv-end-title`, text: key('screens.go.winner', { name: 'Marlin' }), absent: '.live-pill:not([hidden]), #wv-retry:not([hidden])' },
    { state: 'winner', selector: '.live-end-pic.won-0 .rp-score', text: '15:11' },
    { state: 'winner', selector: '#wv-list.primary', text: key('watch.others') },
    { state: 'winner', selector: '#wv-menu', text: key('menu.tour.toMenu') },
    { state: 'winner', selector: `${ENDED} #wv-end-text[hidden]` },
    { state: 'rematch', selector: `${ENDED} #wv-end-text:not([hidden])`, text: key('watch.rematchText'), act: () => act().match({ rematch: true }) },
    { state: 'ended-early', selector: `${ENDED} #wv-end-text:not([hidden])`, text: key('watch.endedText'), act: () => act().match({ winner: null, score: [7, 5], rematch: false }) },
    { state: 'ended-early', selector: '#wv-end-title', text: key('watch.ended') },
    { state: 'ended-rematch', selector: `${ENDED} #wv-end-text:not([hidden])`, text: () => `${t('watch.endedText')} ${t('watch.rematchText')}`, act: () => act().match({ winner: null, score: [7, 5], rematch: true }) },
  ]),
  viewCase('watch-view-unavailable', 'not available', 'The match can no longer be watched, for example because a player hid their online status. Nobody is named.', { ...LIVE, phase: 'unavailable' }, [
    { state: 'unavailable', selector: `${ENDED} #wv-end-title`, text: key('watch.unavailable'), absent: '.live-end-pic, #wv-retry:not([hidden])' },
    { state: 'unavailable', selector: '#wv-end-text', text: key('watch.unavailableText') },
  ]),
  viewCase('watch-view-lost', 'connection lost', 'The connection of this device broke: Retry connects to the same match again (emits watch.again).', { ...LIVE, phase: 'lost' }, [
    { state: 'lost', selector: `${ENDED} #wv-end-title`, text: key('watch.lost') },
    { state: 'lost', selector: '#wv-retry.primary:not([hidden])', text: key('menu.online.retry') },
    { state: 'lost', selector: '#wv-list:not(.primary)' },
  ]),
];

const EYE = '#match-viewers:not([hidden]) .live-count';
let viewers: (n: number) => void = () => {};
const playersCase: LibraryCase = {
  ...decl('match-viewers'), title: 'Watch live · number of spectators for the players', group: 'Screens',
  description: 'In an online match both players see the eye with the number of spectators beside the menu button; with nobody watching there is none. On narrow phones held upright, where the score reaches up to the button, it stands under the score. It never covers the score, the names or a control, and nothing moves when it comes.',
  sources: [{ file: 'src/ui/components/match-viewers.ts', symbol: 'mountMatchViewers', selector: '#match-viewers' }], owners: ['match-viewers'], obligations: ['The message that carries the number is covered by server tests and the engine spec with real players.'],
  capabilities: 'Controlled number over the real HUD backdrop and toolbar. No match, transport or clock.',
  expectations: [
    { state: 'one', selector: `${EYE}[role=img]`, act: () => viewers(1) },
    { state: 'one', selector: `${EYE} b`, text: '1' },
    { state: 'some', selector: `${EYE} b`, text: '12', act: () => viewers(12) },
    { state: 'full', selector: `${EYE} b`, text: '100', act: () => viewers(100) },
    { state: 'none', selector: '#match-viewers[hidden]', act: () => viewers(0) },
  ],
  async mount(fixture) {
    const svc = await serviceModel(fixture, { profile: true, sessionMode: 'online', matchPhase: 'play' });
    const backdrop = await (await import('./canvas')).mountMatchBackdrop(fixture, svc.ctx);
    const [{ mountMatchViewers }, { scoreBlockRows }, { fitView }] = await Promise.all([import('../../../src/ui/components/match-viewers'), import('../../../src/render/hud'), import('../../../src/render/view')]);
    const score = () => scoreBlockRows(fitView, undefined, backdrop.sets, backdrop.toolbar.bounds());
    const eye = mountMatchViewers(document.body, { controls: backdrop.toolbar.bounds, score });
    let current = 0;
    viewers = n => { current = n; eye.render(n); };
    // The game renders it with every frame.
    window.addEventListener('resize', () => { requestAnimationFrame(() => eye.render(current)); });
    // A running match has no gear; the spec shows it too, for the corner of an online pause.
    const gear = (visible: boolean): void => { backdrop.toolbar.update({ visible }); };
    gear(false);
    window.__matchViewersFixture = { set: viewers, score, gear };
    viewers(1);
  },
};

/** Canonical group export consumed by manifest discovery. */
export const catalogCases: LibraryCase[] = [stripCase, ...listCases, ...viewCases, playersCase];
