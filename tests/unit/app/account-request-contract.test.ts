import { isSessionReply } from '@wobble/shared/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLeaderboard } from '../../../src/app/leaderboard';
import { createBoardEntry } from '../../../src/app/board-entry';
import { createTicketClient } from '../../../src/app/online/match-ticket';
import { accountApi, accountRequestsFor, createAccountRequests } from '../../../src/app/account-request';
import type { Profile } from '../../../src/config/types';
import type { AccountSession } from '../../../src/ui/contracts/account';
import { createAccountService } from '../../../src/app/account-service';
import { createAdminService } from '../../../src/app/admin-service';
import { readRating } from '../../../src/app/rating';
import { ReplayCloud } from '../../../src/app/replay-cloud';
import { createAccountCloud } from '../../../src/app/account-cloud';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { KEYS } from '../../../src/storage/keys';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { BUILD_ID } from '../../../src/config/build';

/**
 * #1435: the requests the signed-in account services send, pinned end to end (real service, recording `fetch`). Written
 * before the shared request adapter existed and kept unchanged across the move, so it shows the move changed no request,
 * header or reply mapping. Only `make` below knows how the services are built.
 */
const ORIGIN = 'https://api.test';
const SESSION: AccountSession = { accountId: 'a-1', isAdmin: false, csrfToken: 'csrf-1' };
// Both wear the free look (#2325 T2): the publish carries it.
const WORN = { skin: { id: 'bumps', parts: [] }, color: 'Orange', ball: 'ball:logo' };
const P1 = { id: 'p1', name: 'Ada', country: 'DE', ...WORN } as unknown as Profile, P2 = { id: 'p2', name: 'Bo', country: 'DE', ...WORN } as unknown as Profile;
const ENTRY = { profileId: 'p1', name: 'Ada', country: 'DE', chosen: false, hidden: false, visibility: 'public', countryChangeAt: null, look: { skin: 'bumps', parts: [], color: 'Orange', ball: 'ball:logo' } };
const ROW = { rank: 1, name: 'Ada', country: 'DE', rating: 1500, games: 30, provisional: false, you: true };
const BOARD = { top: [ROW], me: { state: 'listed', row: ROW }, asOf: 1000, activeDays: 30, regional: [] };
const OPEN = { status: 'open', verdict: { status: 'pending' } };
const NOT_JSON = Symbol('not json');

type Answer = { status: number; body?: unknown; headers?: Record<string, string> } | 'throw' | 'hang';
interface Sent { url: string; init: RequestInit; json: ReturnType<typeof vi.fn> | null }

