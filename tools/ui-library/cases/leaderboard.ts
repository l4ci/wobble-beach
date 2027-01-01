import { decl } from './leaderboard.decl';
export { order } from './leaderboard.decl';
import type { FixtureContext, LibraryCase, Mutable, SourceRef, StateExpectation } from '../types';
import { cardRoot } from '../case-setup';
import type { LeaderboardView } from '../../../src/ui/contracts/leaderboard';
import type { LeaderboardMe, LeaderboardReply, LeaderboardRow, PodiumLook, PublicProfile } from '@wobble/shared/protocol';
import type { PublicProfileRead } from '../../../src/ui/contracts/public-profile';
import type { LeaderboardPorts } from '../../../src/ui/screens/leaderboard';
import { onlineView } from '../net-fixture';
import { DEMO_PUBLIC_ID, screenModel } from '../screen-fixture';
import { click } from '../acts';
import { cloudOf } from '../cloud-fixture';
import { t, type TextKey } from '../../../src/i18n';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const NOTE = 'Production view + fixture ports: the leaderboard port returns a view the case sets per state; refresh, sign-in, the ranked search and the way to the profile editor are emitted as events; nothing leaves the frame.';
const sources: SourceRef[] = [
  { file: 'src/ui/screens/leaderboard.ts', symbol: 'mountLeaderboard / leaderboardBody / leaderboardRow / leaderboardBar', selector: '#m-leaderboard' },
  { file: 'src/ui/contracts/leaderboard.ts', symbol: 'LeaderboardView' }, { file: 'packages/shared/src/protocol/leaderboard.ts', symbol: 'LeaderboardReply' },
];
const obligations = ['The request, the 401/410/500 mapping and the stale-reply guard are covered by tests/unit/app/leaderboard.test.ts; the HTML per state by tests/unit/ui/leaderboard-screen.test.ts.'];

const row = (rank: number, name: string, country: string, rating: number, extra: Partial<LeaderboardRow> = {}): LeaderboardRow =>
  ({ rank, name, country, rating, games: 40, provisional: false, you: false, ...extra });
/** Public ids (#2325): a listed name links to its public profile; Juno's row carries none and keeps the plain name. */
const PID = { Malik: 'MalikPublicId000000001', Ada: 'AdaPublicId00000000002', Bo: 'BoPublicId000000000004', Kenji: 'KenjiPublicId000000005' } as const;
const TOP: LeaderboardRow[] = [
  row(1, 'Malik', 'TR', 1712, { publicId: PID.Malik }), row(2, 'Ada', 'DE', 1688, { publicId: PID.Ada }), row(3, 'Juno', 'XX', 1650),
  row(4, 'Bo', 'AT', 1604, { provisional: true, games: 4, publicId: PID.Bo }), row(5, 'Kenji', 'JP', 1590, { publicId: PID.Kenji }),
];
const LONG = 'Wolfgang Amadeus W';
/** A longer board (#2818): 45 places with long names on and below the podium; the own row sits at `own`. */
const FULL_NAMES = ['Maximiliane Sonnen', LONG, 'Bartholomew Sandy', 'Ada', 'WWWWWWWWWWWWWWWWWW', 'Kenji', 'Juno', 'Anna-Lena Sandburg', 'Bo'];
const FULL_LANDS = ['DE', 'AT', 'GB', 'FR', 'TR', 'JP', 'XX', 'DK', 'PL'];
const full = (own: number): LeaderboardReply => {
  const top = Array.from({ length: 45 }, (_, i) => row(i + 1, FULL_NAMES[i % 9]!, FULL_LANDS[i % 9]!, 1712 - i * 13, { you: i + 1 === own, provisional: i % 9 === 3 }));
  return reply({ state: 'listed', row: top[own - 1]! }, top);
};
const reply = (me: LeaderboardMe, top: LeaderboardRow[] = TOP): LeaderboardReply => ({ top, me, asOf: Date.parse('2026-11-22T10:00:00Z'), activeDays: 30, regional: [] });
const mine = (rank: number): LeaderboardMe => ({ state: 'listed', row: row(rank, 'Ada', 'DE', rank === 2 ? 1688 : 1180, { you: true }) });
const withMe = (me: LeaderboardMe): LeaderboardRow[] => TOP.map(r => me.state === 'listed' && r.rank === me.row.rank ? { ...r, you: true } : r);

/** The mounted case: its view object (returned by the fixture port) and the screen's render. */
let live: { view: Mutable<LeaderboardView>; online: ReturnType<typeof onlineView>; render(): void } | null = null;
const set = (status: LeaderboardView['status'], next: LeaderboardReply | null) => async (): Promise<void> => {
  if (!live) throw new Error('No leaderboard case is mounted');
  Object.assign(live.view, { status, reply: next }); live.online.conn = onlineView().conn; live.render();
  await painted();
};
/** The picture and the wobbles draw after the markup stands. */
const painted = async (): Promise<void> => { while (document.querySelector('#m-leaderboard :is(.beach-back, .lb-step canvas, #lb-foot:not([hidden]) canvas):not([data-ready])')) await new Promise(done => requestAnimationFrame(done)); };

async function mount(fixture: FixtureContext, visibility: 'public' | 'private', initial: LeaderboardView): Promise<void> {
  const view: Mutable<LeaderboardView> = { ...initial };
  const [{ mountLeaderboard }, model] = await Promise.all([
    import('../../../src/ui/screens/leaderboard'),
    screenModel(fixture, { profile: true, account: 'signed-in', board: { status: 'ready', visibility }, leaderboard: view }),
  ]);
  const online = onlineView();
  const handle = mountLeaderboard(cardRoot(), {
    ...model.ctx,
    query: { features: model.ctx.query.features, phase: 'menu', online },
    actions: { online: { ranked: () => fixture.emit({ name: 'leaderboard.ranked' }) } },
    screens: { onlineStatus: { open: from => fixture.emit({ name: 'leaderboard.search', value: from }) } } as LeaderboardPorts['screens'],
  }, () => fixture.emit({ name: 'leaderboard.back' }));
  model.ctx.router.register(handle.def, handle.el);
  handle.show();
  live = { view, online, render: () => handle.render() };
  await painted();
}

