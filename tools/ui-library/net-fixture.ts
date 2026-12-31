import { onlineTeam, type TeamPlace } from '../../src/config/team';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { cloudOf } from './cloud-fixture';
import type { AccountSaveCandidate, AccountSaveView, AccountView } from '../../src/ui/contracts/account';
import type { AdminFeedbackUi, AdminFeedbackView, AdminView } from '../../src/ui/contracts/admin';
import type { OnlineView } from '../../src/config/online-view';
import { UNRATED } from '../../src/config/match-policy';
import type { RatingRead } from '../../src/ui/contracts/online';
import type { UiContext } from '../../src/ui/context';
import type { ReplayDoc, ReplayVerdict } from '../../src/storage/replay-codec';
import type { AdminAccounts, AdminPlaytest, AdminStats, AdminVisitDay } from '../../packages/shared/admin';
import type { AdminConnections, AdminFeedbackMessages, AdminFeedbackRatings } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { adminPorts, screenModel, type ScreenOptions } from './screen-fixture';
import type { FixtureContext } from './types';

export type OnlineOverride = Omit<Partial<Writable<OnlineView>>, 'conn'> & { conn?: Partial<Writable<OnlineView['conn']>> };
export type Writable<T> = { -readonly [K in keyof T]: Writable<T[K]> };

export interface ServiceOptions extends Omit<ScreenOptions, 'account' | 'admin'> {
  /** `loading`: the first account lookup has not answered (`ready` false, no session yet). */
  account?: 'signed-out' | 'signed-in' | 'admin' | 'loading';
  accountView?: Partial<Writable<AccountView>>;
  saves?: Partial<AccountSaveView> | null;
  admin?: Partial<Writable<AdminView>>;
  docs?: readonly ReplayDoc[];
  verdicts?: Readonly<Record<string, ReplayVerdict>>;
  replayFlags?: { refused?: boolean; offline?: boolean; /** Signed in with the account list: the screen names the account's limit. */ account?: boolean; share?: 'ok' | 'denied' | 'too-large' | 'try-later' | 'failed' };
  online?: OnlineOverride;
  sessionMode?: 'online' | 'bot';
  length?: number;
  eventClock?: number;
  /** The simulation's phase (`query.phase`): `over` for a match played out on the court, whose winner the online end names. */
  matchPhase?: string;
  /** What the own-rating read answers (the Ranked search line); default a settled rating of 1012. */
  rating?: RatingRead;
}

/** The model of the case currently mounted in this frame, so state acts can mutate it and re-render. */
let current: (Awaited<ReturnType<typeof serviceModel>> & { render(): void }) | null = null;
export const setCurrent = (value: NonNullable<typeof current>): void => { current = value; };
export const cur = (): NonNullable<typeof current> => { if (!current) throw new Error('No service model is mounted'); return current; };

