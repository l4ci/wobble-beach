import type { FastifyInstance } from 'fastify';
import { loadFeedback } from '../src/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminFixture, CSRF } from './admin-http';

const START = Date.UTC(2026, 11, 30, 12), ORIGIN = 'https://wobble-beach.gg';
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TECH = { version: '0.40.0', browser: 'Firefox 146, Windows', device: 'desktop', screen: '1920x1080', lang: 'de', from: 'settings' };
const REPLAY = { v: 4, names: ['Ann', 'Ben'], log: 'abc' };
const feedback = (n: number, over: object = {}) => ({ id: id(n), kind: 'feedback', account: false, rating: 4, text: '', ...over });
const bug = (n: number, over: object = {}) => ({ id: id(n), kind: 'bug', account: false, text: 'The ball is stuck', tech: TECH, ...over });

const apps: FastifyInstance[] = [];
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(apps.splice(0).map(a => a.close())); });
async function make(extra: Parameters<typeof adminFixture>[1] = {}) {
  const f = await adminFixture(START, extra); apps.push(f.app);
  const admin = await f.signIn('admin@example.test', true), player = await f.signIn('player@example.test');
  const post = (payload: object, headers: Record<string, string> = {}, remoteAddress = '192.0.2.7') => f.app.inject({ method: 'POST', url: '/feedback', payload, headers, remoteAddress });
  const login = { cookie: player.cookie, 'x-csrf-token': CSRF, origin: ORIGIN };
  const read = (path: string) => f.app.inject({ method: 'GET', url: `/admin/feedback${path}`, headers: { cookie: admin.cookie } });
  return { ...f, admin, player, login, post, read };
}

describe('3096 feedback over http', () => {
  it('takes a rating without an account, and the admin reads it without a sender', async () => {
    const { post, read } = await make();
    const sent = await post(feedback(1, { text: 'Nice game' }));
    expect([sent.statusCode, sent.json()]).toEqual([200, { replay: false }]);
    expect((await read('/messages?kind=feedback')).json()).toMatchObject({ messages: [{ rating: 4, text: 'Nice game', sender: null }], nextCursor: null });
  });
  it('refuses an anonymous message that carries a login or a device key, and stores nothing of it', async () => {
    const { post, read, login } = await make();
    expect((await post(feedback(1, { text: 'a' }), login)).statusCode).toBe(400);
    expect((await post(feedback(2, { text: 'b' }), { authorization: 'Bearer device-key' })).statusCode).toBe(400);
    expect((await read('/messages?kind=feedback')).json()).toMatchObject({ messages: [] });
  });
  it('stores the account of a message sent with it, and refuses one without a live login', async () => {
    const { post, read, login, player } = await make();
    expect((await post(feedback(1, { account: true, text: 'Hello' }), login)).statusCode).toBe(200);
    expect((await post(feedback(2, { account: true, text: 'No login' }))).statusCode).toBe(401);
    expect((await read('/messages?kind=feedback')).json()).toMatchObject({ messages: [{ text: 'Hello', sender: { accountId: player.accountId, name: null } }] });
  });
  it('keeps the two kinds apart, and an unchanged copy of the replay with a bug report', async () => {
    const { post, read, login } = await make();
    await post(feedback(1, { text: 'Only feedback' }));
    expect((await post(bug(2, { account: true, replay: REPLAY }), login)).json()).toEqual({ replay: true });
    const bugs = (await read('/messages?kind=bug')).json();
    expect(bugs).toMatchObject({ messages: [{ id: id(2), text: 'The ball is stuck', tech: TECH, replay: 'kept' }] });
    expect(bugs.messages).toHaveLength(1);
    const replay = await read(`/replays/${id(2)}`);
    expect([replay.statusCode, replay.headers['cache-control'], replay.body]).toEqual([200, 'no-store', JSON.stringify(REPLAY)]);
    expect((await read(`/replays/${id(1)}`)).statusCode).toBe(404);
  });
  it('gives the results and the replay to nobody but an admin', async () => {
    const { app, post, player } = await make();
    await post(bug(1, { replay: REPLAY }));
    for (const path of ['/ratings', '/messages?kind=bug', `/replays/${id(1)}`]) {
      expect((await app.inject({ method: 'GET', url: `/admin/feedback${path}`, headers: { cookie: player.cookie } })).statusCode, path).toBe(403);
      expect((await app.inject({ method: 'GET', url: `/admin/feedback${path}` })).statusCode, path).toBe(401);
    }
  });
  it('refuses every other shape', async () => {
    const { post, read } = await make();
    const bad: object[] = [{}, feedback(1, { id: 'x' }), feedback(1, { kind: 'praise' }), feedback(1, { rating: 0 }), feedback(1, { rating: 6 }), feedback(1, { rating: 2.5 }), feedback(1, { rating: null, text: ' \n' }),
      feedback(1, { text: 'x'.repeat(1001) }), feedback(1, { text: 'a\u0007b' }), feedback(1, { name: 'Ann' }), feedback(1, { replay: REPLAY }), feedback(1, { tech: TECH }),
      bug(1, { text: '  ' }), bug(1, { rating: 3 }), bug(1, { tech: undefined }), bug(1, { tech: { ...TECH, address: '192.0.2.7' } }), bug(1, { tech: { ...TECH, browser: 'x'.repeat(61) } }), bug(1, { tech: { ...TECH, screen: 'big' } }), bug(1, { replay: [1] })];
    for (const [i, body] of bad.entries()) expect((await post(body, {}, `198.51.100.${i}`)).statusCode, JSON.stringify(body).slice(0, 90)).toBe(400);
    expect((await read('/messages?kind=feedback')).json().messages).toEqual([]);
    expect((await read('/messages?kind=bug')).json().messages).toEqual([]);
  });
  it('a repeated message is stored once', async () => {
    const { post, read } = await make();
    for (let i = 0; i < 2; i++) expect((await post(feedback(1, { text: 'Once' }))).statusCode).toBe(200);
    expect((await read('/messages?kind=feedback')).json().messages).toHaveLength(1);
  });
  it('stores a report without its replay when the replay is over the limit, and says so', async () => {
    const { post, read } = await make();
    const sent = await post(bug(1, { replay: { log: 'x'.repeat(524_288) } }));
    expect([sent.statusCode, sent.json()]).toEqual([200, { replay: false }]);
    expect((await read('/messages?kind=bug')).json()).toMatchObject({ messages: [{ replay: 'dropped' }] });
    expect((await read(`/replays/${id(1)}`)).statusCode).toBe(404);
  });
  it('takes nothing while the switch is off, and still shows the old messages', async () => {
    const { app, post, read } = await make({ feedback: { on: false } });
    expect((await app.inject({ method: 'GET', url: '/feedback' })).json()).toEqual({ on: false });
    expect((await post(feedback(1))).statusCode).toBe(404);
    expect([loadFeedback({}), loadFeedback({ FEEDBACK: 'off' })]).toEqual([true, false]);
    expect((await read('/ratings')).json()).toMatchObject({ on: false, counts: [0, 0, 0, 0, 0] });
  });
  it('limits the messages of one address by the minute and leaves others alone', async () => {
    const { post } = await make();
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await post(feedback(i))).statusCode);
    expect(codes).toEqual([200, 200, 200, 200, 200, 200, 429]);
    expect((await post(feedback(9), {}, '192.0.2.8')).statusCode).toBe(200);
  });
  it('gives the ratings: how many of each, and the average per week', async () => {
    const { post, read, at } = await make();
    await post(feedback(1, { rating: 5 })); await post(feedback(2, { rating: 2 })); await post(feedback(3, { rating: null, text: 'No rating' }));
    at(START + 1000);
    expect((await read('/ratings')).json()).toMatchObject({ on: true, counts: [0, 1, 0, 0, 1], weeks: [{ week: '2026-12-28', count: 2, sum: 7 }] });
  });
  it('writes neither the text nor the address nor the number to a log, also when the store fails', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(' ')); });
    const { post, store } = await make({ requestLog: l => { lines.push(l); } });
    expect((await post(feedback(1, { text: 'secret words' }))).statusCode).toBe(200);
    vi.spyOn(store.feedback, 'save').mockRejectedValue(new Error('failing row contains secret words'));
    expect((await post(feedback(2, { text: 'secret words' }))).statusCode).toBe(500);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('\n')).not.toMatch(/secret words|00000000-0000|192\.0\.2\.7/);
  });
});