/** Regional boards (#1699): the reply of an Austrian-German player with the EU and DE boards open. */
const REGIONAL: LeaderboardReply['regional'] = [
  { scope: 'continent', region: 'EU', top: [row(1, 'Malik', 'TR', 1712), row(2, 'Ada', 'DE', 1688, { you: true }), row(3, 'Bo', 'AT', 1604, { provisional: true, games: 4 })], me: mine(2) },
  { scope: 'country', region: 'DE', top: [row(1, 'Ada', 'DE', 1688, { you: true }), row(2, 'Lena', 'DE', 1420)], me: mine(1) },
];
const regional = (boards: LeaderboardReply['regional']) => set('ready', { ...reply(mine(2), withMe(mine(2))), regional: boards });
const TABS = '#lb-scopes:not([hidden])[role=tablist]';
/** The board without an account (#2322): the public rows, no own row, and the regional boards of the local profile's country. */
const GUEST: LeaderboardReply = { ...reply({ state: 'guest' }), regional: REGIONAL.map(b => ({ ...b, top: b.top.map(r => ({ ...r, you: false })), me: { state: 'guest' } })) };
const ready = (me: LeaderboardMe) => set('ready', reply(me, withMe(me)));
/** A place on the podium by its column: 1 in the middle, 2 left, 3 right. */
const at = (column: number, rest = '') => `.lb-steps > .lb-at-${column}${rest}`;
/** The one button of the bar, and the bar without a rank. */
const say = (state: string, text: TextKey, button: [string, TextKey] | null, act?: StateExpectation['act'], params?: Record<string, string | number>): StateExpectation[] => [
  { state, selector: '#lb-foot:not([hidden]) > .lb-face + .lb-say', text: key(text, params), absent: button ? '#lb-foot .lb-place' : '#lb-foot :is(.lb-place, button)', ...(act ? { act } : {}) },
  ...(button ? [{ state, selector: `#lb-foot > button#${button[0]}:only-of-type`, text: key(button[1]), role: 'button' as const }] : []),
];
const expectations: StateExpectation[] = [
  { state: 'off', selector: '#lb-body .empty-state .lb-status', text: key('screens.leaderboard.signin'), absent: ':is(#lb-top, #lb-foot):not([hidden])', act: set('off', null) },
  { state: 'off', selector: '#lb-body .empty-scene .beach-back[data-motif="chest"]' },
  { state: 'off', selector: '#lb-body #lb-signin', text: key('screens.leaderboard.signIn'), role: 'button' },
  { state: 'loading', selector: '#lb-body[aria-busy="true"] .lb-status', text: key('screens.leaderboard.loading'), absent: '.lb-stage, #lb-foot:not([hidden]), #lb-scopes:not([hidden])', act: set('loading', null) },
  { state: 'loading', selector: '#lb-top:not([hidden]) #lb-when', text: key('screens.leaderboard.when', { days: 30 }) },
  { state: 'error', selector: '#lb-body .lb-status', text: key('screens.leaderboard.error'), absent: '.lb-stage, #lb-foot:not([hidden])', act: set('error', null) },
  { state: 'error', selector: '#lb-retry', text: key('screens.leaderboard.retry'), role: 'button' },
  { state: 'empty', selector: '#lb-body .lb-status', text: key('screens.leaderboard.empty'), absent: '.lb-row, .lb-stage', act: set('ready', reply({ state: 'unrated' }, [])) },
  { state: 'empty', selector: '#lb-body .empty-scene .beach-back[data-motif="podium"]' },
  ...say('empty', 'screens.leaderboard.meUnrated', ['lb-play', 'screens.leaderboard.play']),
  // The own rank below the podium: the row in the list, and the bar with rank and rating.
  { state: 'ready', selector: '.lb-board .lb-row.you[aria-current="true"] .lb-name', text: 'Ada', absent: '#lb-scopes:not([hidden])', act: set('ready', full(4)) },
  { state: 'ready', selector: '#lb-foot .lb-place > b', text: '4', also: '#lb-foot .lb-face canvas[data-ready]' },
  { state: 'ready', selector: '#lb-foot .lb-value > span', text: key('screens.leaderboard.provisional') },
  { state: 'ready', selector: '.lb-stage > .beach-back[data-frame="stage"][data-ready]', also: `${at(1, '.place-1')} .lb-plate-foot .flag-icon img` },
  { state: 'ready', selector: '#lb-when', text: key('screens.leaderboard.when', { days: 30 }) },
  // You on the podium: your wobble in place of the flag. A name with a public id links to the public profile (#2325), one without stays plain.
  { state: 'top', selector: `${at(2, '.place-2.you[aria-current="true"]')} .lb-step .beach-figure > canvas[data-ready]`, act: ready(mine(2)) },
  { state: 'top', selector: `${at(1)} a.lb-plate[href="#/p/${PID.Malik}"] .lb-plate-name`, text: 'Malik' },
  { state: 'top', selector: `${at(3)} span.lb-plate .lb-plate-name`, text: 'Juno' },
  { state: 'top', selector: '#lb-foot .lb-place > b', text: '2' },
  { state: 'top', selector: '.lb-board .lb-row:nth-child(1) .lb-rank', text: '4' },
  // The rating is provisional: words under the name (list and podium), no "?" (#2882 AC-5).
  { state: 'provisional', selector: `${at(3)} .lb-plate small`, text: key('screens.leaderboard.provisional'), absent: '#m-leaderboard .lb-prov', act: set('ready', reply(mine(2), withMe(mine(2)).map(r => r.rank === 3 ? { ...r, provisional: true } : r))) },
  { state: 'provisional', selector: '.lb-board .lb-row:nth-child(1) .lb-who small', text: key('screens.leaderboard.provisional') },
  { state: 'outside', selector: '#lb-foot .lb-place > b', text: '140', absent: '.lb-row.you, .lb-steps .you', act: ready(mine(140)) },
  { state: 'outside', selector: '#lb-foot .lb-value > b', text: '1180' },
  ...say('no-entry', 'screens.leaderboard.meNoEntry', null, ready({ state: 'no-entry', rating: 1180, games: 9, provisional: true })),
  ...say('unrated', 'screens.leaderboard.meUnrated', ['lb-play', 'screens.leaderboard.play'], ready({ state: 'unrated' })),
  // A search runs in the background: the button is disabled as the Ranked tile of the Play menu is.
  { state: 'searching', selector: '#lb-foot > button#lb-play:disabled', text: key('screens.leaderboard.play'), act: async () => {
    await ready({ state: 'unrated' })();
    live!.online.conn = onlineView({ conn: { phase: 'waiting' } }).conn; live!.render(); await painted();
  } },
  ...say('inactive', 'screens.leaderboard.meIdle', ['lb-play', 'screens.leaderboard.play'], ready({ state: 'inactive', rating: 1180, games: 9, provisional: true, hidden: false }), { days: 30 }),
  { state: 'few', selector: `${at(2)} .lb-plate-name`, text: 'Ada', absent: `${at(3)}, .lb-row`, act: set('ready', reply({ state: 'unrated' }, TOP.slice(0, 2))) },
  // Ties: the same height and colour for the same rank; tied players without a step lead the list with rank and medal.
  { state: 'tie', selector: `${at(2, '.place-2')} .lb-block`, text: '2', act: set('ready', reply({ state: 'unrated' }, [
    row(1, 'Malik', 'TR', 1712), row(2, 'Ada', 'DE', 1688), row(2, 'Juno', 'XX', 1688), row(4, 'Bo', 'AT', 1604),
  ])) },
  { state: 'tie', selector: `${at(3, '.place-2')} .lb-block`, text: '2', absent: '.lb-steps .place-3' },
  { state: 'tie', selector: '.lb-board .lb-row:nth-child(1) .lb-rank', text: '4', absent: '.lb-row[class*="place-"]' },
  { state: 'tie-list', selector: `${at(3, '.place-1')} .lb-block`, text: '1', act: set('ready', reply({ state: 'listed', row: row(1, 'Bo', 'AT', 1712, { you: true }) }, [
    row(1, 'Malik', 'TR', 1712), row(1, 'Ada', 'DE', 1712), row(1, 'Juno', 'XX', 1712), row(1, 'Bo', 'AT', 1712, { you: true }), row(1, LONG, 'AT', 1712), row(6, 'Kenji', 'JP', 1590),
  ])) },
  { state: 'tie-list', selector: '.lb-board .lb-row.you.place-1:nth-child(1) .lb-rank', text: '1' },
  { state: 'tie-list', selector: '.lb-board .lb-row.place-1:nth-child(2) .lb-rank', text: '1', absent: '.lb-row:nth-child(3)[class*="place-"]' },
  { state: 'long-name', selector: `${at(3, '.you')} .lb-plate-name`, text: LONG, act: () => {
    const me: LeaderboardMe = { state: 'listed', row: row(3, LONG, 'XX', 1650, { you: true }) };
    return set('ready', reply(me, [row(1, 'WWWWWWWWWWWWWWWWWW', 'TR', 1712), row(2, 'Bartholomäus Krüge', 'DE', 1688, { provisional: true }), me.row, row(4, 'WWWWWWWWWWWWWWWWWW', 'AT', 1604, { provisional: true })]))();
  } },
  // A reload keeps the board without a loading line (#2818); a failed one says so above it.
  { state: 'reloading', selector: `#lb-body[aria-busy="true"] ${at(2, '.you')} .lb-block`, text: '2', absent: '#lb-body .lb-status', act: set('loading', full(2)) },
  { state: 'reload-error', selector: '#lb-body > .lb-msg .lb-status', text: key('screens.leaderboard.error'), also: '#lb-body > .lb-msg + .lb-split .lb-stage', act: set('error', full(2)) },
  { state: 'place-40', selector: '.lb-board .lb-row.you:nth-child(37) .lb-rank', text: '40', act: set('ready', full(40)) },
  { state: 'place-40', selector: '#lb-foot .lb-place > b', text: '40' },
  { state: 'scopes', selector: `${TABS} #lb-scope-global[aria-selected="true"]`, text: key('screens.leaderboard.scopeGlobal'), act: regional(REGIONAL) },
  { state: 'scopes', selector: `${TABS} #lb-scope-continent[aria-selected="false"]`, text: key('screens.leaderboard.continent.EU') },
  { state: 'scopes', selector: `${TABS} #lb-scope-country[aria-selected="false"]`, text: key('country.DE') },
  { state: 'scopes', selector: '.lb-board .lb-row:nth-child(2) .lb-name', text: 'Kenji' },
  { state: 'scope-country', selector: `${TABS} #lb-scope-country[aria-selected="true"]`, text: key('country.DE'), act: async () => { await regional(REGIONAL)(); await click('#lb-scope-country'); } },
  { state: 'scope-country', selector: `${at(1, '.you')} .lb-block`, text: '1', also: '#lb-foot .lb-place' },
  { state: 'scope-country', selector: `${at(2)} .lb-plate-name`, text: 'Lena', absent: `${at(3)}, .lb-row` },
  { state: 'scope-fallback', selector: `${TABS} #lb-scope-global[aria-selected="true"]`, text: key('screens.leaderboard.scopeGlobal'), absent: '#lb-scope-country', act: regional(REGIONAL.slice(0, 1)) },
  { state: 'scope-fallback', selector: '#lb-foot .lb-place > b', text: '2', absent: '#lb-retry' },
  { state: 'scopes-long', selector: `${TABS} #lb-scope-continent`, text: key('screens.leaderboard.continent.NA'), act: regional([{ ...REGIONAL[0]!, region: 'NA' }, { ...REGIONAL[1]!, region: 'US' }]) },
  { state: 'scopes-long', selector: `${TABS} #lb-scope-country`, text: key('country.US') },
  ...say('guest', 'screens.leaderboard.meGuest', ['lb-signin', 'screens.leaderboard.signIn'], set('ready', GUEST)),
  { state: 'guest', selector: `${TABS} #lb-scope-country`, text: key('country.DE'), absent: '.you' },
];

