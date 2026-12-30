import { describe, expect, it, vi } from 'vitest';
import { createAdminFeedback } from '../../../src/app/admin-feedback';
import { createAdminService } from '../../../src/app/admin-service';
import { MOVES_STANDARD } from '../../../src/config/moves';
import type { AccountReply } from '../../../src/app/account-request';
import type { AccountView } from '../../../src/ui/contracts/account';
import { memoryAccount, replyOf } from './memory-account';
const stats = { asOf: '2026-11-03T00:00:00.000Z', accounts: { total: 4, new7Days: 1, new30Days: 2, unknownCreatedAt: 1 }, devices: { guests: 3, new7Days: 1, new30Days: 2 }, storage: { databaseBytes: null, documents: 0, tombstones: 0, documentBytes: 0, accountDocuments: 0, accountDocumentBytes: 0 } };
const reply = (value: unknown = stats, status = 200) => replyOf(status, value);
const accountPage = { asOf: stats.asOf, accounts: [{ accountId: '00000000-0000-4000-8000-000000000001', lastOnlineAt: null }], nextCursor: 'next,cursor' };
const SESSION_ONLY = { session: 'required', device: 'none' };
/** The adapter answers from a queue: each request takes the next reply (or a promise the test settles later). */
function setup(opts: { api?: boolean } = {}) {
  const clock = { now: 1_000, timers: [] as { at: number; fn: () => void }[] };
  const account: { value: AccountView } = { value: { enabled: true, busy: false, pendingConfirmation: false, status: 'idle', session: { accountId: 'a', isAdmin: true, email: 'p@example.com', csrfToken: 'c' } } };
  const queue: (AccountReply | Promise<AccountReply>)[] = [], refreshAccount = vi.fn(async () => {});
  const mem = memoryAccount(() => queue.shift() ?? replyOf(0));
  const service = createAdminService({ api: opts.api === false ? null : mem.api, account: () => account.value, refreshAccount, changed() {},
    now: () => clock.now, schedule: (ms, fn) => { clock.timers.push({ at: clock.now + ms, fn }); } });
  const advance = (ms: number) => { clock.now += ms; for (const t of clock.timers.filter(t => t.at <= clock.now)) { clock.timers.splice(clock.timers.indexOf(t), 1); t.fn(); } };
  const later = () => { let resolve!: (r: AccountReply) => void; const promise = new Promise<AccountReply>(done => { resolve = done; }); return { promise, resolve }; };
  const played: unknown[] = [], feedback = createAdminFeedback(service, { verify: () => 'ok', loadTeam: async () => {}, play: doc => { played.push(doc); } });
  const replay = async (id: string) => { const end = await feedback.watchReplay(id, () => true); return end === 'playing' ? { doc: played.at(-1) } : end; };
  return { service, feedback, replay, queue, requests: mem.requests, account, refreshAccount, later, advance };
}
describe('224 authorized aggregate client', () => {
  it('requires confirmed admin and sends the session alone', async () => {
    const { service, queue, requests, account } = setup(); queue.push(reply());
    account.value = { ...account.value, session: null }; await service.refresh(); expect(requests).toHaveLength(0);
    account.value = { ...account.value, session: { accountId: 'a', isAdmin: false, email: 'p@example.com', csrfToken: 'c' } }; await service.refresh(); expect(requests).toHaveLength(0);
    account.value = { ...account.value, session: { accountId: 'a', isAdmin: true, email: 'p@example.com', csrfToken: 'c' } }; await service.refresh();
    expect(requests).toEqual([{ method: 'GET', path: '/admin/stats', body: null, auth: SESSION_ONLY }]);
    expect(service.view.stats).toEqual(stats);
  });
  it('sends nothing without an account API', async () => {
    const { service, requests } = setup({ api: false }); await service.refresh(); await service.loadAccounts();
    expect(requests).toHaveLength(0); expect(service.view.stats).toBeNull();
  });
  it.each(['logout', 'switch', 'revoke', 'logout-start'] as const)('ignores delayed 200 after %s, including auth ABA', async action => {
    const { service, queue, account, later } = setup(); const slow = later(); queue.push(slow.promise);
    const pending = service.refresh(); const original = account.value;
    account.value = { ...original, busy: action === 'logout-start', session: action === 'logout' ? null : { ...original.session!, accountId: action === 'switch' ? 'b' : 'a', isAdmin: action !== 'revoke' } };
    service.syncAuth(); expect(service.view.stats).toBeNull();
    account.value = original; service.syncAuth(); slow.resolve(reply()); await pending;
    expect(service.view.stats).toBeNull();
  });
  it('lets the newer request win when replies arrive out of order', async () => {
    const { service, queue, later } = setup(); const slow = later();
    queue.push(slow.promise, reply({ ...stats, accounts: { ...stats.accounts, total: 8 } }));
    const old = service.refresh(); await service.refresh(); slow.resolve(reply()); await old;
    expect(service.view.stats?.accounts.total).toBe(8);
  });
  it.each([401, 403])('HTTP %s on one read clears both surfaces and revalidates the existing account', async code => {
    const { service, queue, refreshAccount } = setup(); queue.push(reply(), reply(accountPage), reply({}, code));
    await service.refresh(); await service.loadAccounts(); await service.refresh();
    expect(service.view.stats).toBeNull(); expect(service.view.accounts).toBeNull();
    expect(service.view.allowed).toBe(false); expect(refreshAccount).toHaveBeenCalledOnce();
  });
  it('clears figures during refresh and error, with retry available', async () => {
    const { service, queue } = setup(); queue.push(reply(), replyOf(0), reply());
    await service.refresh(); const pending = service.refresh(); expect(service.view.stats).toBeNull(); expect(service.view.status).toBe('loading');
    await pending; expect(service.view.status).toBe('error'); await service.refresh(); expect(service.view.status).toBe('ready');
  });
  it('shows error on a reply of status 0 (deadline) and keeps late aggregates hidden', async () => {
    const { service, queue } = setup(); queue.push(replyOf(0));
    const pending = service.refresh(); expect(service.view.status).toBe('loading');
    await pending;
    expect(service.view.status).toBe('error'); expect(service.view.stats).toBeNull();
    await Promise.resolve(); expect(service.view.status).toBe('error'); expect(service.view.stats).toBeNull();
  });
});

