import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadPlaytest, loadPlaytestVotes } from '../src/config';
import { memoryPlaytestStore, type PlaytestStore } from '../src/playtest-store';
import { PLAYTEST_TOTAL_PER_HOUR, PLAYTEST_TOTAL_REPEATS, PLAYTEST_VOTES_PER_HOUR, PLAYTEST_VOTES_PER_MINUTE } from '../src/routes/playtest';
import { formatPlaytest, summarizePlaytest } from '../src/playtest-summary';
import { vote } from './playtest-store-contract';
import { testApp } from './test-app';

let clock = Date.UTC(2026, 11, 27, 12);
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });
async function make(over: { enabled?: boolean; store?: PlaytestStore; requestLog?: (l: string) => void; minute?: number } = {}) {
  const store = over.store ?? memoryPlaytestStore();
  const app = await testApp({ hashSecret: s => s, newSecret: () => 's', now: () => clock, playtest: { store, enabled: over.enabled ?? true, ...(over.minute ? { perMinute: over.minute } : {}) }, ...(over.requestLog ? { requestLog: over.requestLog } : {}) });
  apps.push(app);
  const post = (payload: unknown, remoteAddress = '192.0.2.7') => app.inject({ method: 'POST', url: '/playtest/votes', payload: payload as object, remoteAddress });
  return { app, store, post };
}

describe('2982 playtest votes over http', () => {
  it('stores a vote without an account and answers 204', async () => {
    const { app, store, post } = await make();
    expect((await app.inject({ method: 'GET', url: '/playtest' })).json()).toMatchObject({ votes: true, online: true });
    const r = await post(vote(1, { comment: 'Good' }));
    expect([r.statusCode, r.body]).toEqual([204, '']);
    expect(await store.all()).toEqual([{ device: 'touch', mode: 'bot', votes: { crouch: 'up', dive: 'down' }, comment: 'Good', at: clock }]);
  });
  it('refuses every other shape', async () => {
    const { store, post } = await make();
    const bad: unknown[] = [null, {}, { ...vote(1), id: 'x' }, { ...vote(1), device: 'phone' }, { ...vote(1), mode: 'ranked' }, { ...vote(1), votes: { jump: 'up' } }, { ...vote(1), votes: { crouch: 1 } },
      { ...vote(1), votes: [] }, { ...vote(1), comment: 'x'.repeat(301) }, { ...vote(1), comment: 5 }, { ...vote(1), comment: 'a\u0000b' }, { ...vote(1), name: 'Ann' }];
    for (const body of bad) expect((await post(body, `198.51.100.${bad.indexOf(body)}`)).statusCode, JSON.stringify(body)).toBe(400);
    expect(await store.all()).toEqual([]);
  });
  it('limits one address by the minute and by the hour, and leaves others alone', async () => {
    const { post } = await make();
    const codes: number[] = [];
    for (let i = 0; i <= PLAYTEST_VOTES_PER_MINUTE; i++) codes.push((await post(vote(1))).statusCode);
    expect(codes.filter(c => c === 204)).toHaveLength(PLAYTEST_VOTES_PER_MINUTE); expect(codes.at(-1)).toBe(429);
    expect((await post(vote(2), '192.0.2.8')).statusCode).toBe(204);
  });
  it('takes only so many votes of one address in an hour, and again in the next', async () => {
    const { app, post } = await make({ minute: 1000 });
    for (let i = 0; i < PLAYTEST_VOTES_PER_HOUR; i++) expect((await post(vote(1))).statusCode).toBe(204);
    const refused = await post(vote(1));
    expect([refused.statusCode, refused.headers['retry-after']]).toEqual([429, '3600']);
    clock += 60 * 60_000;
    expect((await post(vote(1))).statusCode).toBe(204);
    expect(app).toBeDefined();
  });
  it('has a total limit', async () => {
    const { store, post } = await make({ minute: 1000 });
    const from = (i: number) => `10.${i >> 8}.${i & 255}.1`;
    for (let i = 0; i < PLAYTEST_TOTAL_REPEATS; i++) expect((await post(vote(1 + i % 20), from(i % 20))).statusCode).toBe(204);
    expect((await post(vote(1), from(0))).statusCode).toBe(429);
    for (let i = PLAYTEST_TOTAL_REPEATS; i < PLAYTEST_TOTAL_PER_HOUR; i++) expect((await post(vote(i), from(i))).statusCode).toBe(204);
    expect((await post(vote(9999), '10.99.9.9')).statusCode).toBe(429);
    const before = (await store.all()).length;
    expect((await post(vote(1, { votes: {}, comment: '' }), from(0))).statusCode).toBe(204);
    expect(await store.all()).toHaveLength(before - 1);
    clock += 60 * 60_000;
    expect((await post(vote(9999), '10.99.9.9')).statusCode).toBe(204);
  });
  it('says so when the table is full', async () => {
    const { post } = await make({ store: memoryPlaytestStore(1) });
    expect((await post(vote(1))).statusCode).toBe(204);
    expect((await post(vote(2))).statusCode).toBe(503);
  });
  it('keeps the total limit', async () => {
    const { post } = await make({ minute: 1000 });
    for (let i = 0; i < PLAYTEST_TOTAL_REPEATS; i++) expect((await post(vote(i), `2001:db8:1:${i.toString(16)}::1`)).statusCode).toBe(204);
    expect((await post(vote(9998), '2001:db8:1:ffff::1')).statusCode).toBe(429);
    expect((await post(vote(9999), '2001:db8:2:1::1')).statusCode).toBe(204);
  });
  it('still deletes a stored vote while the switch is off, and changes none', async () => {
    const store = memoryPlaytestStore(), { post } = await make({ enabled: false, store });
    await store.save(vote(1), clock);
    expect((await post(vote(1, { comment: 'New' }))).statusCode).toBe(404);
    expect((await store.all())[0]!.comment).not.toBe('New');
    expect((await post(vote(1, { votes: {}, comment: '' }))).statusCode).toBe(204);
    expect(await store.all()).toEqual([]);
  });
  it('takes nothing while the switch is off', async () => {
    const { app, store, post } = await make({ enabled: false });
    expect((await app.inject({ method: 'GET', url: '/playtest' })).json()).toMatchObject({ votes: false, online: true });
    expect((await post(vote(1))).statusCode).toBe(404);
    expect(await store.all()).toEqual([]);
    expect([loadPlaytestVotes({}), loadPlaytestVotes({ PLAYTEST_VOTES: 'off' })]).toEqual([true, false]);
    expect(() => loadPlaytestVotes({ PLAYTEST_VOTES: 'maybe' })).toThrow();
    expect([loadPlaytest({}), loadPlaytest({ PLAYTEST: 'off' })]).toEqual([true, false]);
  });
  it('writes neither the comment nor the number nor the address to the request log', async () => {
    const lines: string[] = [], { post } = await make({ requestLog: l => { lines.push(l); } });
    await post(vote(1, { comment: 'secret words' }));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toMatch(/secret words|00000000-0000|192\.0\.2\.7/);
  });
});