const leaderboardCases: LibraryCase[] = [
  {
    ...decl('leaderboard'), title: 'Leaderboard · every state', group: 'Screens', owners: ['m-leaderboard'],
    description: `The board (#2882): the first three players on the podium with name, flag and rating, your own wobble when you are one of them, the list from place 4, the window of the board beside the tabs, and one bar at the bottom with your state. States: the sign-in hint (only without an account server), loading, an error with Retry, an empty board, the own place in the list, on the podium, outside the list (rank 140) and on place 40 of a longer list, provisional ratings in words, no entry, unrated, the same while a search runs (the button is disabled), inactive (no ranked duel in 30 days), two players, ties on the podium (1, 2, 2, 4: equal steps) and past it (five on rank 1: the last two lead the list with the medal), long names, the same board while it reloads and after a failed reload. With regional boards (#1699) the tabs Global, continent and country; the country board selected; Global again when the selected board is gone from the next reply; and region names too long for one line on a phone. A player without an account (#2322) sees the public board and, in the bar, the invitation with Sign in. The card keeps one size in every state (#2313). ${NOTE}`,
    sources, obligations, capabilities: 'Real leaderboard factory, beach picture, flags, wobble renderer and close X; the profile and board entry live in the fixture.',
     expectations,
    mount: fixture => mount(fixture, 'public', { status: 'ready', reply: reply(mine(2), withMe(mine(2))) }),
  },
  {
    ...decl('leaderboard-hidden'), title: 'Leaderboard · private', group: 'Screens', owners: ['m-leaderboard'],
    description: `The profile is not public (#2325 T3, #2882): the bar says so without the rating, and Change leads to the visibility in the profile editor. ${NOTE}`,
    sources, obligations, capabilities: 'Real leaderboard factory; the board entry port is the fixture one.',
     expectations: [
      ...say('hidden', 'screens.leaderboard.meHidden', ['lb-change', 'screens.leaderboard.change']),
      { state: 'hidden', selector: '#lb-foot', absent: '.lb-row.you, .lb-steps .you, #lb-foot .lb-value' },
    ],
    mount: fixture => mount(fixture, 'private', { status: 'ready', reply: reply({ state: 'hidden', rating: 1234, games: 20, provisional: false }) }),
  },
];

// ---------------------------------------------------------------- Ranked Classic and Turbo (#2926)
const CLASSIC_TOP: LeaderboardRow[] = [TOP[0]!, row(2, 'Juno', 'XX', 1688), row(3, 'Ada', 'DE', 1650, { you: true, publicId: PID.Ada }), ...TOP.slice(3)];
const CLASSIC_ME: LeaderboardMe = { state: 'listed', row: CLASSIC_TOP[2]! }, PROVISIONAL_ME: LeaderboardMe = { state: 'listed', row: row(5, 'Ada', 'DE', 1031, { you: true, provisional: true, games: 4 }) };
const TURBO_TOP: LeaderboardRow[] = [
  row(1, 'Kenji', 'JP', 1186, { publicId: PID.Kenji }), row(2, 'Bo', 'AT', 1142, { provisional: true, games: 4, publicId: PID.Bo }), row(3, 'Malik', 'TR', 1097, { publicId: PID.Malik }),
  row(4, 'Juno', 'XX', 1064, { provisional: true, games: 6 }), PROVISIONAL_ME.row, row(6, LONG, 'AT', 988, { provisional: true, games: 3 }),
];
/** A reply of a server with both modes: the board of `mode`, and the own position in each. */
const inMode = (mode: 'classic' | 'turbo', turbo: LeaderboardMe = PROVISIONAL_ME, classic: LeaderboardMe = CLASSIC_ME, top = mode === 'turbo' ? TURBO_TOP : CLASSIC_TOP): LeaderboardReply =>
  ({ ...reply(mode === 'turbo' ? turbo : classic, top), mode, modes: { classic, turbo } });