function rig(answers: Answer[] = [{ status: 200, body: {} }], who: { session: AccountSession | null; device: string | null } = { session: SESSION, device: 'dev-1' }) {
  const sent: Sent[] = [];
  answers = [...answers];
  const fetch = ((url: string, init: RequestInit) => {
    const a = answers[Math.min(sent.length, answers.length - 1)];
    const rec: Sent = { url, init, json: null };
    sent.push(rec);
    if (a === 'throw') return Promise.reject(new TypeError('network down'));
    if (a === 'hang') return new Promise(() => {});
    rec.json = vi.fn(() => a.body === NOT_JSON ? Promise.reject(new SyntaxError('bad json')) : Promise.resolve(a.body));
    return Promise.resolve({ ok: a.status >= 200 && a.status < 300, status: a.status, headers: new Headers(a.headers ?? {}), json: rec.json });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, sent, who, answers };
}
type Rig = ReturnType<typeof rig>;

const api = (r: Rig) => createAccountRequests({ origin: ORIGIN, fetch: r.fetch, build: BUILD_ID, identity: () => r.who.session, deviceToken: () => r.who.device });
const make = {
  leaderboard: (r: Rig) => createLeaderboard({
    api: api(r), changed: () => {}, country: () => 'XX', lastMode: () => null, now: () => 0, online: () => true,
    pageHidden: () => false, onVisibilityChange: () => {},
    setInterval: () => undefined as unknown as ReturnType<typeof setInterval>, clearInterval: () => {},
  }),
  board: (r: Rig) => createBoardEntry({
    api: api(r), session: () => r.who.session,
    scope: () => 'a-1', profiles: () => [P1, P2], active: () => P1, changed: () => {},
  }),
  tickets: (r: Rig) => createTicketClient({ api: api(r) }),
};

/** The client build goes on every request (#1655); its own test below pins it, so the shapes here leave it out. */
const BUILD_HEADER = 'X-Wobble-Build';
const withoutBuild = (headers: Record<string, string>): Record<string, string> => { const { [BUILD_HEADER]: _build, ...rest } = headers; return rest; };
/** The exact `RequestInit` of one request, with the header keys in the order they are sent. */
function shape(s: Sent) {
  const headers = withoutBuild(s.init.headers as Record<string, string>);
  return { url: s.url, method: s.init.method, credentials: s.init.credentials, cache: s.init.cache, body: s.init.body, signal: s.init.signal instanceof AbortSignal, keys: Object.keys(s.init), headers: Object.entries(headers) };
}
const GET_KEYS = ['method', 'credentials', 'cache', 'signal', 'headers'];
const BODY_KEYS = [...GET_KEYS, 'body'];
const bearer = ['Authorization', 'Bearer dev-1'];
const json = ['Content-Type', 'application/json'];
const csrf = ['X-CSRF-Token', 'csrf-1'];

afterEach(() => { vi.useRealTimers(); });

describe('requests of today (#1435)', () => {
  it('leaderboard: GET /leaderboard', async () => {
    const r = rig([{ status: 200, body: BOARD }]);
    const svc = make.leaderboard(r); svc.connect(SESSION);
    await svc.refresh();
    expect(r.sent.map(shape)).toEqual([{ url: `${ORIGIN}/leaderboard`, method: 'GET', credentials: 'same-origin', cache: 'no-store', body: undefined, signal: true, keys: GET_KEYS, headers: [bearer] }]);
  });

  it('board entry: GET the entry, PUT the chosen profile, PUT the visibility', async () => {
    const r = rig([{ status: 200, body: ENTRY }]);
    const svc = make.board(r); svc.connect(SESSION);
    await svc.sync();
    await svc.choose('p2');
    await svc.setVisibility('private');
    expect(r.sent.map(shape)).toEqual([
      { url: `${ORIGIN}/account/board-entry`, method: 'GET', credentials: 'same-origin', cache: 'no-store', body: undefined, signal: true, keys: GET_KEYS, headers: [bearer] },
      { url: `${ORIGIN}/account/board-entry`, method: 'PUT', credentials: 'same-origin', cache: 'no-store', body: JSON.stringify({ profileId: 'p2', name: 'Bo', country: 'DE', chosen: true, look: { skin: 'bumps', parts: [], color: 'Orange', ball: 'ball:logo' } }), signal: true, keys: BODY_KEYS, headers: [bearer, json, csrf] },
      { url: `${ORIGIN}/account/board-entry/visibility`, method: 'PUT', credentials: 'same-origin', cache: 'no-store', body: JSON.stringify({ visibility: 'private' }), signal: true, keys: BODY_KEYS, headers: [bearer, json, csrf] },
    ]);
  });

  it('match tickets: issue, join, rankedPass, checkpoint, submit, status', async () => {
    const r = rig([{ status: 200, body: {} }]);
    const c = make.tickets(r);
    const issueReq = { mode: 'online' } as never, joinReq = { side: 1 } as never, passReq = { want: 'ranked' } as never, cp = { tick: 5 } as never, sub = { log: 'x' } as never;
    await c.issue(issueReq); await c.join('T 1', joinReq); await c.rankedPass(passReq); await c.checkpoint('T1', cp); await c.submit('T1', sub); await c.status('T1');
    const post = (path: string, body: unknown) => ({ url: `${ORIGIN}${path}`, method: 'POST', credentials: 'same-origin', cache: 'no-store', body: JSON.stringify(body), signal: true, keys: BODY_KEYS, headers: [bearer, json, csrf] });
    expect(r.sent.map(shape)).toEqual([
      post('/account/matches/tickets', issueReq),
      post('/account/matches/tickets/T%201/join', joinReq),
      post('/account/matches/ranked', passReq),
      post('/account/matches/tickets/T1/checkpoint', cp),
      post('/account/matches/tickets/T1/result', sub),
      { url: `${ORIGIN}/account/matches/tickets/T1`, method: 'GET', credentials: 'same-origin', cache: 'no-store', body: undefined, signal: true, keys: GET_KEYS, headers: [bearer] },
    ]);
  });

  it('nothing is sent without a session or without a device secret', async () => {
    for (const who of [{ session: null, device: 'dev-1' }, { session: SESSION, device: null }]) {
      const r = rig(undefined, who);
      expect(await make.tickets(r).status('T1')).toEqual({ ok: false, status: 0, error: 'signed-out', reason: null, retryAfterMs: null });
      expect(make.tickets(r).usable()).toBe(false);
      expect(r.sent).toEqual([]);
    }
  });

  it('#2322 leaderboard without a session or a device secret: GET /leaderboard with no credentials at all', async () => {
    for (const who of [{ session: null, device: 'dev-1' }, { session: SESSION, device: null }]) {
      const r = rig([{ status: 200, body: { ...BOARD, me: { state: 'guest' } } }], who);
      const lb = make.leaderboard(r); lb.connect(who.session); await lb.refresh();
      expect(lb.view().status).toBe('ready');
      expect(r.sent.map(shape)).toEqual([{ url: `${ORIGIN}/leaderboard?country=XX`, method: 'GET', credentials: 'omit', cache: 'no-store', body: undefined, signal: true, keys: GET_KEYS, headers: [] }]);
    }
  });

  it('#2322 leaderboard: a refused session (401) reads again without credentials', async () => {
    const r = rig([{ status: 401, body: {} }, { status: 200, body: { ...BOARD, me: { state: 'guest' } } }]);
    const lb = make.leaderboard(r); lb.connect(SESSION); await lb.refresh();
    expect(lb.view().status).toBe('ready');
    expect(r.sent.map(s => [s.url, s.init.credentials])).toEqual([[`${ORIGIN}/leaderboard`, 'same-origin'], [`${ORIGIN}/leaderboard?country=XX`, 'omit']]);
  });
});

describe('replies of today (#1435)', () => {
  it.each<[string, Answer, string]>([
    ['200', { status: 200, body: BOARD }, 'ready'],
    ['200 not JSON', { status: 200, body: NOT_JSON }, 'error'],
    ['200 invalid', { status: 200, body: { top: 'x' } }, 'error'],
    ['401 (and 401 again without credentials)', { status: 401, body: {} }, 'error'],
    ['410', { status: 410, body: {} }, 'error'],
    ['429', { status: 429, body: {}, headers: { 'Retry-After': '3' } }, 'error'],
    ['500', { status: 500, body: {} }, 'error'],
    ['network', 'throw', 'error'],
  ])('leaderboard %s -> %s', async (_, answer, status) => {
    const r = rig([answer]);
    const svc = make.leaderboard(r); svc.connect(SESSION);
    await svc.refresh();
    expect(svc.view().status).toBe(status);
  });

  it('leaderboard never reads the body of a refused reply', async () => {
    const r = rig([{ status: 500, body: {} }]);
    const svc = make.leaderboard(r); svc.connect(SESSION);
    await svc.refresh();
    expect(r.sent[0].json).not.toHaveBeenCalled();
  });

  it('leaderboard: a read past 15 s ends as error', async () => {
    vi.useFakeTimers();
    const r = rig(['hang']);
    const svc = make.leaderboard(r); svc.connect(SESSION);
    const done = svc.refresh();
    await vi.advanceTimersByTimeAsync(14_999);
    expect(svc.view().status).toBe('loading');
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(svc.view().status).toBe('error');
    expect(r.sent[0].init.signal!.aborted).toBe(true);
  });

  it.each<[string, Answer, string]>([
    ['200', { status: 200, body: ENTRY }, 'ready'],
    ['200 not JSON', { status: 200, body: NOT_JSON }, 'error'],
    ['200 invalid', { status: 200, body: { profileId: 3 } }, 'error'],
    ['401', { status: 401, body: {} }, 'error'],
    ['500', { status: 500, body: {} }, 'error'],
    ['network', 'throw', 'error'],
  ])('board entry read %s -> %s', async (_, answer, status) => {
    const r = rig([answer]);
    const svc = make.board(r); svc.connect(SESSION);
    await svc.sync();
    expect(svc.view().status).toBe(status);
    if (typeof answer === 'object') expect(r.sent[0].json!.mock.calls.length).toBe(answer.status === 200 ? 1 : 0);
  });

  it('board entry: a refused publish (400) is ready and not resent; 401 and 500 are error', async () => {
    for (const [status, view, again] of [[400, 'ready', 0], [401, 'error', 1], [500, 'error', 1]] as const) {
      const r = rig([{ status: 200, body: { ...ENTRY, profileId: null } }, { status, body: {} }]);
      const svc = make.board(r); svc.connect(SESSION);
      await svc.sync();
      expect(svc.view().status).toBe(view);
      await svc.sync();
      expect(r.sent.length).toBe(2 + again);
    }
  });

  it('1699 board entry: a 409 country-locked publish reads the body, keeps the entry, shows the date and is not resent', async () => {
    const r = rig([{ status: 200, body: { ...ENTRY, country: 'FR' } }, { status: 409, body: { error: 'country-locked', countryChangeAt: 5_000 } }]);
    const svc = make.board(r); svc.connect(SESSION);
    await svc.sync(); await svc.sync();
    expect(r.sent.length).toBe(2);
    expect(r.sent[1].json!.mock.calls.length).toBe(1);
    expect(svc.view()).toMatchObject({ status: 'ready', countryChangeAt: 5_000 });
  });

  it('board entry: a failed write rejects and keeps the old value', async () => {
    const r = rig([{ status: 200, body: ENTRY }, { status: 401, body: {} }]);
    const svc = make.board(r); svc.connect(SESSION);
    await svc.sync();
    await expect(svc.setVisibility('private')).rejects.toThrow();
    expect(svc.view().visibility).toBe('public');
  });

  it.each<[string, Answer, unknown]>([
    ['200', { status: 200, body: OPEN }, { ok: true, status: 200, body: OPEN }],
    ['200 not JSON', { status: 200, body: NOT_JSON }, { ok: false, status: 200, error: 'bad-reply', reason: null, retryAfterMs: null }],
    ['200 invalid', { status: 200, body: { status: 9 } }, { ok: false, status: 200, error: 'bad-reply', reason: null, retryAfterMs: null }],
    ['401', { status: 401, body: { error: 'no-session' } }, { ok: false, status: 401, error: 'no-session', reason: null, retryAfterMs: null }],
    ['404 not JSON', { status: 404, body: NOT_JSON }, { ok: false, status: 404, error: null, reason: null, retryAfterMs: null }],
    ['422 on a read', { status: 422, body: OPEN }, { ok: false, status: 422, error: null, reason: null, retryAfterMs: null }],
    ['429 Retry-After 3', { status: 429, body: { error: 'busy' }, headers: { 'Retry-After': '3' } }, { ok: false, status: 429, error: 'busy', reason: null, retryAfterMs: 3000 }],
    ['503 Retry-After 0', { status: 503, body: {}, headers: { 'Retry-After': '0' } }, { ok: false, status: 503, error: null, reason: null, retryAfterMs: null }],
    ['503 Retry-After date', { status: 503, body: {}, headers: { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' } }, { ok: false, status: 503, error: null, reason: null, retryAfterMs: null }],
    ['500 error and reason', { status: 500, body: { error: 'e', reason: 'r' } }, { ok: false, status: 500, error: 'e', reason: 'r', retryAfterMs: null }],
    ['500 non-string fields', { status: 500, body: { error: 1, reason: ['r'] } }, { ok: false, status: 500, error: null, reason: null, retryAfterMs: null }],
    ['network', 'throw', { ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null }],
  ])('match ticket status %s', async (_, answer, reply) => {
    const r = rig([answer]);
    expect(await make.tickets(r).status('T1')).toEqual(reply);
    if (answer !== 'throw') expect(r.sent[0].json).toHaveBeenCalledTimes(1);
  });

  it('match ticket: 204 is ok with a null body and reads no body; 422 on submit carries the verdict', async () => {
    const r = rig([{ status: 204 }, { status: 422, body: { status: 'rejected', reason: 'checksum' } }, { status: 422, body: { status: 9 } }]);
    const c = make.tickets(r);
    expect(await c.checkpoint('T1', {} as never)).toEqual({ ok: true, status: 204, body: null });
    expect(r.sent[0].json).not.toHaveBeenCalled();
    expect(await c.submit('T1', {} as never)).toEqual({ ok: true, status: 422, body: { status: 'rejected', reason: 'checksum' } });
    expect(await c.submit('T1', {} as never)).toEqual({ ok: false, status: 422, error: 'bad-reply', reason: null, retryAfterMs: null });
  });

  it('match ticket: a request past 15 s ends as a network failure', async () => {
    vi.useFakeTimers();
    const r = rig(['hang']);
    const reply = make.tickets(r).status('T1');
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await reply).toEqual({ ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null });
    expect(r.sent[0].init.signal!.aborted).toBe(true);
  });
});

describe('the adapter reply (#1435)', () => {
  const route = { method: 'GET', path: '/x' };
  it.each<[string, Answer, boolean, unknown]>([
    ['200', { status: 200, body: { a: 1 } }, false, { kind: 'ok', status: 200, body: { a: 1 } }],
    ['204', { status: 204 }, false, { kind: 'ok', status: 204, body: null }],
    ['200 not JSON', { status: 200, body: NOT_JSON }, false, { kind: 'ok', status: 200, body: undefined }],
    ['401', { status: 401, body: { error: 'e' } }, false, { kind: 'unauthorized', status: 401, body: undefined, retryAfterMs: null }],
    ['401 with errorBody', { status: 401, body: { error: 'e' } }, true, { kind: 'unauthorized', status: 401, body: { error: 'e' }, retryAfterMs: null }],
    ['503 Retry-After 2', { status: 503, body: {}, headers: { 'Retry-After': '2' } }, false, { kind: 'failed', status: 503, body: undefined, retryAfterMs: 2000 }],
    ['network', 'throw', true, { kind: 'failed', status: 0, body: undefined, retryAfterMs: null }],
  ])('%s', async (_, answer, errorBody, reply) => {
    const r = rig([answer]);
    expect(await api(r).send(route, { errorBody })).toEqual(reply);
  });
  it('sends nothing while signed out', async () => {
    const r = rig(undefined, { session: SESSION, device: null });
    expect(await api(r).send(route)).toEqual({ kind: 'signed-out' });
    expect(api(r).usable()).toBe(false);
    expect(r.sent).toEqual([]);
  });
});

describe('the credential modes (#1505)', () => {
  const get = { method: 'GET', path: '/x' }, post = { method: 'POST', path: '/x' };
  const sentWith = async (who: Rig['who'], route: { method: string; path: string }, opts: Parameters<ReturnType<typeof api>['send']>[1]) => {
    const r = rig(undefined, who);
    const reply = await api(r).send(route, opts);
    return { reply, sent: r.sent.map(wireShape) };
  };
  const both = { session: SESSION, device: 'dev-1' }, noDevice = { session: SESSION, device: null }, guest = { session: null, device: 'dev-1' }, nobody = { session: null, device: null };

  it('session alone: CSRF on a non-GET, no Bearer, refused without a session even with a device', async () => {
    const auth = { session: 'required', device: 'none' } as const;
    expect((await sentWith(noDevice, post, { auth })).sent[0].headers).toEqual([['X-CSRF-Token', 'csrf-1']]);
    expect((await sentWith(both, get, { auth })).sent[0].headers).toEqual([]);
    expect(await sentWith(guest, get, { auth })).toEqual({ reply: { kind: 'signed-out' }, sent: [] });
  });
  it('if held: the credential goes when there is one and its absence refuses nothing', async () => {
    const auth = { session: 'if-held', device: 'if-held' } as const;
    expect((await sentWith(both, post, { auth })).sent[0].headers).toEqual([['Authorization', 'Bearer dev-1'], ['X-CSRF-Token', 'csrf-1']]);
    expect((await sentWith(nobody, post, { auth })).sent[0]).toMatchObject({ credentials: 'same-origin', cache: 'no-store', headers: [] });
  });
  it('none: a sign-in sends the cookie but neither token nor secret', async () => {
    const auth = { session: 'none', device: 'none' } as const;
    expect((await sentWith(both, post, { auth, body: { a: 1 } })).sent[0]).toMatchObject({ credentials: 'same-origin', body: '{"a":1}', headers: [['Content-Type', 'application/json']] });
  });
  it('public: no cookie and no credential, also when signed in', async () => {
    expect((await sentWith(both, get, { auth: 'public' })).sent[0]).toMatchObject({ credentials: 'omit', cache: 'no-store', headers: [] });
  });
  it('query and extra headers; the adapter\'s own headers win', async () => {
    const { sent } = await sentWith(both, post, { query: '?a=1', headers: { 'X-Wobble-Confirm': '1', 'X-CSRF-Token': 'forged' } });
    expect(sent[0].url).toBe(`${ORIGIN}/x?a=1`);
    expect(sent[0].headers).toEqual([['Authorization', 'Bearer dev-1'], ['X-CSRF-Token', 'csrf-1'], ['X-Wobble-Confirm', '1']]);
  });
  it('every request carries the client build, in every credential mode, and a caller cannot replace it (#1655)', async () => {
    const modes = [undefined, { session: 'required', device: 'none' }, { session: 'if-held', device: 'if-held' }, { session: 'none', device: 'none' }, 'public'] as const;
    for (const auth of modes) for (const route of [get, post]) {
      const r = rig();
      await api(r).send(route, { ...(auth ? { auth } : {}), headers: { [BUILD_HEADER]: 'forged' } });
      expect((r.sent[0]!.init.headers as Record<string, string>)[BUILD_HEADER]).toBe(BUILD_ID);
    }
    expect(BUILD_ID).toMatch(/^[0-9a-f]{12}$/);
  });
  it('the caller\'s abort settles the reply at once as a failure and aborts the request', async () => {
    const r = rig(['hang']), caller = new AbortController();
    const reply = api(r).send(get, { signal: caller.signal });
    caller.abort();
    expect(await reply).toEqual({ kind: 'failed', status: 0, body: undefined, retryAfterMs: null });
    expect(r.sent[0].init.signal!.aborted).toBe(true);
    const before = rig();
    expect(await api(before).send(get, { signal: caller.signal })).toEqual({ kind: 'failed', status: 0, body: undefined, retryAfterMs: null });
    expect(before.sent).toEqual([]);
  });
});

/**
 * #1505: the requests of the five modules that built their own request until then (account service, admin, account cloud,
 * rating, replay cloud), pinned end to end before the move and kept across it. Header order and the order of the
 * `RequestInit` keys carry no meaning on the wire, so this shape sorts the headers and reads a missing header object as
 * empty. Only `wire` below knows how the modules are built.
 */
function wireShape(s: Sent) {
  const headers = Object.entries(withoutBuild((s.init.headers ?? {}) as Record<string, string>)).sort(([a], [b]) => a.localeCompare(b));
  return { url: s.url, method: s.init.method, credentials: s.init.credentials, cache: s.init.cache, body: s.init.body, signal: s.init.signal instanceof AbortSignal, headers };
}
const ADMIN_VIEW = { enabled: true, busy: false, pendingConfirmation: false, pendingDeletion: false, status: 'idle', session: { ...SESSION, isAdmin: true } } as const;
const requests = (r: Rig) => accountRequestsFor({ origin: ORIGIN, fetch: r.fetch, build: BUILD_ID });
const wire = {
  accountService: (r: Rig, token: string | null = null) => createAccountService({ requests: requests(r), token, language: () => 'de', deviceToken: () => r.who.device, beforeDelete: async () => true, changed: () => {} }),
  admin: (r: Rig) => createAdminService({ api: api(r), account: () => ADMIN_VIEW, refreshAccount: async () => {}, changed: () => {} }),
  rating: (r: Rig) => (signal: AbortSignal) => readRating({ api: api(r), session: () => r.who.session }, signal, 'classic'),
  replays: (r: Rig) => new ReplayCloud({ requests: requests(r), deviceToken: () => r.who.device }),
  accountCloud: async (r: Rig) => {
    const data = new Map<string, string>([[KEYS.syncToken, 'dev-1']]);
    const kv: KeyValueStore = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
    const guest = new MemoryRepository(() => 'p', kv);
    await guest.initializeInputs({ hasFine: true, hasCoarse: false, hasTilt: false });
    return createAccountCloud({
      guest: { repo: guest, pause: async () => {}, start: async () => {} } as never, kv, exclusive: fn => fn(), genId: () => 'id',
      requests: requests(r), schedule: () => {}, canApplyIncoming: () => true, canReloadNow: () => true,
      onAccountStoreWrite: () => {}, onCollectionChanged: () => true, changed: () => {},
    });
  },
};
const SERVER_SESSION = { accountId: 'a-1', isAdmin: false, csrfToken: 'csrf-1' };
const SENT = { status: 'sent' };

describe('requests of today (#1505)', () => {
  it('account service: refresh, heartbeat, deletion link, deletion, login link, login code, logout, confirmation', async () => {
    const r = rig([
      { status: 200, body: SERVER_SESSION }, { status: 204 }, { status: 202, body: SENT }, { status: 204 },
      { status: 202, body: SENT }, { status: 200, body: SERVER_SESSION }, { status: 204 }, { status: 401, body: {} }, { status: 200, body: SERVER_SESSION },
    ]);
    const svc = wire.accountService(r);
    await svc.refresh(); await svc.heartbeat(); await svc.requestDeletion(); svc.receiveDeletionToken('del-1'); await svc.confirmDeletion();
    await svc.requestLink(' a@example.com '); await svc.submitCode('123 456'); await svc.logout();
    svc.receiveToken('link-1'); await svc.refresh(); await svc.confirm();
    expect(svc.view.session).toMatchObject({ accountId: 'a-1' });
    expect(r.sent.map(wireShape)).toMatchInlineSnapshot(`
      [
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
          ],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/account",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/account/heartbeat",
        },
        {
          "body": "{"lang":"de"}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
            [
              "Content-Type",
              "application/json",
            ],
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/account/delete-link",
        },
        {
          "body": "{"token":"del-1","confirm":true}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
            [
              "Content-Type",
              "application/json",
            ],
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/account/delete",
        },
        {
          "body": "{"email":"a@example.com","lang":"de"}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Content-Type",
              "application/json",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/account/login",
        },
        {
          "body": "{"code":"123456"}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Content-Type",
              "application/json",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/account/login/code",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/account/logout",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/account",
        },
        {
          "body": "{"token":"link-1"}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Content-Type",
              "application/json",
            ],
            [
              "X-Wobble-Confirm",
              "1",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/account/confirm",
        },
      ]
    `);
  });

  it('admin: stats and an account page', async () => {
    const r = rig([{ status: 200, body: {} }]);
    const svc = wire.admin(r);
    await svc.refresh(); await svc.loadAccounts('next,cursor');
    expect(r.sent.map(wireShape)).toMatchInlineSnapshot(`
      [
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/admin/stats",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/admin/accounts?cursor=next%2Ccursor",
        },
      ]
    `);
  });

  it('rating: GET /account/rating', async () => {
    const r = rig([{ status: 200, body: { rating: null } }]);
    expect(await wire.rating(r)(new AbortController().signal)).toEqual({ state: 'unrated' });
    expect(r.sent.map(wireShape)).toMatchInlineSnapshot(`
      [
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
          ],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/account/rating",
        },
      ]
    `);
  });

  it('replay cloud: upload, list, load, remove, share signed in and as a guest, a public read', async () => {
    const r = rig([{ status: 204 }, { status: 200, body: { replays: [] } }, { status: 200, body: { id: 'a/b' } }, { status: 204 }, { status: 200, body: { shareId: 's-1' } }, { status: 200, body: { shareId: 's-2' } }, { status: 200, body: { id: 'doc' } }]);
    const cloud = wire.replays(r), doc = { id: 'a/b' } as never;
    cloud.connect(SESSION);
    await cloud.upload(doc); await cloud.list(); await cloud.load('a/b'); await cloud.remove('a/b'); await cloud.share(doc);
    cloud.connect(null);
    await cloud.share(doc); await cloud.loadShared('s 1');
    expect(r.sent.map(wireShape)).toMatchInlineSnapshot(`
      [
        {
          "body": "{"id":"a/b"}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
            [
              "Content-Type",
              "application/json",
            ],
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "PUT",
          "signal": true,
          "url": "https://api.test/account/replays/a%2Fb",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
          ],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/account/replays",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
          ],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/account/replays/a%2Fb",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "DELETE",
          "signal": true,
          "url": "https://api.test/account/replays/a%2Fb",
        },
        {
          "body": "{"id":"a/b"}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
            [
              "Content-Type",
              "application/json",
            ],
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/replays/share",
        },
        {
          "body": "{"id":"a/b"}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
            [
              "Content-Type",
              "application/json",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/replays/share",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "omit",
          "headers": [],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/replays/s%201",
        },
      ]
    `);
  });

  it('account cloud: read, select, poll, device registration, read with the new device', async () => {
    const empty = { account: null, device: { collection: [], revision: 0, linked: false } };
    const r = rig([{ status: 200, body: empty }, { status: 200, body: { collection: [], revision: 1 } }]);
    const cloud = await wire.accountCloud(r);
    await cloud.connect(SESSION);
    expect(cloud.view.status).toBe('ready');
    const account = { account: { collection: [], revision: 1 }, device: { collection: [], revision: 0, linked: true } };
    r.answers.push({ status: 200, body: { unchanged: true } });
    await cloud.refresh();
    const profiles = await cloud.repo.loadProfiles();
    await cloud.repo.saveProfiles([{ id: 'p', name: 'Ada', color: 'Orange', ball: 0, country: 'DE', device: 'tilt', inventory: ['plain'], skin: { id: 'plain', parts: [] } } as never, ...profiles.profiles], 'p');
    r.answers.push({ status: 200, body: account }, { status: 200, body: { collection: [], revision: 2 } }, { status: 201, body: { secret: 'dev-2' } }, { status: 200, body: account });
    await cloud.refresh(); await cloud.newDevice();
    expect(r.sent.map(wireShape)).toMatchInlineSnapshot(`
      [
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
          ],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/v4/account/saves",
        },
        {
          "body": "{"local":[],"accountRevision":0,"deviceRevision":0,"choice":"local"}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
            [
              "Content-Type",
              "application/json",
            ],
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/v4/account/saves/select",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
          ],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/v4/account/saves/poll?account=none&device=0&linked=0",
        },
        {
          "body": "{"local":[],"accountRevision":0,"deviceRevision":0,"choice":"local"}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
            [
              "Content-Type",
              "application/json",
            ],
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/v4/account/saves/select",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-1",
            ],
          ],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/v4/account/saves/poll?account=none&device=0&linked=0",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "POST",
          "signal": true,
          "url": "https://api.test/devices",
        },
        {
          "body": undefined,
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-2",
            ],
          ],
          "method": "GET",
          "signal": true,
          "url": "https://api.test/v4/account/saves",
        },
        {
          "body": "{"collection":[],"revision":1}",
          "cache": "no-store",
          "credentials": "same-origin",
          "headers": [
            [
              "Authorization",
              "Bearer dev-2",
            ],
            [
              "Content-Type",
              "application/json",
            ],
            [
              "X-CSRF-Token",
              "csrf-1",
            ],
          ],
          "method": "PUT",
          "signal": true,
          "url": "https://api.test/v4/account/saves",
        },
      ]
    `);
  });
});


describe('session number contract (#1702)', () => {
  const session = { accountId: 'a-1', isAdmin: false, csrfToken: 'csrf-1' };
  it('accepts an older server without a tag and a positive integer tag', () => {
    expect(isSessionReply(session)).toBe(true);
    expect(isSessionReply({ ...session, tag: 4821 })).toBe(true);
  });
  it.each([12.5, -1, 0, '1234', null, true, Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid tag %s', tag => {
    expect(isSessionReply({ ...session, tag })).toBe(false);
  });
});

describe('the page account API (#2207)', () => {
  const own = (r: Rig) => ({ identity: () => r.who.session, deviceToken: () => r.who.device });

  it('is null without an API origin, so no service gets an adapter', () => {
    expect(accountApi({ origin: null, fetch: rig().fetch, build: BUILD_ID })).toBeNull();
  });

  it('binds origin, build and the caller credentials; the deadline is 15 s unless the caller names its own', async () => {
    vi.useFakeTimers();
    const r = rig(['hang']);
    const at = accountApi({ origin: ORIGIN, fetch: r.fetch, build: BUILD_ID })!;
    const standard = at(own(r)).send({ method: 'GET', path: '/account' });
    const short = at(own(r), 2_000).send({ method: 'GET', path: '/account' });
    expect(r.sent.map(s => [s.url, (s.init.headers as Record<string, string>)[BUILD_HEADER], (s.init.headers as Record<string, string>).Authorization]))
      .toEqual([[`${ORIGIN}/account`, BUILD_ID, 'Bearer dev-1'], [`${ORIGIN}/account`, BUILD_ID, 'Bearer dev-1']]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(r.sent.map(s => s.init.signal!.aborted)).toEqual([false, true]);
    await expect(short).resolves.toMatchObject({ kind: 'failed', status: 0 });
    await vi.advanceTimersByTimeAsync(13_000);
    await expect(standard).resolves.toMatchObject({ kind: 'failed', status: 0 });
  });
});