it('995 reads account pages separately with the session alone and resets on auth change', async () => {
  const { service, queue, requests, account } = setup(); queue.push(reply(accountPage), reply(accountPage));
  await service.loadAccounts();
  expect(requests[0]).toEqual({ method: 'GET', path: '/admin/accounts', body: null, auth: SESSION_ONLY });
  expect(service.view.accounts).toEqual(accountPage);
  await service.loadAccounts(accountPage.nextCursor);
  expect(requests[1].path).toBe('/admin/accounts?cursor=next%2Ccursor');
  expect(requests[1].auth).toEqual(SESSION_ONLY);
  account.value = { ...account.value, session: null }; service.syncAuth();
  expect(service.view.accounts).toBeNull();
  await service.loadAccounts(); expect(requests).toHaveLength(2);
});
it('995 rejects a malformed page and leaves no rows', async () => {
  const { service, queue } = setup();
  queue.push(reply({ ...accountPage, accounts: [{ accountId: '<script>', lastOnlineAt: 'yesterday' }] }));
  await service.loadAccounts(); expect(service.view.accountsStatus).toBe('error'); expect(service.view.accounts).toBeNull();
});

describe('429 from the per-session budget (#1655)', () => {
  it('shows too many requests and sends nothing more until Retry-After has passed', async () => {
    const { service, queue, requests, advance } = setup();
    queue.push(replyOf(429, { error: 'rate-limit' }, 60_000));
    // One refusal holds both reads: the accounts list sends nothing while the stats wait.
    await service.refresh(); await service.loadAccounts();
    expect(service.view.status).toBe('rate-limited'); expect(service.view.accountsStatus).toBe('rate-limited');
    for (let i = 0; i < 15; i++) { await service.refresh(); await service.loadAccounts(); }
    expect(requests).toHaveLength(1);
    advance(59_999); await service.refresh(); expect(requests).toHaveLength(1);
    advance(1); expect(service.view.status).toBe('idle'); expect(service.view.accountsStatus).toBe('idle');
    queue.push(reply(), replyOf(200, { asOf: stats.asOf, accounts: [], nextCursor: null }));
    await service.refresh(); await service.loadAccounts();
    expect(requests).toHaveLength(3); expect(service.view.stats).toEqual(stats); expect(service.view.accountsStatus).toBe('ready');
  });
  it('waits one minute when the 429 carries no Retry-After', async () => {
    const { service, queue, requests, advance } = setup(); queue.push(replyOf(429, undefined, null));
    await service.refresh(); advance(59_000); await service.refresh();
    expect(requests).toHaveLength(1); expect(service.view.status).toBe('rate-limited');
    advance(1_000); expect(service.view.status).toBe('idle');
  });
});