describe('2982 what the maintainer reads', () => {
  const rows = [
    { device: 'touch' as const, mode: 'bot' as const, votes: { crouch: 'up' as const, spike: 'down' as const }, comment: 'Line one\nline two \u001b[31mred', at: Date.UTC(2026, 11, 27) },
    { device: 'keyboard' as const, mode: 'online' as const, votes: { crouch: 'up' as const }, comment: '', at: Date.UTC(2026, 11, 26) },
  ];
  it('counts the thumbs per move, split by device and by bot or online', () => {
    const s = summarizePlaytest(rows, { bot: 7, online: 3 });
    expect(s.players).toBe(2);
    expect(s.matches).toEqual({ bot: 7, online: 3 });
    expect(s.moves.crouch).toEqual({ all: { up: 2, down: 0 }, touch: { up: 1, down: 0 }, keyboard: { up: 1, down: 0 }, gamepad: { up: 0, down: 0 }, bot: { up: 1, down: 0 }, online: { up: 1, down: 0 } });
    expect(s.moves.spike.all).toEqual({ up: 0, down: 1 });
    expect(s.moves.dive.all).toEqual({ up: 0, down: 0 });
    expect(s.comments).toEqual([{ day: '2026-12-27', device: 'touch', mode: 'bot', votes: rows[0]!.votes, comment: rows[0]!.comment }]);
  });
  it('prints comments on one line without control characters', () => {
    const text = formatPlaytest(summarizePlaytest(rows, { bot: 7, online: 3 }));
    expect(text).toContain('bot 7   online 3');
    expect(text).toContain('Line one line two');
    expect(text).not.toContain('\u001b');
  });
});