/** 30 UTC days up to the fixture's `asOf`, oldest first; a fixed pattern, so the charts look the same every run. */
const demoDays = (): string[] => Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 7) - (29 - i) * 86_400_000).toISOString().slice(0, 10));
const wave = (i: number, base: number, swing: number) => base + ((i * 7) % 11) * swing + (i % 4 === 0 ? swing * 3 : 0);
export const demoDailyAdmin = (): AdminVisitDay[] => demoDays().map((day, i) => ({
  day, visits: wave(i, 8, 2) + i, directVisits: wave(i, 2, 1), registrations: i % 5 === 0 ? 2 : i % 3 === 0 ? 1 : 0,
  matches: { solo: wave(i, 1, 1), '2p': i % 6 === 0 ? 1 : 0, bots: i % 4 === 1 ? 1 : 0, tournament: i % 3, online: wave(i, 0, 1) % 5 },
}));
export const demoStatsAdmin = (): AdminStats => ({
  asOf: '2026-11-07T10:00:00.000Z',
  tracking: {
    coverage: 'recorded',
    live: { windowSeconds: 60, visitors: 4, matches: { total: 3, solo: 1, '2p': 0, bots: 0, tournament: 1, online: 1 } },
    periods: ([7, 30] as const).map(days => ({ days, from: days === 7 ? '2026-10-31T10:00:00.000Z' : '2026-10-08T10:00:00.000Z', to: '2026-11-07T10:00:00.000Z', visits: days === 7 ? 120 : 400, directVisits: 20,
      referrers: [{ host: 'search.example', visits: 50 }, { host: 'news.example', visits: 30 }], matches: { solo: 30, '2p': 2, bots: 1, tournament: 10, online: 6 }, registrations: 3 })),
    daily: { window: 'utc-days', since: '2026-10-12', days: demoDailyAdmin() },
  },
  growth: { window: 'utc-days', days: demoDays().map((day, i) => ({ day, accounts: i % 4 === 0 ? 3 : i % 2, devices: wave(i, 4, 1) + 1, guestDevices: wave(i, 4, 1) })) },
  accounts: { total: 1234, new7Days: 21, new30Days: 88, unknownCreatedAt: 0 },
  devices: { guests: 4096, new7Days: 150, new30Days: 612 },
  storage: { databaseBytes: null, documents: 9876, tombstones: 12, documentBytes: 5_000_000, accountDocuments: 321, accountDocumentBytes: 750_000 },
  rooms: { current: 3, scope: 'instance', since: '2026-11-01T00:00:00.000Z', coverage: 'incomplete', days: [
    { day: '2026-11-07', code: 5, quick: 11, coverage: 'incomplete' }, { day: '2026-11-06', code: 12, quick: 30, coverage: 'complete' },
    { day: '2026-11-05', code: null, quick: null, coverage: 'unavailable' }, { day: '2026-11-04', code: 9, quick: 21, coverage: 'complete' },
    { day: '2026-11-03', code: 7, quick: 18, coverage: 'complete' }, { day: '2026-11-02', code: 10, quick: 14, coverage: 'complete' },
    { day: '2026-11-01', code: 3, quick: 6, coverage: 'incomplete' },
  ] },
});

export const demoAdminConnections = (): AdminConnections => ({
  asOf: '2026-12-28T10:00:00.000Z', relay: { active: 'cloudflare', cloudflare: 'ok', ownSingles: 4, since: '2026-12-27T08:30:00.000Z' },
  month: { bytes: 86_420_000_000, limit: 350_000_000_000, resets: '2027-01-01' },
  outcomes: { days: 30, opened: 1284, relayed: 167, minOpened: 100, failures: [{ reason: 'timeout', count: 31 }, { reason: 'ice-failed', count: 18 }, { reason: 'not-found', count: 9 }, { reason: 'handshake-version', count: 2 }] },
});