describe('3007 how players connect', () => {
  const connections = { asOf: '2026-12-28T00:00:00.000Z', relay: { active: 'own', cloudflare: 'used-up', ownSingles: 2, since: '2026-12-27T00:00:00.000Z' }, month: { bytes: 350e9, limit: 350e9, resets: '2027-01-01' },
    outcomes: { days: 30, opened: 40, relayed: 8, minOpened: 100, failures: [{ reason: 'timeout', count: 3 }] } };
  const ok = (body: unknown): AccountReply => ({ kind: 'ok', status: 200, body }) as AccountReply;
  it('asks the one route, as an admin only, and forgets the numbers with the role', async () => {
    const { service, queue, requests, account } = setup(); queue.push(ok(connections));
    await service.loadConnections();
    expect(requests).toEqual([{ method: 'GET', path: '/admin/connections', body: null, auth: SESSION_ONLY }]);
    expect([service.view.connections, service.view.connectionsStatus]).toEqual([connections, 'ready']);
    account.value = { ...account.value, session: { ...account.value.session!, isAdmin: false } };
    await service.loadConnections(); expect(requests).toHaveLength(1);
    expect([service.view.connections, service.view.connectionsStatus]).toEqual([null, 'denied']);
  });
  it('takes no answer of another shape, and one 403 closes every part', async () => {
    const { service, queue } = setup(), { relay, month, outcomes } = connections;
    const bad = [null, {}, { ...connections, relay: { ...relay, active: 'other' } }, { ...connections, relay: { ...relay, cloudflare: 'broken' } }, { ...connections, month: { ...month, bytes: -1 } }, { ...connections, month: { ...month, resets: '<b>' } },
      { ...connections, outcomes: { ...outcomes, relayed: 41 } }, { ...connections, outcomes: { ...outcomes, failures: [{ reason: 'x'.repeat(65), count: 1 }] } }, { ...connections, outcomes: { ...outcomes, failures: [{ reason: '', count: 1 }] } }, { ...connections, outcomes: { ...outcomes, failures: [{ reason: 7, count: 1 }] } }];
    for (const body of bad) {
      queue.push(ok(body)); await service.loadConnections();
      expect([service.view.connections, service.view.connectionsStatus], JSON.stringify(body)).toEqual([null, 'error']);
    }
    // A reason this page does not know, from a newer server or before a rollback, must not empty the tab.
    queue.push(ok({ ...connections, outcomes: { ...outcomes, failures: [{ reason: 'new-reason', count: 1 }] } })); await service.loadConnections(); expect(service.view.connectionsStatus).toBe('ready');
    queue.push(ok({ ...connections, month: null })); await service.loadConnections(); expect(service.view.connectionsStatus).toBe('ready');
    queue.push(replyOf(403)); await service.loadConnections(); expect(service.view.allowed).toBe(false);
  });
});

describe('2982 what players think of the playtest', () => {
  const votes = { asOf: '2026-12-28T00:00:00.000Z', votesOn: true, players: 1, moves: { crouch: { up: 1, down: 0 }, spike: { up: 0, down: 0 }, dive: { up: 0, down: 1 } }, matches: { bot: 3, online: 1 },
    comments: [{ day: '2026-12-27', device: 'touch', mode: 'bot', votes: { crouch: 'up', dive: 'down' }, comment: 'Good' }], nextCursor: '1798329600000-1' };
  const ok = (body: unknown): AccountReply => ({ kind: 'ok', status: 200, body }) as AccountReply;
  it('asks for the choice and the page, as an admin only', async () => {
    const { service, queue, requests, account } = setup(); queue.push(ok(votes), ok(votes));
    await service.loadPlaytest({}); expect(service.view.playtest).toEqual(votes);
    await service.loadPlaytest({ controls: 'touch', match: 'online', cursor: '1798329600000-1' });
    expect(requests.map(r => r.path)).toEqual(['/admin/playtest', '/admin/playtest?controls=touch&match=online&cursor=1798329600000-1']);
    account.value = { ...account.value, session: { ...account.value.session!, isAdmin: false } };
    await service.loadPlaytest({}); expect(requests).toHaveLength(2);
    expect([service.view.playtest, service.view.playtestStatus]).toEqual([null, 'denied']);
  });
  it('keeps the old votes until the new ones are there, but not after a failure', async () => {
    const { service, queue } = setup(); queue.push(ok(votes), ok({ ...votes, players: 2 }), replyOf(500));
    await service.loadPlaytest({});
    const next = service.loadPlaytest({ cursor: votes.nextCursor });
    expect([service.view.playtestStatus, service.view.playtest]).toEqual(['loading', votes]);
    await next; expect(service.view.playtest?.players).toBe(2);
    await service.loadPlaytest({}); expect([service.view.playtestStatus, service.view.playtest]).toEqual(['error', null]);
  });
  it('a new choice clears the old votes at once, also during the wait after too many requests', async () => {
    const { service, queue } = setup(); queue.push(ok(votes), ok(votes), ok(votes), replyOf(429));
    await service.loadPlaytest({});
    const touch = service.loadPlaytest({ controls: 'touch' });
    expect([service.view.playtestStatus, service.view.playtest]).toEqual(['loading', null]);
    await touch; await service.loadPlaytest({}); await service.refresh();
    expect(service.view.playtest).toEqual(votes);
    await service.loadPlaytest({ controls: 'touch' });
    expect([service.view.playtestStatus, service.view.playtest]).toEqual(['rate-limited', null]);
  });
  it('takes no answer of another shape, and one 403 closes every part', async () => {
    const { service, queue } = setup();
    for (const bad of [{ ...votes, players: -1 }, { ...votes, moves: {} }, { ...votes, comments: [{ ...votes.comments[0], device: 'phone' }] }, { ...votes, nextCursor: '../x' }, null]) {
      queue.push(ok(bad)); await service.loadPlaytest({});
      expect([service.view.playtest, service.view.playtestStatus], JSON.stringify(bad)).toEqual([null, 'error']);
    }
    queue.push(replyOf(403)); await service.loadPlaytest({}); expect(service.view.allowed).toBe(false);
  });
});