const EU_TURBO: LeaderboardReply['regional'] = [{ scope: 'continent', region: 'EU', top: [TURBO_TOP[1]!, TURBO_TOP[4]!].map((r, i) => ({ ...r, rank: i + 1 })), me: { state: 'listed', row: { ...PROVISIONAL_ME.row, rank: 2 } } }];
const MODES = '#lb-modes:not([hidden])[role=tablist]';
const named = (path: TextKey, mode: 'menu.online.rankedClassic' | 'menu.online.rankedTurbo', params: Record<string, string | number> = {}) => () => t(path, { mode: t(mode), ...params });
/** Presses a mode tab, then answers with its board, as the service does. */
const pickMode = (mode: 'classic' | 'turbo', next: LeaderboardReply | null) => async (): Promise<void> => { await click(`#lb-mode-${mode}`); if (next) await set('ready', next)(); else { live!.render(); await painted(); } };
const modesCase: LibraryCase = {
  ...decl('leaderboard-modes'), title: 'Leaderboard · Classic and Turbo', group: 'Screens', owners: ['m-leaderboard'],
  description: `The switch between the two ranked modes (#2926), before the region tabs and on an upright phone above them. It shows only when the server's reply carries both modes; the bar names the mode. A change of mode keeps the region while the new board has it. The Turbo board has no Play button yet. ${NOTE}`,
  sources, obligations: ['Which board is asked for, the region and the mode played last are covered by tests/unit/app/leaderboard-modes.test.ts.'], capabilities: 'Real leaderboard factory; the leaderboard port answers a chosen mode with the reply the case sets.',
  expectations: [
    { state: 'classic', selector: `${MODES} #lb-mode-classic[aria-selected="true"]`, text: key('menu.online.rankedClassic'), also: `#lb-modes + ${TABS}`, act: pickMode('classic', { ...inMode('classic'), regional: REGIONAL }) },
    { state: 'classic', selector: '#lb-foot .lb-place > span', text: named('screens.leaderboard.rankIn', 'menu.online.rankedClassic') },
    { state: 'turbo', selector: `${MODES} #lb-mode-turbo[aria-selected="true"]`, text: key('menu.online.rankedTurbo'), act: pickMode('turbo', { ...inMode('turbo'), regional: EU_TURBO }) },
    { state: 'turbo', selector: '#lb-foot .lb-place > span', text: named('screens.leaderboard.rankIn', 'menu.online.rankedTurbo') },
    { state: 'turbo', selector: '#lb-foot .lb-value > span', text: key('screens.leaderboard.provisional') },
    { state: 'turbo', selector: '.lb-board .lb-row.you .lb-rating', text: '1031' },
    { state: 'turbo-loading', selector: '#lb-body .lb-status', text: key('screens.leaderboard.loading'), also: `${MODES} #lb-mode-turbo[aria-selected="true"]`, absent: '.lb-stage, #lb-foot:not([hidden])', act: async () => { await pickMode('classic', inMode('classic'))(); await pickMode('turbo', null)(); } },
    { state: 'turbo-empty', selector: '#lb-body .lb-status', text: named('screens.leaderboard.emptyIn', 'menu.online.rankedTurbo'), absent: '.lb-row, .lb-stage, #lb-scopes:not([hidden])', act: pickMode('turbo', inMode('turbo', { state: 'unrated' }, CLASSIC_ME, [])) },
    { state: 'turbo-empty', selector: '#lb-foot .lb-say', text: named('screens.leaderboard.meUnratedIn', 'menu.online.rankedTurbo') },
    { state: 'turbo-empty', selector: '#lb-foot #lb-play', text: key('screens.leaderboard.play') },
    { state: 'turbo-inactive', selector: '#lb-foot .lb-say', text: named('screens.leaderboard.meIdleIn', 'menu.online.rankedTurbo', { days: 30 }), also: '#lb-foot #lb-play', act: pickMode('turbo', inMode('turbo', { state: 'inactive', rating: 1031, games: 4, provisional: true, hidden: false }, CLASSIC_ME, TURBO_TOP.filter(r => !r.you))) },
  ],
  mount: fixture => mount(fixture, 'public', { status: 'ready', reply: { ...inMode('classic'), regional: REGIONAL } }),
};

// ---------------------------------------------------------------- The podium in the players' own outfits (#2936)
const worn = (color: string, ...parts: string[]): PodiumLook => ({ skin: 'bumps', parts, color });
const LOOKS = {
  unicorn: worn('Einhorn', 'unicornhorn', 'unicornmane', 'unicornbody'), musketeer: worn('Rot', 'musketeerhat', 'musketeerbeard', 'musketeertabard'),
  wizard: worn('Lila', 'wizard:blau', 'batwings'), spiky: { ...worn('Gr\u00fcn', 'antlers'), skin: 'spiky' },
  tall: worn('Blau', 'knighthelmet', 'batwings'), wide: worn('Orange', 'sombrero', 'batwings'),
  unknown: { ...worn('Neon2030', 'hat-from-2030', 'antlers'), skin: 'cube-2030' },
} satisfies Record<string, PodiumLook>;
const DRESSED: LeaderboardRow[] = [{ ...TOP[0]!, look: LOOKS.unicorn }, { ...TOP[1]!, look: LOOKS.wizard }, { ...TOP[2]!, country: 'FR', look: LOOKS.musketeer }, ...TOP.slice(3)];
/** The wobble on a step, and its flag on the plate below. */
const stood = (column: number, place = column): string => `${at(column, `.place-${place}`)}:has(.lb-plate-foot > .flag-icon) .lb-step > .beach-figure > canvas[data-ready]`;
/** A Classic board on the Classic tab: the states share one screen, and after `turbo` its reply alone would be the wait for a Turbo board. */
const onClassic = (next: LeaderboardReply) => async (): Promise<void> => { await set('ready', next)(); await pickMode('classic', next)(); };
const onBoard = (top: LeaderboardRow[], me: LeaderboardMe = { state: 'unrated' }) => onClassic({ ...reply(me, top), mode: 'classic', modes: { classic: me, turbo: { state: 'unrated' } } });
const podiumCase: LibraryCase = {
  ...decl('leaderboard-podium'), title: 'Leaderboard \u00b7 podium in own outfits', group: 'Screens', owners: ['m-leaderboard'],
  description: `The first three players stand on the podium as their own wobbles (#2936), in the look of their public profile, with the flag beside the rating. Three outfits; you among them, drawn from your own profile; a tie on place 2; a player without a look to show, who stands there as the plain wobble (#3258); two players; items and a colour this version does not know; the Turbo board; the board of a country; and three outfits with the tallest hat and the widest parts. The room over the steps is the same with flags and with wobbles. ${NOTE}`,
  sources: [{ file: 'src/ui/screens/leaderboard.ts', symbol: 'podium / podiumFigures', selector: '.lb-steps' }, { file: 'packages/shared/src/protocol/leaderboard.ts', symbol: 'LeaderboardRow.look' }],
  obligations: ['Who gets a look is covered by packages/server/test/leaderboard-podium.test.ts; the markup and the figures by tests/unit/ui/leaderboard-screen.test.ts; that every outfit stays inside the picture by tests/ui-library/leaderboard-layout.spec.ts.'],
  capabilities: 'Real leaderboard factory, beach picture, flags and wobble renderer; the leaderboard port answers with the reply the case sets.',
  expectations: [
    { state: 'outfits', selector: stood(1), act: onBoard(DRESSED) },
    { state: 'outfits', selector: stood(2) }, { state: 'outfits', selector: stood(3) },
    { state: 'you', selector: at(2, '.you[aria-current="true"] .lb-step canvas[data-ready]'), also: `${at(2)} .lb-plate-foot > .flag-icon`, act: onBoard(DRESSED.map(r => ({ ...r, you: r.rank === 2 })), mine(2)) },
    { state: 'tie', selector: stood(2), also: stood(3, 2), absent: '.lb-steps .place-3', act: onBoard(DRESSED.map((r, i) => i === 2 ? { ...r, rank: 2, rating: 1688 } : r)) },
    { state: 'no-look', selector: `${at(2, '.place-2')} .lb-step canvas[data-ready]`, also: `${at(2)} .lb-plate-foot > .flag-icon`, act: onBoard(DRESSED.map((r, i) => i === 1 ? TOP[1]! : r)) },
    { state: 'two', selector: stood(2), also: stood(1), absent: at(3), act: onBoard(DRESSED.slice(0, 2)) },
    { state: 'unknown-items', selector: stood(1), also: stood(3), act: onBoard(DRESSED.map((r, i) => i === 0 ? { ...r, look: LOOKS.unknown } : r)) },
    { state: 'turbo', selector: stood(1), also: `${MODES} #lb-mode-turbo[aria-selected="true"]`, act: async () => { await onBoard(DRESSED)(); await pickMode('turbo', inMode('turbo', PROVISIONAL_ME, CLASSIC_ME, TURBO_TOP.map((r, i) => i < 3 ? { ...r, look: [LOOKS.spiky, LOOKS.musketeer, LOOKS.unicorn][i]! } : r)))(); } },
    { state: 'country', selector: stood(1), also: `${TABS} #lb-scope-country[aria-selected="true"]`, absent: at(3), act: async () => {
      await onClassic({ ...inMode('classic'), regional: [REGIONAL[0]!, { ...REGIONAL[1]!, top: [row(1, 'Lena', 'DE', 1712, { look: LOOKS.spiky }), row(2, 'Ada', 'DE', 1688, { you: true })], me: mine(2) }] })();
      await click('#lb-scope-country'); await painted();
    } },
    { state: 'tall-wide', selector: stood(1), also: stood(2, 1), act: onBoard([row(1, LONG, 'AT', 1712, { look: LOOKS.tall }), row(1, 'WWWWWWWWWWWWWWWWWW', 'TR', 1712, { look: LOOKS.wide }), row(1, 'Bartholomew Sandy', 'GB', 1712, { look: LOOKS.wide, provisional: true }), row(4, 'Bo', 'AT', 1604)]) },
    { state: 'no-looks', selector: stood(1), also: stood(3), act: onBoard(TOP) },
  ],
  mount: fixture => mount(fixture, 'public', { status: 'ready', reply: reply({ state: 'unrated' }, DRESSED) }),
};