describe('3096 limits and the account', () => {
  it('takes only so many messages of one address in an hour, and again in the next', async () => {
    const { post, at } = await make({ feedback: { perMinute: 1000 } });
    for (let i = 0; i < 40; i++) expect((await post(feedback(i))).statusCode).toBe(200);
    const refused = await post(feedback(99));
    expect([refused.statusCode, refused.headers['retry-after']]).toEqual([429, '3600']);
    at(START + 3_600_000);
    expect((await post(feedback(99))).statusCode).toBe(200);
  });
  it('stores reports without a replay once the address has sent its bytes for the day', async () => {
    const { post, at } = await make({ feedback: { perMinute: 1000 } });
    const large = { log: 'x'.repeat(500_000) }, kept: boolean[] = [];
    for (let i = 0; i < 9; i++) kept.push((await post(bug(i, { replay: large }))).json().replay);
    expect(kept).toEqual([...Array<boolean>(8).fill(true), false]);
    expect((await post(bug(10, { replay: large }), {}, '192.0.2.8')).json()).toEqual({ replay: true });
    at(START + 86_400_000);
    expect((await post(bug(11, { replay: large }))).json()).toEqual({ replay: true });
  });
  it('refuses a message with the account while the accounts are not ready, and takes an anonymous one', async () => {
    const { post, login } = await make({ cloudReady: () => false });
    expect((await post(feedback(1, { account: true }), login)).statusCode).toBe(503);
    expect((await post(feedback(2))).statusCode).toBe(200);
  });
  it('sends the messages in pages', async () => {
    const { store, read } = await make();
    for (let i = 0; i < 120; i++) await store.feedback.save({ id: id(i), kind: 'feedback', account: false, rating: 3, text: `Text ${i}` }, null, START - (i >> 1));
    const seen: string[] = [];
    for (let cursor: string | null = ''; cursor !== null;) {
      const page: { messages: { text: string }[]; nextCursor: string | null } = (await read(`/messages?kind=feedback${cursor && `&cursor=${cursor}`}`)).json();
      expect(page.messages.length).toBeLessThanOrEqual(50); seen.push(...page.messages.map(m => m.text)); cursor = page.nextCursor;
    }
    expect([seen.length, new Set(seen).size]).toEqual([120, 120]);
    for (const bad of ['', '?kind=praise', '?kind=bug&cursor=5', '?kind=bug&cursor=1_x']) expect((await read(`/messages${bad}`)).statusCode, bad).toBe(400);
  });
});