describe('3065 the numbers of the playtest moves', () => {
  const numbers = { ...MOVES_STANDARD }, votes = { crouch: { up: 1, down: 0 }, spike: { up: 0, down: 0 }, dive: { up: 0, down: 0 } };
  const page = (no: number) => ({ asOf: stats.asOf, active: { no, numbers }, log: [{ set: no, numbers, at: stats.asOf, accountId: '00000000-0000-4000-8000-000000000001', name: null }], sets: [{ set: no, players: 1, moves: votes, matches: { bot: 2, online: 0 } }] });
  it('AC-1 loads them, saves with the set the admin changed, and shows the answer at once', async () => {
    const { service, queue, requests } = setup(); queue.push(reply(page(1)), reply(page(2)));
    await service.loadPlaytestNumbers(); expect(service.view.playtestNumbers?.active.no).toBe(1);
    expect(await service.savePlaytestNumbers(numbers, 1)).toBe('saved');
    expect(service.view.playtestNumbers?.active.no).toBe(2);
    expect(requests.map(r => [r.method, r.path, r.body])).toEqual([['GET', '/admin/playtest/numbers', null], ['PUT', '/admin/playtest/numbers', { numbers, from: 1 }]]);
    expect(requests[1]!.auth).toEqual(SESSION_ONLY);
  });
  it.each([[409, 'conflict'], [400, 'failed'], [503, 'failed'], [0, 'failed'], [429, 'rate-limited']] as const)('a save answered with %s is %s and keeps the page', async (status, how) => {
    const { service, queue } = setup(); queue.push(reply(page(1)), reply({}, status));
    await service.loadPlaytestNumbers();
    expect(await service.savePlaytestNumbers(numbers, 1)).toBe(how);
    expect(service.view.playtestNumbers?.active.no).toBe(1); expect(service.view.playtestNumbersStatus).toBe('ready');
  });
  it('AC-1 a refused role closes the page, and a second save waits for the first', async () => {
    const { service, queue, requests, later } = setup(), slow = later(); queue.push(reply(page(1)), slow.promise);
    await service.loadPlaytestNumbers();
    const first = service.savePlaytestNumbers(numbers, 1);
    expect(await service.savePlaytestNumbers(numbers, 1)).toBe('failed'); expect(requests).toHaveLength(2);
    slow.resolve(reply({}, 403)); expect(await first).toBe('failed');
    expect(service.view.playtestNumbers).toBeNull(); expect(service.view.allowed).toBe(false);
  });
  it('a save that ends after the admin signed out changes nothing', async () => {
    const { service, queue, account, later } = setup(), slow = later(); queue.push(reply(page(1)), slow.promise);
    await service.loadPlaytestNumbers(); const save = service.savePlaytestNumbers(numbers, 1);
    account.value = { ...account.value, session: null }; slow.resolve(reply(page(2)));
    expect(await save).toBe('failed'); expect(service.view.playtestNumbers).toBeNull();
  });
});
describe('3096 feedback and bug reports', () => {
  const asOf = '2026-12-28T00:00:00.000Z', id = '00000000-0000-4000-8000-0000000000aa';
  const ratings = { asOf, on: true, counts: [0, 1, 0, 2, 5], weeks: [{ week: '2026-12-21', count: 8, sum: 35 }] };
  const page = (kind: 'feedback' | 'bug', nextCursor: string | null = null) => ({ asOf, kind, messages: [{ id, at: asOf, text: 'The ball is stuck', sender: null, rating: null, ...(kind === 'bug' ? { tech: { version: '1.0.0', browser: 'Safari', device: 'phone', screen: '390x844', lang: 'de', from: 'm-settings' }, replay: 'kept' } : {}) }], nextCursor });
  it('loads ratings and each kind of message with the session alone, page by page', async () => {
    const { feedback, queue, requests } = setup(), cursor = `1700000000000_${id}`;
    queue.push(reply(ratings), reply(page('feedback', cursor)), reply(page('feedback')), reply(page('bug')));
    await feedback.loadRatings(); await feedback.loadMessages('feedback'); await feedback.loadMessages('feedback', cursor); await feedback.loadMessages('bug');
    expect(requests.map(r => [r.method, r.path, r.auth])).toEqual([
      ['GET', '/admin/feedback/ratings', SESSION_ONLY], ['GET', '/admin/feedback/messages?kind=feedback', SESSION_ONLY],
      ['GET', `/admin/feedback/messages?kind=feedback&cursor=${cursor}`, SESSION_ONLY], ['GET', '/admin/feedback/messages?kind=bug', SESSION_ONLY]]);
    expect(feedback.view.ratings).toEqual(ratings); expect(feedback.view.texts).toEqual(page('feedback')); expect(feedback.view.bugs).toEqual(page('bug'));
  });
  it('a reply with the other kind of message is an error', async () => {
    const { feedback, queue } = setup(); queue.push(reply(page('feedback')));
    await feedback.loadMessages('bug');
    expect(feedback.view.bugs).toBeNull(); expect(feedback.view.bugsStatus).toBe('error');
  });
  it('an older reply does not replace a newer one, and a signed-out admin keeps no text', async () => {
    const { service, feedback, queue, account, later } = setup(), slow = later(); queue.push(slow.promise, reply(page('bug')));
    const first = feedback.loadMessages('bug', `1_${id}`); await feedback.loadMessages('bug');
    slow.resolve(reply(page('bug', `1_${id}`))); await first;
    expect(feedback.view.bugs!.nextCursor).toBeNull();
    const signedIn = account.value;
    account.value = { ...signedIn, session: null }; service.syncAuth(); account.value = signedIn; service.syncAuth();
    expect(feedback.view.bugs).toBeNull();
  });
  it.each([401, 403])('a %i drops every text', async status => {
    const { feedback, queue } = setup(); queue.push(reply(page('feedback')), reply(page('bug')), reply(null, status));
    await feedback.loadMessages('feedback'); await feedback.loadMessages('bug'); await feedback.loadRatings();
    expect(feedback.view.texts).toBeNull(); expect(feedback.view.bugs).toBeNull(); expect(feedback.view.bugsStatus).toBe('denied');
  });
  it('loads a replay as it was sent, and names each failure', async () => {
    const { replay, queue, requests, advance } = setup(), doc = { id: 'r', frames: [] };
    queue.push(reply(doc), reply({ error: 'not-found' }, 404), reply(null, 500), reply(null, 429));
    expect(await replay(id)).toEqual({ doc });
    expect(requests[0]).toMatchObject({ method: 'GET', path: `/admin/feedback/replays/${id}`, auth: SESSION_ONLY });
    expect([await replay(id), await replay(id), await replay(id)]).toEqual(['gone', 'failed', 'rate-limited']);
    expect(await replay(id)).toBe('rate-limited'); expect(requests).toHaveLength(4);
    advance(60_000); queue.push(reply(doc)); expect(await replay(id)).toEqual({ doc });
  });
  it('a replay that comes after a newer request, after signing out or with a denial is dropped', async () => {
    const { replay, queue, account, later } = setup(), a = later(), b = later(); queue.push(a.promise, b.promise);
    const old = replay(id), newer = replay(id);
    a.resolve(reply({ id: 'a' })); expect(await old).toBe('stale');
    account.value = { ...account.value, session: null }; b.resolve(reply({ id: 'b' })); expect(await newer).toBe('stale');
    const denied = setup(); denied.queue.push(reply(page('bug')), reply(null, 403)); await denied.feedback.loadMessages('bug');
    expect(await denied.replay(id)).toBe('stale'); expect(denied.feedback.view.bugs).toBeNull();
  });
});
