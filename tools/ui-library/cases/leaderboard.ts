import { decl } from './leaderboard.decl';
export { order } from './leaderboard.decl';
import type { FixtureContext, LibraryCase, SourceRef, StateExpectation } from '../types';
import type { LeaderboardView } from '../../../src/ui/contracts/leaderboard';
import type { LeaderboardMe, LeaderboardReply, LeaderboardRow } from '@wobble/shared/protocol';
import { screenModel } from '../screen-fixture';
import { click } from '../acts';
import { t, type TextKey } from '../../../src/i18n';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const cardRoot = (): HTMLElement => document.getElementById('cardwrap')!;
const NOTE = 'Production view + fixture ports: the leaderboard port returns a view the case sets per state, refresh and "Hide me" are emitted as events; nothing leaves the frame.';
const sources: SourceRef[] = [
  { file: 'src/ui/screens/leaderboard.ts', symbol: 'mountLeaderboard / leaderboardBody / leaderboardRow / leaderboardMe', selector: '#m-leaderboard' },
  { file: 'src/ui/contracts/leaderboard.ts', symbol: 'LeaderboardView' }, { file: 'packages/shared/src/protocol/leaderboard.ts', symbol: 'LeaderboardReply' },
];
const obligations = ['The request, the 401/410/500 mapping and the stale-reply guard are covered by tests/unit/app/leaderboard.test.ts; the HTML per state by tests/unit/ui/leaderboard-screen.test.ts.'];

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
const row = (rank: number, name: string, country: string, rating: number, extra: Partial<LeaderboardRow> = {}): LeaderboardRow =>
  ({ rank, name, country, rating, games: 40, provisional: false, you: false, ...extra });
const TOP: LeaderboardRow[] = [
  row(1, 'Malik', 'TR', 1712), row(2, 'Ada', 'DE', 1688), row(3, 'Juno', 'XX', 1650), row(4, 'Bo', 'AT', 1604, { provisional: true, games: 4 }), row(5, 'Kenji', 'JP', 1590),
];
const LONG = 'Wolfgang Amadeus W';
const reply = (me: LeaderboardMe, top: LeaderboardRow[] = TOP): LeaderboardReply => ({ top, me, asOf: Date.parse('2026-11-22T10:00:00Z'), activeDays: 30, regional: [] });
const mine = (rank: number): LeaderboardMe => ({ state: 'listed', row: row(rank, 'Ada', 'DE', rank === 2 ? 1688 : 1180, { you: true }) });
const withMe = (me: LeaderboardMe): LeaderboardRow[] => TOP.map(r => me.state === 'listed' && r.rank === me.row.rank ? { ...r, you: true } : r);

/** The mounted case: its view object (returned by the fixture port) and the screen's render. */
let live: { view: Mutable<LeaderboardView>; render(): void } | null = null;
const set = (status: LeaderboardView['status'], next: LeaderboardReply | null) => (): void => {
  if (!live) throw new Error('No leaderboard case is mounted');
  Object.assign(live.view, { status, reply: next }); live.render();
};