// ---------------------------------------------------------------- The small wobbles of the rows (#3258)
/** Rows 4 to 8 of the list, with the looks of `looks` on the podium and below it. */
const listRows = (looks: (i: number) => PodiumLook | undefined): LeaderboardRow[] =>
  [...TOP, row(6, 'Bartholomew Sandy', 'FR', 1580), row(7, 'WWWWWWWWWWWWWWWWWW', 'TR', 1570), row(8, 'Juno', 'XX', 1560)]
    .map((r, i) => ({ ...r, rank: i + 1, ...(looks(i) ? { look: looks(i) } : {}) }));
const ROW_LOOKS = [LOOKS.unicorn, LOOKS.wizard, LOOKS.musketeer, LOOKS.spiky, LOOKS.tall, LOOKS.wide];
const drawn = (place: number): string => `.lb-board .lb-row:nth-child(${place}) .fr-avatar canvas[data-ready]`;
const rowsCase: LibraryCase = {
  ...decl('leaderboard-rows'), title: 'Leaderboard \u00b7 wobbles in the rows', group: 'Screens', owners: ['m-leaderboard'],
  description: 'Every row below the podium has the small wobble of its player (#3258), drawn when the row comes into view: all in their own outfit, all plain (a server that sends no look), and mixed, with long names.',
  sources: [{ file: 'src/ui/screens/leaderboard.ts', symbol: 'leaderboardRow / drawRowLooks', selector: '.lb-board' }],
  obligations: ['Who gets a look is covered by packages/server/test/leaderboard-podium.test.ts; which look a row wears by tests/unit/ui/player-row.test.ts.'],
  capabilities: 'Real leaderboard factory and wobble renderer; the leaderboard port answers with the reply the case sets.',
  expectations: [
    { state: 'row-looks', selector: drawn(1), also: drawn(2), act: onBoard(listRows(i => ROW_LOOKS[i % ROW_LOOKS.length])) },
    { state: 'row-plain', selector: drawn(1), also: drawn(2), act: onBoard(listRows(() => undefined)) },
    { state: 'row-mixed', selector: drawn(1), also: drawn(2), act: onBoard(listRows(i => i % 2 ? ROW_LOOKS[i % ROW_LOOKS.length] : undefined)) },
  ],
  mount: fixture => mount(fixture, 'public', { status: 'ready', reply: reply({ state: 'unrated' }, listRows(i => i % 2 ? ROW_LOOKS[i % ROW_LOOKS.length] : undefined)) }),
};