export const demoAdminPlaytest = (): AdminPlaytest => ({
  asOf: '2026-12-28T10:00:00.000Z', votesOn: true, players: 57, matches: { bot: 143, online: 38 },
  moves: { crouch: { up: 31, down: 12 }, spike: { up: 44, down: 5 }, dive: { up: 19, down: 21 } },
  comments: [
    { day: '2026-12-28', device: 'touch', mode: 'bot', votes: { crouch: 'up', spike: 'up', dive: 'down' }, comment: 'The spike feels great. I often dive by accident when I only want to run.' },
    { day: '2026-12-27', device: 'keyboard', mode: 'online', votes: { spike: 'up' }, comment: 'Mehr davon!\nDie Pause nach dem Schmettern darf kürzer sein.' },
    { day: '2026-12-27', device: 'gamepad', mode: 'bot', votes: {}, comment: '<b>Not bold</b> https://example.com' },
  ],
  nextCursor: '1798329600000-1',
});
export const demoAdminRatings = (): AdminFeedbackRatings => ({
  asOf: '2026-12-28T10:00:00.000Z', on: true, counts: [4, 6, 19, 58, 71],
  // No rating in the week of 7 December.
  weeks: [['2026-11-16', 20, 70], ['2026-11-23', 31, 115], ['2026-11-30', 24, 94], ['2026-12-14', 45, 193], ['2026-12-21', 38, 188]].map(([week, count, sum]) => ({ week: week as string, count: count as number, sum: sum as number })),
});
const feedbackId = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sunny = { accountId: feedbackId(901), name: 'Sunny' };
export const demoAdminFeedback = (): AdminFeedbackMessages => ({ asOf: '2026-12-28T10:00:00.000Z', kind: 'feedback', nextCursor: `1798329600000_${feedbackId(4)}`, messages: [
  { id: feedbackId(1), at: '2026-12-28T09:12:00.000Z', text: 'The new dive is great. More beaches please!', sender: null, rating: 4 },
  { id: feedbackId(2), at: '2026-12-27T18:40:00.000Z', text: 'Good game.\n\n\nThe quick match takes long in the morning.', sender: sunny, rating: 2 },
  { id: feedbackId(3), at: '2026-12-27T08:03:00.000Z', text: '<b>Not bold</b> <img src=x onerror=alert(1)> https://example.com', sender: { accountId: feedbackId(902), name: null }, rating: null },
] });
export const demoAdminBugs = (): AdminFeedbackMessages => ({ asOf: '2026-12-28T10:00:00.000Z', kind: 'bug', nextCursor: null, messages: [
  { id: feedbackId(11), at: '2026-12-28T11:14:00.000Z', text: 'The ball went through the net.', sender: sunny, rating: null, replay: 'kept', tech: { version: '0.39.0', browser: 'Chrome 143, Android', device: 'phone', screen: '393x852', lang: 'en', from: 'm-settings' } },
  { id: feedbackId(12), at: '2026-12-26T20:01:00.000Z', text: 'The sound stops after I lock my phone.', sender: null, rating: null, replay: 'none', tech: { version: '0.38.0', browser: 'Safari 19, iOS', device: 'phone', screen: '390x844', lang: 'de', from: 'm-step1' } },
  { id: feedbackId(13), at: '2026-12-25T07:30:00.000Z', text: 'The score was wrong after the third set.', sender: sunny, rating: null, replay: 'dropped', tech: { version: '0.38.0', browser: 'Firefox 146, Windows', device: 'desktop', screen: '1920x1080', lang: 'fr', from: 'm-step1' } },
] });
export const demoAdminAccounts = (): AdminAccounts => ({
  asOf: '2026-11-07T10:00:00.000Z',
  accounts: [
    { accountId: '00000000-0000-4000-8000-000000000001', lastOnlineAt: '2026-11-07T09:55:00.000Z', name: 'Ada <Beach>', publicId: 'AAAAAAAAAAAAAAAAAAAAAA', hidden: false },
    { accountId: '00000000-0000-4000-8000-000000000002', lastOnlineAt: null, name: 'Hidden Bea', publicId: 'BBBBBBBBBBBBBBBBBBBBBB', hidden: true },
    { accountId: '00000000-0000-4000-8000-000000000003', lastOnlineAt: null },
  ],
  nextCursor: 'fixture-cursor',
});

export const collection = (name: string, games: number): AccountSaveCandidate['collection'] => [
  { key: 'profile:p1', body: { name }, updatedAt: 1 }, { key: 'stats:p1', body: { games, wins: Math.floor(games / 2), xp: games * 10, careerStep: Math.ceil(games / 2) }, updatedAt: 2 },
  { key: 'streak:p1', body: { best: 4 }, updatedAt: 3 },
];