async function mount(fixture: FixtureContext, hidden: boolean, initial: LeaderboardView): Promise<void> {
  const view: Mutable<LeaderboardView> = { ...initial };
  const [{ mountLeaderboard }, model] = await Promise.all([
    import('../../../src/ui/screens/leaderboard'),
    screenModel(fixture, { profile: true, account: 'signed-in', board: { status: 'ready', hidden }, leaderboard: view }),
  ]);
  const handle = mountLeaderboard(cardRoot(), model.ctx, () => fixture.emit({ name: 'leaderboard.back' }));
  model.ctx.router.register(handle.def, handle.el);
  handle.show();
  live = { view, render: () => handle.render() };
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
const SWITCH = '#lb-hiddenrow:not([hidden]) #lb-hidden button[role=switch]';
const ready = (me: LeaderboardMe) => set('ready', reply(me, withMe(me)));
const expectations: StateExpectation[] = [
  { state: 'off', selector: '#lb-body .lb-status', text: key('screens.leaderboard.signin'), absent: '#lb-hiddenrow:not([hidden])', act: set('off', null) },
  { state: 'off', selector: '#lb-body', absent: '#lb-rulesrow:not([hidden])' },
  { state: 'off', selector: '#lb-body', absent: '#lb-scopes:not([hidden])' },
  // Loading and error keep the tab row and the list area of the board (#2313).
  { state: 'loading', selector: '#lb-body[aria-busy="true"] .lb-status', text: key('screens.leaderboard.loading'), absent: '.lb-list', act: set('loading', null) },
  { state: 'loading', selector: `${TABS} #lb-scope-global[aria-selected="true"]`, text: key('screens.leaderboard.scopeGlobal') },
  { state: 'error', selector: '#lb-body .lb-status', text: key('screens.leaderboard.error'), act: set('error', null) },
  { state: 'error', selector: `${TABS} #lb-scope-global[aria-selected="true"]`, text: key('screens.leaderboard.scopeGlobal') },
  { state: 'error', selector: '#lb-retry', text: key('screens.leaderboard.retry') },
  { state: 'empty', selector: '#lb-body .lb-status', text: key('screens.leaderboard.empty'), absent: '.lb-row', act: set('ready', reply({ state: 'unrated' }, [])) },
  { state: 'empty', selector: '#lb-body .lb-me', text: key('screens.leaderboard.meUnrated') },
  { state: 'ready', selector: '.lb-list .lb-row.you[aria-current="true"] .lb-name', text: 'Ada', absent: '.lb-gap', act: ready(mine(2)) },
  { state: 'ready', selector: '.lb-row:nth-child(4) .lb-prov[title]', text: '?' },
  { state: 'ready', selector: SWITCH, attribute: ['aria-checked', 'false'] },
  { state: 'ready', selector: `${TABS} #lb-scope-global[aria-selected="true"]`, text: key('screens.leaderboard.scopeGlobal'), absent: '#lb-scope-continent' },
  { state: 'ready', selector: '#lb-rulesrow:not([hidden]) #l-lb-rules', text: key('screens.leaderboard.rules') },
  { state: 'rules-help', selector: '#lb-rules-help .helppanel:not([hidden])', text: () => `${t('screens.leaderboard.activeHint', { days: 30 })} ${t('screens.leaderboard.regionHint')}`, act: () => click('#lb-rules-help .helpbtn') },
  { state: 'outside', selector: '.lb-list .lb-gap + .lb-row.you .lb-rank', text: '140', act: ready(mine(140)) },
  { state: 'outside', selector: '.lb-list .lb-gap + .lb-row.you .lb-rating', text: '1180' },
  { state: 'no-entry', selector: '#lb-body .lb-me', text: key('screens.leaderboard.meNoEntry', { rating: 1180 }), absent: '.lb-row.you', act: ready({ state: 'no-entry', rating: 1180, games: 9, provisional: true }) },
  { state: 'no-entry', selector: '#lb-body .lb-me .lb-prov[title]', text: '?' },
  { state: 'unrated', selector: '#lb-body .lb-me', text: key('screens.leaderboard.meUnrated'), absent: '.lb-row.you', act: ready({ state: 'unrated' }) },
  { state: 'inactive', selector: '#lb-body .lb-me', text: key('screens.leaderboard.meInactive', { days: 30 }), absent: '.lb-row.you', act: ready({ state: 'inactive', rating: 1180, games: 9, provisional: true, hidden: false }) },
  { state: 'tie', selector: '.lb-list .lb-row:nth-child(2) .lb-rank', text: '2', act: set('ready', reply({ state: 'unrated' }, [
    row(1, 'Malik', 'TR', 1712), row(2, 'Ada', 'DE', 1688), row(2, 'Juno', 'XX', 1688), row(4, 'Bo', 'AT', 1604),
  ])) },
  { state: 'tie', selector: '.lb-list .lb-row:nth-child(3) .lb-rank', text: '2' },
  { state: 'tie', selector: '.lb-list .lb-row:nth-child(4) .lb-rank', text: '4' },
  { state: 'long-name', selector: '.lb-row.you .lb-name', text: LONG, act: () => {
    const me: LeaderboardMe = { state: 'listed', row: row(3, LONG, 'XX', 1650, { you: true }) };
    set('ready', reply(me, TOP.map(r => r.rank === 3 ? me.row : r)))();
  } },
  { state: 'scopes', selector: `${TABS} #lb-scope-global[aria-selected="true"]`, text: key('screens.leaderboard.scopeGlobal'), act: regional(REGIONAL) },
  { state: 'scopes', selector: `${TABS} #lb-scope-continent[aria-selected="false"]`, text: key('screens.leaderboard.continent.EU') },
  { state: 'scopes', selector: `${TABS} #lb-scope-country[aria-selected="false"]`, text: key('country.DE') },
  { state: 'scopes', selector: '.lb-list .lb-row:nth-child(5) .lb-name', text: 'Kenji' },
  { state: 'scope-country', selector: `${TABS} #lb-scope-country[aria-selected="true"]`, text: key('country.DE'), act: () => click('#lb-scope-country') },
  { state: 'scope-country', selector: '.lb-list .lb-row.you .lb-rank', text: '1' },
  { state: 'scope-country', selector: '.lb-list .lb-row:nth-child(2) .lb-name', text: 'Lena', absent: '.lb-row:nth-child(3)' },
  { state: 'scope-fallback', selector: `${TABS} #lb-scope-global[aria-selected="true"]`, text: key('screens.leaderboard.scopeGlobal'), absent: '#lb-scope-country', act: regional(REGIONAL.slice(0, 1)) },
  { state: 'scope-fallback', selector: '.lb-list .lb-row.you .lb-rank', text: '2', absent: '#lb-retry' },
  { state: 'guest', selector: '#lb-body .lb-me', text: key('screens.leaderboard.meGuest'), absent: '.lb-row.you', act: set('ready', GUEST) },
  { state: 'guest', selector: '#lb-body #lb-signin', text: key('screens.leaderboard.signIn'), absent: '#lb-hiddenrow:not([hidden])' },
  { state: 'guest', selector: `${TABS} #lb-scope-country`, text: key('country.DE') },
  { state: 'guest', selector: '#lb-rulesrow:not([hidden]) #l-lb-rules', text: key('screens.leaderboard.rules') },
];

export const leaderboardCases: LibraryCase[] = [
  {
    ...decl('leaderboard'), title: 'Leaderboard · every state', group: 'Screens', owners: ['m-leaderboard'],
    description: `Sign-in hint (only without an account server), loading (Global tab and list area already in place), error with Retry, empty board with the own line, the own row highlighted inside the top, the own row after a gap (rank 140), no entry (provisional mark under 10 games), unrated, inactive (no ranked duel in 30 days), tied ranks as the server sent them (1, 2, 2, 4) and a long name that wraps to two lines. The rules tip (who is listed, when regional boards appear) in its own row. With regional boards (#1699) the scope tabs Global, continent and country; the country board selected; and Global again when the selected board is gone from the next reply. A player without an account (#2322) sees the public board with the regional boards of the local profile's country and, in place of the own line, the invitation with Sign in. The card keeps one size in every state (#2313). ${NOTE}`,
    sources, obligations, capabilities: 'Real leaderboard factory, flags, toggle switch and close X; the profile and board entry live in the fixture.',
     expectations,
    mount: fixture => mount(fixture, false, { status: 'ready', reply: reply(mine(2), withMe(mine(2))) }),
  },
  {
    ...decl('leaderboard-hidden'), title: 'Leaderboard · hidden', group: 'Screens', owners: ['m-leaderboard'],
    description: `"Hide me" is on: the switch is checked and the own line names the rating (20 games, so no provisional mark). ${NOTE}`,
    sources, obligations, capabilities: 'Real leaderboard factory and toggle switch; the board entry port is the fixture one.',
     expectations: [
      { state: 'hidden', selector: '#lb-body .lb-me', text: key('screens.leaderboard.meHidden', { rating: 1234 }), absent: '.lb-row.you' },
      { state: 'hidden', selector: SWITCH, attribute: ['aria-checked', 'true'] },
      { state: 'hidden', selector: '#lb-body .lb-me', absent: '.lb-me .lb-prov' },
      { state: 'hidden', selector: '#lb-hidden-help .helpbtn', attribute: ['aria-expanded', 'false'] },
      { state: 'hide-help', selector: '#lb-hidden-help .helppanel:not([hidden])', text: key('screens.profile.boardHiddenHint'), act: () => click('#lb-hidden-help .helpbtn') },
    ],
    mount: fixture => mount(fixture, true, { status: 'ready', reply: reply({ state: 'hidden', rating: 1234, games: 20, provisional: false }) }),
  },
];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = leaderboardCases;