/** Canonical group export consumed by manifest discovery. */
// ---------------------------------------------------------------- Public player profile (#2325)
const PLAYER_PROFILE: PublicProfile = {
  name: 'Ada', country: 'DE', level: 12, rating: 1688, provisional: true, rank: 2,
  stats: { matches: 48, wins: 31, bestStreak: 7, onlineWins: 12, smashes: 156, seconds: 9000 },
  look: { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' },
};
/** The longest name and the highest numbers. */
const LONG_PROFILE: PublicProfile = { ...PLAYER_PROFILE, name: 'Maximiliane Wobbel', level: 100, rating: 1650, rank: 12345,
  stats: { matches: 246912, wins: 123456, bestStreak: 123456, onlineWins: 123456, smashes: 482100, seconds: 9999 * 3600 + 59 * 60 }, relation: 'friend', score: { won: 12345, lost: 12345 } };
/** The mounted player screen: what its read port answers next (`null`: no answer, the read stays in flight) and its last read. */
let player: { answer: PublicProfileRead | null; last: Promise<unknown>; handle: { open(id: string): void } } | null = null;
const openWith = (answer: PublicProfileRead | null) => async (): Promise<void> => {
  if (!player) throw new Error('No player case is mounted');
  player.answer = answer; player.handle.open(PID.Ada);
  await player.last; await Promise.resolve();
};
/** The wobble of a card is drawn once its size is known: wait for it. */
const drawnOnCard = async (): Promise<void> => { while (!document.querySelector('#pl-body .beach-figure canvas[data-ready]')) await new Promise(done => requestAnimationFrame(done)); };
async function mountPlayerCase(fixture: FixtureContext): Promise<void> {
  const [{ mountPlayer }, model] = await Promise.all([import('../../../src/ui/screens/player'), screenModel(fixture, {})]);
  const state = { answer: { state: 'public', profile: PLAYER_PROFILE } as PublicProfileRead | null, last: Promise.resolve() as Promise<unknown>, handle: { open: (_id: string) => {} } };
  const read = (): Promise<PublicProfileRead> => {
    const p = state.answer ? Promise.resolve(state.answer) : new Promise<PublicProfileRead>(() => {});
    state.last = state.answer ? p : Promise.resolve();
    return p;
  };
  const handle = mountPlayer(cardRoot(), { ...model.ctx, home: { to: () => fixture.emit({ name: 'player.back' }) }, cloud: { ...cloudOf(model.ctx), publicProfiles: { read } } });
  model.ctx.router.register(handle.def, handle.el);
  state.handle = handle; player = state;
  await openWith(state.answer)();
}
const playerCase: LibraryCase = {
  ...decl('player'), title: 'Player profile · every state', group: 'Screens', owners: ['m-player'],
  description: 'The public profile of a player (#2325), opened from a leaderboard name or a #/p/ link, signed in or not. The look of My profile (#3138): the wobble of the player on the beach in its equipped head shape, parts and colour, with name, flag, level, rank and rating (a question mark while it is provisional); below, the card with wins, losses and the match facts, and plain tiles for smashes and online wins. Every state keeps the size of the picture. Loading, a profile that does not exist or is not public, and the offline line with Retry. The private card (name, the plain wobble and "Private profile") is what a stranger gets of a Friends profile; a profile without an outfit shows the plain wobble too (#3258). Production screen + fixture read port; nothing leaves the frame.',
  sources: [
    { file: 'src/ui/screens/player.ts', symbol: 'mountPlayer', selector: '#m-player' },
    { file: 'src/ui/components/profile-card.ts', symbol: 'profileCard', selector: '.pcard' },
    { file: 'src/ui/components/profile-hero.ts', symbol: 'profileHero', selector: '.me-hero' },
  ],
  obligations: ['The read and its 200/404/429/5xx/network mapping are covered by tests/unit/app/public-profile.test.ts; the card per state, the zero and dash values and a profile without a look by tests/unit/ui/profile-card.test.ts; the #/p/ route by tests/unit/app/screen-routes.test.ts.'],
  capabilities: 'Real player screen factory, profile card, results card and number tiles, the game\'s wobble renderer, flags and close X; the read port is the fixture one.',
  expectations: [
    { state: 'public', selector: '#m-player .pcard[data-state="public"] .me-hero .me-name', text: 'Ada' },
    { state: 'public', selector: '#m-player .me-hero > .beach-figure canvas[data-ready]', absent: '#m-player .me-xp' },
    { state: 'public', selector: '#m-player .st-record [data-stat="wins"] b', text: '31' },
    { state: 'public', selector: '#m-player .st-record [data-stat="losses"] b', text: '17' },
    { state: 'public', selector: '#m-player .st-record [data-stat="rate"]', text: key('screens.stats.won', { pct: 65 }) },
    { state: 'public', selector: '#m-player .st-record [data-stat="games"] b', text: '48' },
    { state: 'public', selector: '#m-player .st-record [data-stat="streak"] b', text: '7' },
    { state: 'public', selector: '#m-player .st-record [data-stat="time"] b', text: '2 h 30 min' },
    { state: 'public', selector: '#m-player .st-tile[data-stat="online"] span', text: key('ach.onlinewins.name') },
    { state: 'public', selector: '#m-player .st-tile[data-stat="smashes"] b', text: '156' },
    { state: 'public', selector: '#m-player .me-tags > .me-tag:first-child', text: key('screens.profile.level', { level: 12 }) },
    { state: 'public', selector: '#m-player .me-tags > .me-rank', text: key('screens.profile.rank', { rank: 2 }) },
    { state: 'public', selector: '#m-player .me-tags > .pcard-rating', text: () => `${t('online.rating.label')} 1688?`, also: '#m-player .pcard-rating .lb-prov[title]' },
    { state: 'public', selector: '#cardwrap > .ptitle #m-title', text: key('screens.publicProfile.title') },
    { state: 'public', selector: '#pl-back.pclose', role: 'button', absent: '.pcard-retry' },
    { state: 'no-outfit', selector: '#m-player .me-hero .me-name', text: 'Ada', also: '#m-player .me-hero > .beach-figure canvas[data-ready]', act: openWith({ state: 'public', profile: { ...PLAYER_PROFILE, look: null } }) },
    { state: 'long-name', selector: '#m-player .me-name', text: LONG_PROFILE.name, also: '#m-player .pcard-h2h', act: openWith({ state: 'public', profile: LONG_PROFILE }) },
    { state: 'private', selector: '#m-player .pcard[data-state="private"] .pcard-status', text: key('screens.publicProfile.private'), absent: '#m-player .me-tag', act: async () => { await openWith({ state: 'friends-only', name: 'Ada', canRequest: false })(); await drawnOnCard(); } },
    { state: 'private', selector: '#m-player .pcard[data-state="private"] .beach-figure canvas[data-ready]' },
    { state: 'private', selector: '#m-player .pcard[data-state="private"] .me-name', text: 'Ada' },
    { state: 'not-found', selector: '#m-player .pcard[data-state="not-found"] .pcard-status', text: key('screens.publicProfile.notFound'), absent: '.pcard-retry', act: openWith({ state: 'not-found' }) },
    { state: 'loading', selector: '#m-player .pcard[data-state="loading"][aria-busy="true"] .pcard-status[role="status"]', text: key('screens.publicProfile.loading'), act: openWith(null) },
    { state: 'offline', selector: '#m-player .pcard[data-state="offline"] .pcard-status', text: key('screens.publicProfile.offline'), act: openWith({ state: 'offline' }) },
    { state: 'offline', selector: '#m-player button.pcard-retry', role: 'button', text: key('screens.publicProfile.retry') },
  ],
  mount: mountPlayerCase,
};
const CLASSIC_ONLY = { ...PLAYER_PROFILE, provisional: false, rating: 1650, rank: 3 }, TURBO = { rating: 1031, provisional: true, rank: 5 };
const tag = (mode: string, rest = ''): string => `#m-player .me-tags > .me-rank.pcard-${mode}${rest}`;
const NO_MODES = '#m-player :is(.pcard-classic, .pcard-turbo)', NO_RATING = '#m-player .pcard-rating';
const playerModesCase: LibraryCase = {
  ...decl('player-modes'), title: 'Player profile · Classic and Turbo', group: 'Screens', owners: ['m-player'],
  description: 'A player with a Turbo rating (#2926) has one label per rated mode with rank and rating, in place of the labels of one mode; a dash stands for no rank. Without a Turbo match the card is the one of the other states, whether the server has Turbo on (`classic-only`) or off (`turbo-off`).',
  sources: [{ file: 'src/ui/components/profile-card.ts', symbol: 'profileCard', selector: '.pcard' }],
  obligations: ['The markup per state is covered by tests/unit/ui/ranked-modes.test.ts.'], capabilities: 'Real player screen factory and profile card; the read port is the fixture one.',
  expectations: [
    { state: 'turbo-off', selector: '#m-player .me-rank', text: key('screens.profile.rank', { rank: 3 }), absent: NO_MODES, act: openWith({ state: 'public', profile: CLASSIC_ONLY }) },
    { state: 'classic-only', selector: '#m-player .me-rank', text: key('screens.profile.rank', { rank: 3 }), absent: NO_MODES, act: openWith({ state: 'public', profile: { ...CLASSIC_ONLY, turbo: { rating: null, provisional: true, rank: null } } }) },
    { state: 'both', selector: tag('classic'), text: 'Classic #3 \u00b7 1650', absent: NO_RATING, act: openWith({ state: 'public', profile: { ...CLASSIC_ONLY, turbo: { ...TURBO, provisional: false } } }) },
    { state: 'both', selector: tag('turbo'), text: 'Turbo #5 \u00b7 1031' },
    { state: 'both-provisional', selector: tag('turbo'), text: 'Turbo #5 \u00b7 1031?', act: openWith({ state: 'public', profile: { ...CLASSIC_ONLY, turbo: TURBO } }) },
    { state: 'both-inactive', selector: tag('classic', '[title]'), text: 'Classic #\u2013 \u00b7 1650', act: openWith({ state: 'public', profile: { ...CLASSIC_ONLY, rank: null, turbo: TURBO } }) },
    { state: 'turbo-only', selector: tag('turbo'), text: 'Turbo #5 \u00b7 1031?', absent: `${tag('classic')}, ${NO_RATING}`, act: openWith({ state: 'public', profile: { ...CLASSIC_ONLY, rating: null, provisional: true, rank: null, turbo: TURBO } }) },
    { state: 'long', selector: tag('classic'), text: 'Classic #12345 \u00b7 1650?', act: openWith({ state: 'public', profile: { ...LONG_PROFILE, turbo: { rating: 1031, provisional: true, rank: 12345 } } }) },
  ],
  mount: mountPlayerCase,
};
// ---------------------------------------------------------------- My profile (#2325 T4, #2888)
/** The mounted own profile and the fixture state its ports read: signed in or guest, Purist. */
let own: { guest: boolean; purist: boolean; render(): void; model: Awaited<ReturnType<typeof screenModel>> } | null = null;
const ownState = (change: (o: NonNullable<typeof own>) => void | Promise<void>) => async (): Promise<void> => {
  if (!own) throw new Error('No own-profile case is mounted');
  await change(own); own.render();
};
const OWN_ME: LeaderboardMe = { state: 'listed', row: row(3, 'Robin', 'DE', 1540, { you: true, provisional: false }) };
async function mountOwnCase(fixture: FixtureContext, view: LeaderboardView = { status: 'ready', reply: reply(OWN_ME) }): Promise<void> {
  const [{ mountOwnProfile }, model] = await Promise.all([
    import('../../../src/ui/screens/own-profile'),
    screenModel(fixture, { profile: true, account: 'signed-in', board: {}, leaderboard: view }),
  ]);
  const state = { guest: false, purist: false, render: () => {}, model };
  const ctx = model.ctx;
  const handle = mountOwnProfile(cardRoot(), {
    ...ctx,
    cloud: { ...cloudOf(ctx), account: { get view() { return state.guest ? { ...ctx.cloud!.account.view, session: null } : ctx.cloud!.account.view; } } },
    query: { get features() { return { ...ctx.query.features, progression: !state.purist }; } },
    actions: { showProfile: from => fixture.emit({ name: 'own.edit', value: from }), openPlayer: id => fixture.emit({ name: 'own.public', value: id }) },
    home: { to: id => fixture.emit({ name: 'own.home', value: id }) },
  }, from => fixture.emit({ name: 'own.back', value: from }));
  ctx.router.register(handle.def, handle.el);
  state.render = handle.render;
  own = state;
  handle.open();
}
const ownRanks: Mutable<LeaderboardView> = { status: 'ready', reply: null };
const ranks = (classic: LeaderboardMe, turbo: LeaderboardMe | null) => ownState(() => { ownRanks.reply = turbo ? inMode('classic', turbo, classic, []) : reply(classic, []); });
const IDLE: LeaderboardMe = { state: 'inactive', rating: 1540, games: 20, provisional: false, hidden: false };
const RANK = '#m-me .me-tags > .me-rank';
const ownModesCase: LibraryCase = {
  ...decl('own-profile-modes'), title: 'My profile · Classic and Turbo', group: 'Screens', owners: ['m-me'],
  description: 'One label per rank, each with its mode, for a player with a Turbo rating (#2926); an inactive mode says so. Without a Turbo match the one label stays as it was, whether the server has Turbo on (`classic-only`) or off (`turbo-off`).',
  sources: [{ file: 'src/ui/components/profile-rank.ts', symbol: 'profileRanks / rankLabel', selector: '.me-rank' }],
  obligations: ['Which ranks a reply gives is covered by tests/unit/ui/profile-rank.test.ts.'], capabilities: 'Real own profile factory; the leaderboard port is the fixture one.',
  expectations: [
    { state: 'turbo-off', selector: `${RANK}:last-child`, text: key('screens.profile.rank', { rank: 3 }), absent: `${RANK} + .me-rank`, act: ranks(OWN_ME, null) },
    { state: 'classic-only', selector: `${RANK}:last-child`, text: key('screens.profile.rank', { rank: 3 }), absent: `${RANK} + .me-rank`, act: ranks(OWN_ME, { state: 'unrated' }) },
    { state: 'turbo-only', selector: `${RANK}:last-child`, text: named('screens.profile.rankIn', 'menu.online.rankedTurbo', { rank: 5 }), absent: `${RANK} + .me-rank`, act: ranks({ state: 'unrated' }, PROVISIONAL_ME) },
    { state: 'both', selector: `${RANK}:nth-child(2)`, text: named('screens.profile.rankIn', 'menu.online.rankedClassic', { rank: 3 }), act: ranks(OWN_ME, PROVISIONAL_ME) },
    { state: 'both', selector: `${RANK}:nth-child(3)`, text: named('screens.profile.rankIn', 'menu.online.rankedTurbo', { rank: 5 }) },
    { state: 'classic-inactive', selector: `${RANK}:nth-child(2)[title]`, text: named('screens.profile.inactiveIn', 'menu.online.rankedClassic'), also: `${RANK}:nth-child(3)`, act: ranks(IDLE, PROVISIONAL_ME) },
  ],
  mount: async fixture => { ownRanks.reply = reply(OWN_ME, []); await mountOwnCase(fixture, ownRanks); },
};
const ownCase: LibraryCase = {
  ...decl('own-profile'), title: 'My profile · every state', group: 'Screens', owners: ['m-me'],
  description: 'The active player (#2888), opened from the menu under the home profile button: the beach with the wobble in the equipped look, name with flag, level, leaderboard rank and the XP bar, then the statistics (#3076, every state in stats-stats, stats-empty and stats-numbers) Edit as a pencil on the picture, and Share link and Public profile in the bottom row, both only for the profile a signed-in account shows (#3258). An inactive player reads why there is no rank. Purist: name and flag only.',
  sources: [{ file: 'src/ui/screens/own-profile.ts', symbol: 'mountOwnProfile / ownHeroHtml', selector: '#m-me' }, { file: 'src/ui/components/profile-rank.ts', symbol: 'profileRank / rankLabel', selector: '.me-rank' }],
  obligations: ['Which profile has a public page is covered by tests/unit/ui/own-profile.test.ts; the #/me route and the former address of the statistics by tests/unit/app/screen-routes.test.ts.'],
  capabilities: 'Real screen factory, the game\'s wobble renderer, flags and close X; account, board and leaderboard ports are the fixture ones, the actions are emitted as events.',
  expectations: [
    { state: 'public', selector: '#m-me .me-name', text: () => own!.model.ctx.session.profile!.name, also: '#m-me .me-hero canvas[data-ready]' },
    { state: 'public', selector: '#m-me .me-rank', text: key('screens.profile.rank', { rank: 3 }), also: '#m-me .me-xp', absent: '#m-me .pcard' },
    { state: 'public', selector: '#me-top #me-edit:not([hidden])', role: 'button', attribute: ['aria-label', key('screens.ownProfile.edit')] },
    { state: 'public', selector: '#pf-stats .st-tile', absent: '#me-stats' },
    { state: 'public', selector: '#me-share:not([hidden])', role: 'button', text: key('screens.ownProfile.share') },
    { state: 'public', selector: '#me-public:not([hidden])', role: 'button', text: key('screens.ownProfile.public') },
    { state: 'public', selector: '#cardwrap > .ptitle #m-title', text: key('screens.ownProfile.title'), also: '#me-back.pclose' },
    { state: 'inactive', selector: '#m-me .me-rank[title]', text: key('screens.profile.rankInactive'), act: ownState(o => { (o.model.ctx.cloud!.leaderboard.view() as Mutable<LeaderboardView>).reply = reply({ state: 'inactive', rating: 1500, games: 30, provisional: false, hidden: false }); }) },
    { state: 'guest', selector: '#m-me .me-name', absent: '#me-public:not([hidden]), #m-me .me-rank', act: ownState(o => { o.guest = true; }) },
    { state: 'guest', selector: '#me-edit' },
    { state: 'long-name', selector: '#m-me .me-name', text: 'WWWWWWWWWWWWWW', act: ownState(o => { o.guest = false; o.model.ctx.session.profile!.name = 'WWWWWWWWWWWWWW'; }) },
    { state: 'purist', selector: '#m-me .me-name', absent: '#m-me :is(.me-tag, .me-xp)', act: ownState(o => { o.purist = true; }) },
  ],
  mount: fixture => mountOwnCase(fixture),
};
/** The own public page (#2888): the player screen on the public id of the profile the account shows. */
let ownPage: { board(visibility: 'public' | 'friends' | 'private'): Promise<void> } | null = null;
const ownPageState = (visibility: 'public' | 'friends' | 'private') => async (): Promise<void> => {
  if (!ownPage) throw new Error('No player-own case is mounted');
  await ownPage.board(visibility);
};
async function mountOwnPageCase(fixture: FixtureContext): Promise<void> {
  const [{ mountPlayer }, model] = await Promise.all([import('../../../src/ui/screens/player'), screenModel(fixture, { profile: true, account: 'signed-in', board: {} })]);
  let answer: PublicProfileRead = { state: 'public', profile: { ...PLAYER_PROFILE, relation: 'self' } };
  const cloud = cloudOf(model.ctx);
  const handle = mountPlayer(cardRoot(), { ...model.ctx, home: { to: () => fixture.emit({ name: 'player.back' }) }, cloud: { ...cloud, publicProfiles: { read: async () => answer } } });
  model.ctx.router.register(handle.def, handle.el);
  ownPage = { async board(visibility) {
    await cloud.board.setVisibility(visibility);
    // The server answers nobody about a private profile, not even its owner.
    answer = visibility === 'private' ? { state: 'not-found' } : { state: 'public', profile: { ...PLAYER_PROFILE, relation: 'self' } };
    handle.open(DEMO_PUBLIC_ID); await new Promise(done => setTimeout(done));
  } };
  await ownPage.board('public');
}
const ownPageCase: LibraryCase = {
  ...decl('player-own'), title: 'Public profile · my own', group: 'Screens', owners: ['m-player'],
  description: 'The own public page (#2888), opened from "My profile": the card everyone sees, with Share link under it. A Friends profile says that only friends can open the link; a private one says that nobody can, without a link to share. Both lead to the visibility choice in the Account window.',
  sources: [{ file: 'src/ui/screens/player.ts', symbol: 'mountPlayer / ownVisibility', selector: '#pl-own' }],
  obligations: ['Which page counts as the own one, and sharing, are covered by tests/unit/ui/player.test.ts.'],
  capabilities: 'Real player screen; reads, board and account ports are the fixture ones.',
  expectations: [
    { state: 'own-public', selector: '#pl-own:not([hidden]) #pl-share:not([hidden])', role: 'button', text: key('screens.ownProfile.share'), absent: '#pl-own-note:not([hidden])', act: ownPageState('public') },
    { state: 'own-friends', selector: '#pl-own-text', text: key('screens.ownProfile.friendsNote'), also: '#pl-share:not([hidden])', act: ownPageState('friends') },
    { state: 'own-friends', selector: '#pl-change', role: 'button', text: key('screens.ownProfile.visibility') },
    { state: 'own-private', selector: '#pl-own-text', text: key('screens.ownProfile.privateNote'), also: '#pl-change', absent: '#pl-share:not([hidden])', act: ownPageState('private') },
    { state: 'own-private', selector: '#m-player .pcard[data-state="private"] .me-name', text: 'Ada' },
  ],
  mount: mountOwnPageCase,
};
// ---------------------------------------------------------------- Player profile and friends (#2326)
/** The mounted friends-player case: what the read port answers next, its last read, and the friends port's next answer. */
let friendPlayer: { answer: PublicProfileRead; last: Promise<unknown>; handle: { open(id: string): void } } | null = null;
const openFriendRead = (answer: PublicProfileRead) => async (): Promise<void> => {
  if (!friendPlayer) throw new Error('No player-friends case is mounted');
  friendPlayer.answer = answer; friendPlayer.handle.open(PID.Ada);
  await friendPlayer.last; await Promise.resolve();
};
/** A signed-in read by relation; a friend's read carries the head-to-head score from the reader's side (#2329). */
const withRelation = (relation: NonNullable<PublicProfile['relation']>, canRequest = false, score?: PublicProfile['score']): PublicProfileRead =>
  ({ state: 'public', profile: { ...PLAYER_PROFILE, relation, canRequest, ...(score ? { score } : {}) } });
async function mountPlayerFriendsCase(fixture: FixtureContext): Promise<void> {
  const [{ mountPlayer }, model] = await Promise.all([import('../../../src/ui/screens/player'), screenModel(fixture, { account: 'signed-in' })]);
  const state = { answer: withRelation('none', true), last: Promise.resolve() as Promise<unknown>, handle: { open: (_id: string) => {} } };
  const read = (): Promise<PublicProfileRead> => { const p = Promise.resolve(state.answer); state.last = p; return p; };
  const friends = {
    send: async (id: string) => { fixture.emit({ name: 'friends.send', value: id }); return { ok: true, result: 'sent' } as const; },
    accept: async (id: string) => { fixture.emit({ name: 'friends.accept', value: id }); return { ok: true, result: 'done' } as const; },
  };
  const handle = mountPlayer(cardRoot(), { ...model.ctx, home: { to: () => fixture.emit({ name: 'player.back' }) }, cloud: { ...cloudOf(model.ctx), publicProfiles: { read }, friends } });
  model.ctx.router.register(handle.def, handle.el);
  state.handle = handle; friendPlayer = state;
  await openFriendRead(state.answer)();
}
const playerFriendsCase: LibraryCase = {
  ...decl('player-friends'), title: 'Player profile · friend actions', group: 'Screens', owners: ['m-player'],
  description: 'The friend action under a player\'s card (#2326) for a signed-in viewer, by how the viewer stands to the player: Add friend, Request sent (disabled) after a request, Accept for a request the player sent, and the Friends mark; the card of a friend has the head-to-head line (#2329: won : lost and the number of matches, 0 : 0 before the first match). A Friends profile of someone the viewer is not friends with shows the private card (name and "Private profile") with Add friend while requests are allowed. A guest and the own profile get no action. Production screen + fixture read and friends ports; requests are emitted as `friends.*` events.',
  sources: [
    { file: 'src/ui/screens/player.ts', symbol: 'mountPlayer / playerFriendState / playerCardModel', selector: '#pl-friend' },
    { file: 'src/ui/components/friend-action.ts', symbol: 'friendActionHtml', selector: '.fr-action' },
  ],
  obligations: ['The read with a session and the 403 friends-only mapping are covered by tests/unit/app/public-profile.test.ts; the action per relation by tests/unit/ui/player-friends.test.ts and tests/unit/ui/friend-action.test.ts.'],
  capabilities: 'Real player screen factory, profile card and friend action; read and friends ports are the fixture ones.',
  expectations: [
    { state: 'add-friend', selector: '#pl-friend button.fr-action[data-friend="add"]:not(:disabled)', role: 'button', text: key('screens.friends.add'), also: '#m-player .pcard[data-state="public"]', absent: '#m-player .pcard-h2h' },
    { state: 'request-sent', selector: '#pl-friend button.fr-action[data-friend="sent"]:disabled', text: key('screens.friends.sent'), act: () => click('#pl-friend button[data-friend="add"]') },
    { state: 'accept-request', selector: '#pl-friend button.primary.fr-action[data-friend="accept"]', role: 'button', text: key('screens.friends.accept'), act: openFriendRead(withRelation('incoming')) },
    { state: 'friends-mark', selector: '#pl-friend .fr-mark', text: key('screens.friends.mark'), absent: '#pl-friend button', act: openFriendRead(withRelation('friend', false, { won: 12, lost: 9 })) },
    { state: 'friends-mark', selector: '#m-player .pcard-h2h .pcard-h2h-value[role="img"]', text: '12 : 9', also: '#m-player .pcard-h2h .pcard-h2h-label' },
    { state: 'friends-mark', selector: '#m-player .pcard-h2h .pcard-h2h-matches', text: () => `\u00b7 ${t('screens.publicProfile.headToHeadMatches', { n: 21 })}` },
    { state: 'friend-unplayed', selector: '#m-player .pcard-h2h .pcard-h2h-value', text: '0 : 0', also: '#pl-friend .fr-mark', act: openFriendRead(withRelation('friend', false, { won: 0, lost: 0 })) },
    { state: 'friends-only', selector: '#m-player .pcard[data-state="private"] .pcard-status', text: key('screens.publicProfile.private'), absent: '#pl-friend button', act: openFriendRead({ state: 'friends-only', name: 'Ada', canRequest: false, relation: 'none' }) },
    { state: 'friends-only', selector: '#m-player .pcard[data-state="private"] .me-name', text: 'Ada' },
    { state: 'friends-only-add', selector: '#pl-friend button.fr-action[data-friend="add"]', text: key('screens.friends.add'), also: '#m-player .pcard[data-state="private"]', act: openFriendRead({ state: 'friends-only', name: 'Ada', canRequest: true, relation: 'none' }) },
    { state: 'self', selector: '#m-player .pcard[data-state="public"]', absent: '#pl-friend > *', act: openFriendRead(withRelation('self')) },
  ],
  mount: mountPlayerFriendsCase,
};
export const catalogCases = [...leaderboardCases, modesCase, podiumCase, rowsCase, playerCase, playerModesCase, ownModesCase, ownCase, ownPageCase, playerFriendsCase];
