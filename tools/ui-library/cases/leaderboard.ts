import { decl } from './leaderboard.decl';
export { order } from './leaderboard.decl';
import type { FixtureContext, LibraryCase, Mutable, SourceRef, StateExpectation } from '../types';
import { cardRoot } from '../case-setup';
import type { LeaderboardView } from '../../../src/ui/contracts/leaderboard';
import type { LeaderboardMe, LeaderboardReply, LeaderboardRow, PublicProfile } from '@wobble/shared/protocol';
import type { PublicProfileRead } from '../../../src/ui/contracts/public-profile';
import { screenModel } from '../screen-fixture';
import { click } from '../acts';
import { cloudOf } from '../cloud-fixture';
import { t, type TextKey } from '../../../src/i18n';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const NOTE = 'Production view + fixture ports: the leaderboard port returns a view the case sets per state, refresh and "Hide me" are emitted as events; nothing leaves the frame.';
const sources: SourceRef[] = [
  { file: 'src/ui/screens/leaderboard.ts', symbol: 'mountLeaderboard / leaderboardBody / leaderboardRow / leaderboardMe', selector: '#m-leaderboard' },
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
/** A longer board (#2818): 45 places with long names on and below the medals; the own row sits at `own`. */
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
let live: { view: Mutable<LeaderboardView>; render(): void } | null = null;
const set = (status: LeaderboardView['status'], next: LeaderboardReply | null) => (): void => {
  if (!live) throw new Error('No leaderboard case is mounted');
  Object.assign(live.view, { status, reply: next }); live.render();
};

async function mount(fixture: FixtureContext, visibility: 'public' | 'private', initial: LeaderboardView): Promise<void> {
  const view: Mutable<LeaderboardView> = { ...initial };
  const [{ mountLeaderboard }, model] = await Promise.all([
    import('../../../src/ui/screens/leaderboard'),
    screenModel(fixture, { profile: true, account: 'signed-in', board: { status: 'ready', visibility }, leaderboard: view }),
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
const VIS = '#lb-visrow:not([hidden]) #lb-vis[role=group][aria-labelledby="l-lb-vis"]';
const ready = (me: LeaderboardMe) => set('ready', reply(me, withMe(me)));
const expectations: StateExpectation[] = [
  { state: 'off', selector: '#lb-body .lb-status', text: key('screens.leaderboard.signin'), absent: '#lb-visrow:not([hidden])', act: set('off', null) },
  { state: 'off', selector: '#lb-body .empty-state > .empty-icon[aria-hidden="true"] svg' },
  { state: 'off', selector: '#lb-body', absent: '#lb-rulesrow:not([hidden])' },
  { state: 'off', selector: '#lb-body', absent: '#lb-scopes:not([hidden])' },
  // Loading and error keep the tab row and the list area of the board (#2313).
  { state: 'loading', selector: '#lb-body[aria-busy="true"] .lb-status', text: key('screens.leaderboard.loading'), absent: '.lb-list', act: set('loading', null) },
  { state: 'loading', selector: `${TABS} #lb-scope-global[aria-selected="true"]`, text: key('screens.leaderboard.scopeGlobal') },
  { state: 'error', selector: '#lb-body .lb-status', text: key('screens.leaderboard.error'), act: set('error', null) },
  { state: 'error', selector: `${TABS} #lb-scope-global[aria-selected="true"]`, text: key('screens.leaderboard.scopeGlobal') },
  { state: 'error', selector: '#lb-retry', text: key('screens.leaderboard.retry') },
  { state: 'empty', selector: '#lb-body .lb-status', text: key('screens.leaderboard.empty'), absent: '.lb-row', act: set('ready', reply({ state: 'unrated' }, [])) },
  { state: 'empty', selector: '#lb-body .empty-state > .empty-icon[aria-hidden="true"] svg' },
  { state: 'empty', selector: '#lb-body .lb-me', text: key('screens.leaderboard.meUnrated') },
  { state: 'ready', selector: '.lb-list .lb-row.you[aria-current="true"] .lb-name', text: 'Ada', absent: '.lb-gap', act: ready(mine(2)) },
  { state: 'ready', selector: '.lb-row:nth-child(4) .lb-prov[title]', text: '?' },
  // A name with a public id links to the public profile (#2325); a row without one keeps the plain name.
  { state: 'ready', selector: `.lb-row:nth-child(1) a.lb-name[href="#/p/${PID.Malik}"]`, text: 'Malik', role: 'link' },
  { state: 'ready', selector: '.lb-row:nth-child(3) span.lb-name', text: 'Juno' },
  { state: 'ready', selector: `${VIS} .chip.on:nth-child(1)[aria-pressed="true"]`, text: key('screens.profile.visibilityPublic') },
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
  // Medals on the places 1 to 3 (#2818): the own row keeps its highlight with a medal; a reload keeps the board without a loading line.
  { state: 'medals', selector: '.lb-list .lb-row.place-1:nth-child(1) .lb-rank', text: '1', act: set('ready', full(2)) },
  { state: 'medals', selector: '.lb-list .lb-row.you.place-2:nth-child(2) .lb-rank', text: '2' },
  { state: 'medals', selector: '.lb-list .lb-row.place-3:nth-child(3) .lb-rank', text: '3', absent: '.lb-row:nth-child(n+4):is(.place-1,.place-2,.place-3)' },
  { state: 'reloading', selector: '#lb-body[aria-busy="true"] .lb-row.you.place-2 .lb-rank', text: '2', absent: '#lb-body .lb-status', act: set('loading', full(2)) },
  { state: 'place-40', selector: '.lb-list .lb-row.you:nth-child(40) .lb-rank', text: '40', absent: '.lb-gap', act: set('ready', full(40)) },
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
  { state: 'guest', selector: '#lb-body #lb-signin', text: key('screens.leaderboard.signIn'), absent: '#lb-visrow:not([hidden])' },
  { state: 'guest', selector: `${TABS} #lb-scope-country`, text: key('country.DE') },
  { state: 'guest', selector: '#lb-rulesrow:not([hidden]) #l-lb-rules', text: key('screens.leaderboard.rules') },
];

const leaderboardCases: LibraryCase[] = [
  {
    ...decl('leaderboard'), title: 'Leaderboard · every state', group: 'Screens', owners: ['m-leaderboard'],
    description: `Sign-in hint (only without an account server), loading (Global tab and list area already in place), error with Retry, empty board with the own line, the own row highlighted inside the top, the own row after a gap (rank 140), no entry (provisional mark under 10 games), unrated, inactive (no ranked duel in 30 days), tied ranks as the server sent them (1, 2, 2, 4) a long name that wraps to two lines, the medals on the places 1 to 3 with the own row on place 2 (#2818), the same list while it reloads, and the own row on place 40 of a longer list. The rules tip (who is listed, when regional boards appear) in its own row. With regional boards (#1699) the scope tabs Global, continent and country; the country board selected; and Global again when the selected board is gone from the next reply. A player without an account (#2322) sees the public board with the regional boards of the local profile's country and, in place of the own line, the invitation with Sign in. The card keeps one size in every state (#2313). ${NOTE}`,
    sources, obligations, capabilities: 'Real leaderboard factory, flags, visibility chips and close X; the profile and board entry live in the fixture.',
     expectations,
    mount: fixture => mount(fixture, 'public', { status: 'ready', reply: reply(mine(2), withMe(mine(2))) }),
  },
  {
    ...decl('leaderboard-hidden'), title: 'Leaderboard · private', group: 'Screens', owners: ['m-leaderboard'],
    description: `The profile is Private (#2325 T3, the former "Hide me"): the Private chip is selected and the own line names the rating (20 games, so no provisional mark). ${NOTE}`,
    sources, obligations, capabilities: 'Real leaderboard factory and visibility chips; the board entry port is the fixture one.',
     expectations: [
      { state: 'hidden', selector: '#lb-body .lb-me', text: key('screens.leaderboard.meHidden', { rating: 1234 }), absent: '.lb-row.you' },
      { state: 'hidden', selector: `${VIS} .chip.on:nth-child(3)[aria-pressed="true"]`, text: key('screens.profile.visibilityPrivate') },
      { state: 'hidden', selector: '#lb-body .lb-me', absent: '.lb-me .lb-prov' },
      { state: 'hidden', selector: '#lb-vis-help .helpbtn', attribute: ['aria-expanded', 'false'] },
      { state: 'hide-help', selector: '#lb-vis-help .helppanel:not([hidden])', text: key('screens.profile.visibilityHint'), act: () => click('#lb-vis-help .helpbtn') },
    ],
    mount: fixture => mount(fixture, 'private', { status: 'ready', reply: reply({ state: 'hidden', rating: 1234, games: 20, provisional: false }) }),
  },
];

/** Canonical group export consumed by manifest discovery. */
// ---------------------------------------------------------------- Public player profile (#2325)
const PLAYER_PROFILE: PublicProfile = {
  name: 'Ada', country: 'DE', level: 12, rating: 1688, provisional: true, rank: 2,
  stats: { matches: 48, wins: 31, bestStreak: 7, onlineWins: 12, smashes: 156, seconds: 9000 },
  look: { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' },
};
/** The mounted player screen: what its read port answers next (`null`: no answer, the read stays in flight) and its last read. */
let player: { answer: PublicProfileRead | null; last: Promise<unknown>; handle: { open(id: string): void } } | null = null;
const openWith = (answer: PublicProfileRead | null) => async (): Promise<void> => {
  if (!player) throw new Error('No player case is mounted');
  player.answer = answer; player.handle.open(PID.Ada);
  await player.last; await Promise.resolve();
};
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
  description: 'The public profile of a player (#2325), opened from a leaderboard name or a #/p/ link, signed in or not. Layout A: the wobble of the player on the left in its equipped head shape, part, colour and ball, name with flag, level and rank pills, the rating with the provisional mark, and below six tiles of numbers the server counts: matches, win rate, best streak, online wins, smashes and play time. Loading, a profile that does not exist or is not public, and the offline line with Retry. The private card (name and "Private profile") is not reachable from the screen; the case shows the card itself. Production screen + fixture read port; nothing leaves the frame.',
  sources: [
    { file: 'src/ui/screens/player.ts', symbol: 'mountPlayer', selector: '#m-player' },
    { file: 'src/ui/components/profile-card.ts', symbol: 'profileCard', selector: '.pcard' },
  ],
  obligations: ['The read and its 200/404/429/5xx/network mapping are covered by tests/unit/app/public-profile.test.ts; the card per state, the zero and dash values and a profile without a look by tests/unit/ui/profile-card.test.ts; the #/p/ route by tests/unit/app/screen-routes.test.ts.'],
  capabilities: 'Real player screen factory, profile card, statistics tiles, the game\'s wobble and ball renderer, flags and close X; the read port is the fixture one.',
  expectations: [
    { state: 'public', selector: '#m-player .pcard[data-state="public"] .pcard-name', text: 'Ada' },
    { state: 'public', selector: '#m-player .pcard .pcard-wobble.drawn[aria-hidden="true"] canvas.pcard-look[data-ready]' },
    { state: 'public', selector: '#m-player .pcard-stats [data-stat="games"] b', text: '48' },
    { state: 'public', selector: '#m-player .pcard-stats [data-stat="winRate"] b', text: '65 %' },
    { state: 'public', selector: '#m-player .pcard-stats [data-stat="streak"] b', text: '7' },
    { state: 'public', selector: '#m-player .pcard-stats [data-stat="onlineWins"] .sl', text: key('ach.onlinewins.name') },
    { state: 'public', selector: '#m-player .pcard-stats [data-stat="smashes"] b', text: '156' },
    { state: 'public', selector: '#m-player .pcard-stats [data-stat="time"] b', text: '2 h 30 min' },
    { state: 'public', selector: '#m-player .pcard-level', text: key('screens.profile.level', { level: 12 }) },
    { state: 'public', selector: '#m-player .pcard-rank', text: key('screens.profile.rank', { rank: 2 }) },
    { state: 'public', selector: '#m-player .pcard-rating .pcard-rating-value', text: '1688' },
    { state: 'public', selector: '#m-player .pcard-rating .lb-prov[title]', text: '?' },
    { state: 'public', selector: '#cardwrap > .ptitle #m-title', text: key('screens.publicProfile.title') },
    { state: 'public', selector: '#pl-back.pclose', role: 'button', absent: '.pcard-retry' },
    { state: 'private', selector: '#m-player .pcard[data-state="private"] .pcard-status', text: key('screens.publicProfile.private'), absent: '.pcard-rank', act: async () => {
      const { profileCard } = await import('../../../src/ui/components/profile-card');
      document.getElementById('pl-body')!.innerHTML = profileCard({ state: 'private', name: 'Ada' });
    } },
    { state: 'private', selector: '#m-player .pcard[data-state="private"] .pcard-name', text: 'Ada' },
    { state: 'not-found', selector: '#m-player .pcard[data-state="not-found"] .pcard-status', text: key('screens.publicProfile.notFound'), absent: '.pcard-retry', act: openWith({ state: 'not-found' }) },
    { state: 'loading', selector: '#m-player .pcard[data-state="loading"][aria-busy="true"] .pcard-status[role="status"]', text: key('screens.publicProfile.loading'), act: openWith(null) },
    { state: 'offline', selector: '#m-player .pcard[data-state="offline"] .pcard-status', text: key('screens.publicProfile.offline'), act: openWith({ state: 'offline' }) },
    { state: 'offline', selector: '#m-player button.pcard-retry', role: 'button', text: key('screens.publicProfile.retry') },
  ],
  mount: mountPlayerCase,
};
// ---------------------------------------------------------------- Own profile card (#2325 T4)
/** The mounted own card and the fixture state its ports read: signed in or guest, the stats of the profile, Purist. */
let own: { guest: boolean; purist: boolean; render(): void; model: Awaited<ReturnType<typeof screenModel>> } | null = null;
const ownState = (change: (o: NonNullable<typeof own>) => void | Promise<void>) => async (): Promise<void> => {
  if (!own) throw new Error('No own-profile case is mounted');
  await change(own); own.render();
};
const OWN_ME: LeaderboardMe = { state: 'listed', row: row(3, 'Robin', 'DE', 1540, { you: true, provisional: false }) };
async function mountOwnCase(fixture: FixtureContext): Promise<void> {
  const [{ mountOwnProfile }, model] = await Promise.all([
    import('../../../src/ui/screens/own-profile'),
    screenModel(fixture, { profile: true, account: 'signed-in', board: {}, leaderboard: { status: 'ready', reply: reply(OWN_ME) }, referral: { status: 'loading', reply: null } }),
  ]);
  const state = { guest: false, purist: false, render: () => {}, model };
  const ctx = model.ctx;
  const handle = mountOwnProfile(cardRoot(), {
    ...ctx,
    cloud: { ...cloudOf(ctx), account: { get view() { return state.guest ? { ...ctx.cloud!.account.view, session: null } : ctx.cloud!.account.view; } } },
    query: { get features() { return { ...ctx.query.features, progression: !state.purist }; } },
    actions: { showProfile: (from, tab) => fixture.emit(tab === 'invite' ? { name: 'own.invite', value: `${from}:${tab}` } : { name: 'own.edit', value: from }), showStats: (from, tab) => fixture.emit({ name: 'own.stats', value: `${from}:${tab}` }) },
    home: { to: () => fixture.emit({ name: 'own.back' }) },
  });
  ctx.router.register(handle.def, handle.el);
  state.render = handle.render;
  own = state;
  handle.open();
}
const ownCase: LibraryCase = {
  ...decl('own-profile'), title: 'Own profile · every state', group: 'Screens', owners: ['m-me'],
  description: 'The player\'s own profile (#2325 T4), opened by the home profile pill: the card of the public page from local data (the wobble in the equipped look, name with flag, level and rank pills, the rating, six tiles), then Edit profile, All my statistics and, for a signed-in account, Share link. The tiles count this device\'s games while the public page shows the numbers the server counted, so a signed-in owner reads a line that says so. Private: the share action is disabled, a line says visitors cannot open the link and leads to the visibility choice. Friends (#2326): the share action stays and the line says only friends can open the link. A guest has no public address and no share action. No matches yet: zeros and a dash for the win rate. Invite friends follows Share link and opens the invite tab for a signed-in player outside Purist. Purist: no level pill or invite action.',
  sources: [
    { file: 'src/ui/screens/own-profile.ts', symbol: 'mountOwnProfile / ownShare', selector: '#m-me' },
    { file: 'src/ui/components/profile-card.ts', symbol: 'profileCard / ownCardModel', selector: '.pcard' },
  ],
  obligations: ['The model from local data, the share states and the pill are covered by tests/unit/ui/own-profile.test.ts; the #/me route and the statistics opened from the card by tests/unit/app/screen-routes.test.ts.'],
  capabilities: 'Real own-profile screen factory, profile card, statistics tiles, the game\'s wobble and ball renderer, flags and close X; account, board and leaderboard ports are the fixture ones, the actions are emitted as events.',
  expectations: [
    { state: 'public', selector: '#m-me .pcard[data-state="own"] .pcard-name', text: () => own!.model.ctx.session.profile!.name, also: '#m-me .pcard-wobble.drawn canvas.pcard-look[data-ready]' },
    { state: 'public', selector: '#m-me .pcard-rank', text: key('screens.profile.rank', { rank: 3 }), also: '#m-me .pcard-level' },
    { state: 'public', selector: '#m-me .pcard-rating .pcard-rating-value', text: '1540' },
    { state: 'public', selector: '#m-me .pcard-stats [data-stat="games"] b', text: () => String(own!.model.ctx.session.stats[own!.model.ctx.session.profile!.id].games) },
    { state: 'public', selector: '#me-note:not([hidden])', text: key('screens.ownProfile.localNote') },
    { state: 'public', selector: '#me-share:not([hidden]):not(:disabled)', role: 'button', text: key('screens.ownProfile.share'), absent: '#me-private:not([hidden])' },
    { state: 'public', selector: '#me-edit', role: 'button', text: key('screens.ownProfile.edit'), also: '#me-stats' },
    { state: 'public', selector: '#me-invite:not([hidden])', role: 'button', text: key('referral.tab') },
    { state: 'public', selector: '#cardwrap > .ptitle #m-title', text: key('screens.ownProfile.title'), also: '#me-back.pclose' },
    { state: 'private', selector: '#me-share:not([hidden]):disabled[aria-describedby="me-private-text"]', act: ownState(async o => { await o.model.ctx.cloud!.board.setVisibility('private'); }) },
    { state: 'private', selector: '#me-private:not([hidden]) #me-private-text', text: key('screens.ownProfile.privateNote') },
    { state: 'private', selector: '#me-private #me-visibility', role: 'button', text: key('screens.ownProfile.visibility') },
    { state: 'private', selector: '#me-invite:not([hidden])', role: 'button', text: key('referral.tab') },
    // Friends (#2326): the link stays shareable (friends can open it); the line says who can.
    { state: 'friends', selector: '#me-share:not([hidden]):not(:disabled)[aria-describedby="me-private-text"]', act: ownState(async o => { await o.model.ctx.cloud!.board.setVisibility('friends'); }) },
    { state: 'friends', selector: '#me-private:not([hidden]) #me-private-text', text: key('screens.ownProfile.friendsNote') },
    { state: 'guest', selector: '#m-me .pcard[data-state="own"] .pcard-name', absent: '#me-share:not([hidden]), #me-note:not([hidden]), #me-private:not([hidden]), #m-me .pcard-rating', act: ownState(async o => { await o.model.ctx.cloud!.board.setVisibility('public'); o.guest = true; }) },
    { state: 'guest', selector: '#me-stats', role: 'button', text: key('screens.ownProfile.allStats') },
    { state: 'guest', selector: '#me-edit', absent: '#me-invite:not([hidden])' },
    { state: 'no-matches', selector: '#m-me .pcard-stats [data-stat="games"] b', text: '0', act: ownState(o => { o.guest = false; const id = o.model.ctx.session.profile!.id; o.model.ctx.session.stats[id] = { ...o.model.ctx.session.stats[id], games: 0, wins: 0, bestStreak: 0, onlineWins: 0, smashes: 0, seconds: 0 }; }) },
    { state: 'no-matches', selector: '#m-me .pcard-stats [data-stat="winRate"] b', text: '\u2013' },
    { state: 'no-matches', selector: '#me-invite:not([hidden])', role: 'button', text: key('referral.tab') },
    { state: 'purist', selector: '#m-me .pcard[data-state="own"] .pcard-rank', absent: '#m-me .pcard-level', act: ownState(o => { o.purist = true; }) },
    { state: 'purist', selector: '#me-edit', absent: '#me-invite:not([hidden])' },
  ],
  mount: mountOwnCase,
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
    { state: 'friends-only', selector: '#m-player .pcard[data-state="private"] .pcard-name', text: 'Ada' },
    { state: 'friends-only-add', selector: '#pl-friend button.fr-action[data-friend="add"]', text: key('screens.friends.add'), also: '#m-player .pcard[data-state="private"]', act: openFriendRead({ state: 'friends-only', name: 'Ada', canRequest: true, relation: 'none' }) },
    { state: 'self', selector: '#m-player .pcard[data-state="public"]', absent: '#pl-friend > *', act: openFriendRead(withRelation('self')) },
  ],
  mount: mountPlayerFriendsCase,
};
export const catalogCases = [...leaderboardCases, playerCase, ownCase, playerFriendsCase];
