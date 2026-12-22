import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { encodeInputBody } from '@wobble/shared/match';
import { decodeFrames, type ConformanceFixture } from '../../../tests/fixtures/conformance/conformance';
import { buildApp } from '../src/app';
import { testApp } from './test-app';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { UNREADABLE_MARKERS, declared, limits, matchStoreContract, ticket } from './match-store-contract';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { TICKETS, authDeps, fixtureOf, joinUrl, login, matchMs, request, resultUrl, startUrl, submissionOf, type Account, joinBody } from './match-http';

let pool: pg.Pool;
const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens CASCADE');

matchStoreContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); }, {
  corrupt: async (_f, id) => { await pool.query('UPDATE match_tickets SET received=$2::jsonb WHERE id=$1', [id, JSON.stringify(UNREADABLE_MARKERS)]); },
});

it('a join blocked on the ticket row reads its clock only after the row is free', async () => {
  await clean();
  const f = await accountHarness(pgStore(pool), pgAuthStore(pool)), m = f.store.matches;
  const b = await f.other(), bd = await f.store.createDevice('guest-row-lock');
  await m.issue(f.proof, f.device, ticket('rl1', 'online'), limits); // expires at 1100
  // A second connection holds the ticket row (step 3 of the lock order); the join takes its account lock, then waits for the row.
  const blocker = await pool.connect();
  let released = false, join: ReturnType<typeof m.join> | undefined;
  try {
    await blocker.query('BEGIN');
    await blocker.query("SELECT id FROM match_tickets WHERE id='rl1' FOR UPDATE");
    join = m.join(b, bd, 'rl1', { now: 1099, clock: () => (released ? 1200 : 1099), version: 'v1', serverVersion: 'v1', profileId: null, declared: declared() });
    for (let tries = 0; ; tries++) {
      const waiting = await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%match_tickets%'");
      if (waiting.rowCount) break;
      if (tries === 1000) throw new Error('the join did not reach the ticket row lock');
      await new Promise(r => setTimeout(r, 5));
    }
    released = true;
    await blocker.query('COMMIT');
  } finally { blocker.release(); }
  expect(await join).toEqual({ kind: 'expired' });
  expect(await m.read(f.proof, f.device, 'rl1')).toMatchObject({ opponentAccountId: null, joinedAt: null });
});

async function rig() {
  await clean();
  let seed = 1, skew = 0;
  const store = pgStore(pool), auth = authDeps(pgAuthStore(pool), () => Date.now() + skew);
  // The server clock runs ahead of the real one by `skew`: a local log is bounded by the wall time since its ticket (#1497).
  const app = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => seed } });
  apps.push(app);
  const account = async (name: string): Promise<Account & { id: string }> => {
    const a = await login(app, store, auth.token, name);
    return { ...a, id: (await pool.query<{ id: string }>('SELECT id FROM accounts WHERE email=$1', [`${name}@example.com`])).rows[0]!.id };
  };
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: a.headers, payload: payload as object });
  const issue = async (a: Account, fx: ConformanceFixture) => {
    seed = fx.seed;
    const res = await post(a, TICKETS, request(fx));
    expect(res.statusCode).toBe(201);
    if (fx.rules.mode !== 'online') {
      expect((await post(a, startUrl(res.json().id as string), {})).statusCode).toBe(200);   // a local log counts from its start mark (#2706)
      skew += matchMs(fx);
    }
    return res.json().id as string;
  };
  return { app, account, post, issue, submission: submissionOf, result: resultUrl, join: joinUrl };
}
const rows = async (table: string) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n as number;

describe('1078 postgres match store: a locked read behind a settlement', () => {
  it('returns the result a concurrent transaction stored while the read waited for the ticket lock', async () => {
    await clean();
    const f = await accountHarness(pgStore(pool), pgAuthStore(pool)), m = f.store.matches;
    const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
    const declared = { loadout: { skin: 'plain', parts: ['headband:gold'], color: 'Grün', ball: 'ball:white' }, questPeriod: { daily: '2026-11-19', weekly: '2026-11-16' } };
    await m.issue(f.proof, f.device, { id: 'lk1', ranked: false, profileId: null, declared, mode: 'bot', rules: { mode: 'bot', custom, turbo: false, setsMode: 1, level: 1 }, seed: 5, initialFrame: 0, version: 'v1', issuedAt: 100, expiresAt: 1100 }, 20);
    // This connection holds the ticket row. The status read queues behind it (waits on the lock), exactly as it does behind the sweep.
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM match_tickets WHERE id=$1 FOR UPDATE', ['lk1']);
      const read = m.status(f.proof, f.device, 'lk1', 200, 'v1', DEFAULT_ENDINGS);
      for (let i = 0; i < 500; i++) { // wait until the read really is blocked on the lock, no sleeping guess
        const waiting = await pool.query("SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%match_tickets%FOR UPDATE%' AND pid <> pg_backend_pid()");
        if (waiting.rowCount) break;
        if (i === 499) throw new Error('the status read never queued behind the ticket lock');
        await new Promise(r => setTimeout(r, 10));
      }
      const result = { ticketId: 'lk1', mode: 'bot', version: 'v1', winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], ticks: 100, playSeconds: 2, checksum: 123 };
      await holder.query("UPDATE match_tickets SET status='settled', closed_at=150 WHERE id=$1", ['lk1']);
      await holder.query('INSERT INTO match_results(ticket_id,mode,version,winner,result,ticks,checksum,digest,verified_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        ['lk1', 'bot', 'v1', 0, JSON.stringify(result), 100, 123, Buffer.alloc(32, 1), 150]);
      await holder.query('COMMIT');
      expect(await read).toMatchObject({ status: 'settled', result: { ticketId: 'lk1', winner: 0 } });
    } finally { holder.release(); }
  });
});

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
    expect((await r.post(b, r.join(id), joinBody())).statusCode).toBe(200);
    // The match was played: five minutes since the join, so the finished log is within the wall-clock bound.
    await pool.query('UPDATE match_tickets SET joined_at = joined_at - 300000 WHERE id=$1', [id]);
    const [x, y] = await Promise.all([r.post(a, r.result(id), r.submission(fx)), r.post(b, r.result(id), r.submission(fx))]);
    expect([x.statusCode, y.statusCode].sort()).toEqual([200, 202]);
    expect(await rows('match_results')).toBe(1);
    expect((await pool.query('SELECT status FROM match_tickets WHERE id=$1', [id])).rows[0].status).toBe('settled');
  });

  it('two accounts joining concurrently: exactly one wins seat 1', async () => {
    const r = await rig(), a = await r.account('race-e'), b = await r.account('race-f'), c = await r.account('race-g');
    const id = await r.issue(a, fixtureOf('online-turbo-bo3'));
    const [x, y] = await Promise.all([r.post(b, r.join(id), joinBody()), r.post(c, r.join(id), joinBody())]);
    expect([x.statusCode, y.statusCode].sort()).toEqual([200, 409]);
    expect([x, y].find(res => res.statusCode === 409)!.json()).toEqual({ error: 'ticket-taken' });
    expect((await pool.query('SELECT opponent_account_id FROM match_tickets WHERE id=$1', [id])).rows[0].opponent_account_id).toBe([b, c][[x, y].findIndex(res => res.statusCode === 200)]!.id);
  });
});
