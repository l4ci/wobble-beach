import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CANONICAL_VERSION, encodeInputBody } from '@wobble/shared/match';
import { ROUTES, routePath } from '@wobble/shared/protocol';
import { decodeFrames, type ConformanceFixture } from '../../../tests/fixtures/conformance/conformance';
import { buildApp } from '../src/app';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import { DEFAULT_LIMITS } from '../src/config';
import { accountHarness } from './account-saves-contract';
import { matchStoreContract } from './match-store-contract';

const origin = 'https://wobble-beach.gg';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const fixtures = (JSON.parse(readFileSync(new URL('../../../tests/fixtures/conformance/matches.json', import.meta.url), 'utf8')) as { fixtures: ConformanceFixture[] }).fixtures;
const fixtureOf = (name: string) => fixtures.find(f => f.name === name)!;
let pool: pg.Pool;
const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens CASCADE');

matchStoreContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); });

interface Account { headers: Record<string, string>; id: string }
async function rig() {
  await clean();
  let token = '', seed = 1;
  const store = pgStore(pool), auth = pgAuthStore(pool);
  const app = await buildApp({
    store, hashSecret: hash, newSecret: () => randomBytes(32).toString('hex'), limits: { ...DEFAULT_LIMITS, requestsPerMinute: 1_000_000 },
    auth: { store: auth, policy: loadAuthPolicy({ AUTH_SESSION_PER_SESSION: '10000', AUTH_SESSION_PER_IP: '10000', AUTH_REQUESTS_PER_IP: '1000', AUTH_REQUESTS_PER_ADDRESS: '100', AUTH_CONFIRM_PER_IP: '1000' }), mailer: { async sendLogin(_e: string, link: string) { token = link.split('=')[1]!.split('&')[0]!; } } },
    matches: { enabled: true, newSeed: () => seed },
  });
  apps.push(app);
  const account = async (name: string): Promise<Account> => {
    const requested = await app.inject({ method: 'POST', url: '/account/login', headers: { origin }, payload: { email: `${name}@example.com` } });
    const login = await app.inject({ method: 'POST', url: '/account/confirm', headers: { origin, 'x-wobble-confirm': '1', cookie: String(requested.headers['set-cookie']).split(';')[0] }, payload: { token } });
    const bearer = randomBytes(24).toString('hex');
    await store.createDevice(hash(bearer));
    const id = (await pool.query<{ id: string }>('SELECT id FROM accounts WHERE email=$1', [`${name}@example.com`])).rows[0]!.id;
    return { id, headers: { origin, cookie: String(login.headers['set-cookie']).split(';')[0]!, 'x-csrf-token': login.json().csrfToken, authorization: `Bearer ${bearer}` } };
  };
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: a.headers, payload: payload as object });
  const issue = async (a: Account, fx: ConformanceFixture) => {
    seed = fx.seed;
    const res = await post(a, ROUTES.matchTicket.path, { version: CANONICAL_VERSION, mode: fx.rules.mode, rules: { mode: fx.rules.mode, custom: fx.rules.custom, turbo: fx.rules.turbo, setsMode: fx.rules.setsMode }, ...(fx.rules.level === undefined ? {} : { level: fx.rules.level }) });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  };
  const submission = (fx: ConformanceFixture) => { const frames = decodeFrames(fx.frames); return { body: encodeInputBody(frames), length: frames.length, checksum: parseInt(fx.expected.checksum, 16) >>> 0 }; };
  return { app, account, post, issue, submission, result: (id: string) => routePath(ROUTES.matchResult.path, { id }), join: (id: string) => routePath(ROUTES.matchJoin.path, { id }) };
}
const rows = async (table: string) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n as number;

describe('1078 match routes on PostgreSQL: races', () => {
  it('two concurrent identical submits on a bot ticket leave one result row and answer both accepted', async () => {
    const r = await rig(), a = await r.account('race-a'), fx = fixtureOf('bot-hard-win');
    const id = await r.issue(a, fx);
    const [x, y] = await Promise.all([r.post(a, r.result(id), r.submission(fx)), r.post(a, r.result(id), r.submission(fx))]);
    expect([x.statusCode, y.statusCode]).toEqual([200, 200]);
    expect(x.json()).toEqual(y.json());
    expect(await rows('match_results')).toBe(1);
  });

  it('two concurrent different logs: exactly one settles, the other answers 409 ticket-used or a replay of its own log', async () => {
    const r = await rig(), a = await r.account('race-b'), fx = fixtureOf('bot-hard-win');
    const id = await r.issue(a, fx);
    const other = { ...r.submission(fx), body: encodeInputBody(decodeFrames(fx.frames).slice(0, 4000)), length: 4000 };
    const [x, y] = await Promise.all([r.post(a, r.result(id), r.submission(fx)), r.post(a, r.result(id), other)]);
    const codes = [x.statusCode, y.statusCode].sort();
    // The good log settles; the truncated one is either refused as used (it came second) or rejected as no-finish and closes the ticket first.
    expect(codes[0] === 200 ? [200, 409] : [409, 422]).toEqual(codes);
    expect(await rows('match_results')).toBe(codes[0] === 200 ? 1 : 0);
  });

  it('online seats submitting concurrently produce one result row and a settled ticket', async () => {
    const r = await rig(), a = await r.account('race-c'), b = await r.account('race-d'), fx = fixtureOf('online-turbo-bo3');
    const id = await r.issue(a, fx);
    expect((await r.post(b, r.join(id), { version: CANONICAL_VERSION })).statusCode).toBe(200);
    const [x, y] = await Promise.all([r.post(a, r.result(id), r.submission(fx)), r.post(b, r.result(id), r.submission(fx))]);
    expect([x.statusCode, y.statusCode].sort()).toEqual([200, 202]);
    expect(await rows('match_results')).toBe(1);
    expect((await pool.query('SELECT status FROM match_tickets WHERE id=$1', [id])).rows[0].status).toBe('settled');
  });

  it('two accounts joining concurrently: exactly one wins seat 1', async () => {
    const r = await rig(), a = await r.account('race-e'), b = await r.account('race-f'), c = await r.account('race-g');
    const id = await r.issue(a, fixtureOf('online-turbo-bo3'));
    const [x, y] = await Promise.all([r.post(b, r.join(id), { version: CANONICAL_VERSION }), r.post(c, r.join(id), { version: CANONICAL_VERSION })]);
    expect([x.statusCode, y.statusCode].sort()).toEqual([200, 409]);
    expect([x, y].find(res => res.statusCode === 409)!.json()).toEqual({ error: 'ticket-taken' });
    expect((await pool.query('SELECT opponent_account_id FROM match_tickets WHERE id=$1', [id])).rows[0].opponent_account_id).toBe([b, c][[x, y].findIndex(res => res.statusCode === 200)]!.id);
  });
});