export const onlineView = (over: OnlineOverride = {}): Writable<OnlineView> => {
  const base: Writable<OnlineView> = {
    reach: 'ok', side: 0, rules: { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 },
    cosmetics: [{ name: 'Ada', color: 'Orange', country: 'DE', level: 4 }, { name: 'Bo', color: 'Blau', country: 'GB', level: 7 }],
    phase: 'idle', pauseRemote: null, reconnectLeft: 0, pauseLeft: 0, pauseHeld: false, pauseBudgetLeft: [120, 120], afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }], canEndPause: false,
    connectionAlive: true, message: '',
    conn: { phase: 'idle', role: null, code: '', error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, searchSince: 0 },
  };
  const { conn, ...rest } = over;
  Object.assign(base, rest); Object.assign(base.conn, conn);
  return base;
};

/**
 * Screen model plus controllable account, admin, replay and online services. Every port emits a visible event and
 * changes only the fixture view; nothing reaches a service. Deferred operations resolve immediately and are listed.
 */
export async function serviceModel(fixture: FixtureContext, options: ServiceOptions = {}) {
  const { account: accountMode, admin: _admin, accountView: _view, saves: _saves, docs: _docs, verdicts: _verdicts, replayFlags: _flags, online: _online, sessionMode: _mode, length: _length, rating: _rating, ...screenOptions } = options;
  const model = await screenModel(fixture, screenOptions);
  const { ctx } = model;
  const emit = (name: string, value?: unknown): void => fixture.emit({ name, value });
  const signedIn = accountMode === 'signed-in' || accountMode === 'admin';
  const accountView: Writable<AccountView> = {
    enabled: true, session: signedIn ? { accountId: 'acct-7', isAdmin: accountMode === 'admin', csrfToken: 'fixture' } : null,
    pendingConfirmation: false, busy: false, status: signedIn || accountMode === 'loading' ? 'idle' : 'signed-out', ...options.accountView,
  };
  const saves: Writable<AccountSaveView> | null = options.saves === null ? null : {
    scope: signedIn ? 'acct-7' : null, epoch: 1, busy: false, status: signedIn ? 'ready' : 'signed-out', conflict: null, ...(options.saves as object),
  };
  const note = (name: string) => async (...args: unknown[]): Promise<void> => { emit(name, args.length > 1 ? args : args[0]); };
  cloudOf(ctx).account = {
    ready: accountMode !== 'loading',
    get view() { return accountView; },
    actions: {
      refresh: note('account.refresh'), requestLink: note('account.requestLink'), confirm: note('account.confirm'), submitCode: note('account.submitCode'), logout: note('account.logout'),
      requestDeletion: note('account.requestDeletion'), confirmDeletion: note('account.confirmDeletion'),
      requestSignOutOthers: note('account.requestSignOutOthers'), confirmSignOutOthers: note('account.confirmSignOutOthers'),
      dismissSignOutOthers: () => { emit('account.dismissSignOutOthers'); accountView.signOutOthers = { stage: 'idle', problem: null }; },
    },
    saves: saves ? { get view() { return saves; }, actions: {
      refresh: note('saves.refresh'), resolve: note('saves.resolve'), newDevice: note('saves.newDevice'), reactivate: note('saves.reactivate'),
    } } : undefined,
    open: section => emit('account.open', section),
    openConflict: () => emit('account.openConflict'),
  };
  const adminView: Writable<AdminView> = { allowed: true, status: 'ready', stats: demoStatsAdmin(), accounts: demoAdminAccounts(), accountsStatus: 'ready', connections: demoAdminConnections(), connectionsStatus: 'ready', playtest: demoAdminPlaytest(), playtestStatus: 'ready', playtestNumbers: null, playtestNumbersStatus: 'idle', ...options.admin };
  const feedbackView: Writable<AdminFeedbackView> = { get allowed() { return adminView.allowed; }, ratings: demoAdminRatings(), ratingsStatus: 'ready', texts: demoAdminFeedback(), textsStatus: 'ready', bugs: demoAdminBugs(), bugsStatus: 'ready' };
  const adminFeedback: AdminFeedbackUi = { view: feedbackView, loadRatings: async () => emit('admin.loadRatings'), loadMessages: async (kind, cursor) => emit('admin.loadMessages', cursor ?? kind), watchReplay: async id => { emit('admin.watchReplay', id); return 'unplayable'; } };
  cloudOf(ctx).admin = { ...adminPorts(fixture, adminView), feedback: () => import('../../src/ui/screens/admin-feedback').then(m => m.adminFeedbackCode(adminFeedback)) };

  let docs = [...(options.docs ?? [])];
  const flags = options.replayFlags ?? {};
  ctx.replays = {
    list: () => docs, verify: doc => options.verdicts?.[doc.id] ?? 'ok',
    remove: id => { emit('replays.remove', id); docs = docs.filter(doc => doc.id !== id); return true; },
    refresh: async () => emit('replays.refresh'), source: () => (flags.offline ? 'local' : 'account'), signedIn: () => !!flags.offline || !!flags.account,
    open: doc => emit('replays.open', doc.id), get refused() { return !!flags.refused; },
    share: async id => {
      emit('replays.share', id);
      if (flags.share === 'too-large') throw Object.assign(new Error('too large'), { status: 413 });
      if (flags.share === 'try-later') throw Object.assign(new Error('rate limited'), { status: 429 });
      if (flags.share === 'failed') throw new Error('share failed');
      return `${location.origin}/replay/${id}`;
    },
  };

  let rating: RatingRead = options.rating ?? { state: 'rated', rating: 1012, provisional: false };
  cloudOf(ctx).rating = { read: async () => { emit('rating.read'); return rating; } };

  const online = onlineView(options.online);
  (ctx.query as { online: OnlineView }).online = online;
  if (options.sessionMode) ctx.session.mode = options.sessionMode;
  if (options.matchPhase) (ctx.query as { phase: string }).phase = options.matchPhase;
  let rerender = (): void => {};
  const action = (name: string, effect?: () => void) => (...args: unknown[]): void => { emit(name, args.length > 1 ? args : args[0]); effect?.(); rerender(); };
  // The Settings fixture's `online` port is a throwing Proxy; replace it rather than assign into it.
  (ctx.actions as { online: UiContext['actions']['online'] }).online = {
    host: action('online.host'), hostTeam: action('online.hostTeam'), join: action('online.join'), quick: action('online.quick'), ranked: action('online.ranked'), playBotWhileWaiting: action('online.playBotWhileWaiting'),
    retry: action('online.retry'), retryReach: action('online.retryReach', () => { online.reach = 'ok'; }),
    eventNow: () => options.eventClock ?? 0, currentEvent: async () => weeklyEventAt(options.eventClock ?? 0),
    start: action('online.start'),
    // The host grants every wish at once here.
    lineUp: change => { const team = online.rules.team, now = team?.online, seat = online.conn.role === 'guest' ? 1 : 0; if (now) {
      const seats: [TeamPlace, TeamPlace] = [...now.seats]; if (change.place !== undefined) { if (seats[1 - seat] === change.place) seats[1 - seat] = seats[seat]!; seats[seat] = change.place; }
      Object.assign(online.rules, { team: onlineTeam(team.v, { seats, level: change.level ?? now.level }) });
    } action('online.lineUp')(change); }, rematch: action('online.rematch', () => { online.conn.rematch.mine = true; }),
    endPause: action('online.endPause'), leave: action('online.leave'), giveUp: () => { action('online.giveUp')(); return true; },
  };
  return {
    ctx, accountView, saves, adminView, feedbackView, adminFeedback, online, setRender: (fn: () => void) => { rerender = fn; },
    flags, emit, setDocs: (next: readonly ReplayDoc[]) => { docs = [...next]; }, setShare: (mode: NonNullable<ServiceOptions['replayFlags']>['share']) => { flags.share = mode; },
    setRating: (next: RatingRead) => { rating = next; },
  };
}
