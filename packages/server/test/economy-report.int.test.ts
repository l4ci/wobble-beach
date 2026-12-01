import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { levelFor, levelRewards, type QuestState } from '@wobble/shared/match';
import { createPool, migrate } from '../src/db';
import { reconcile, takeBaseline } from '../src/economy-reconcile';
import { pgEconomyCutover } from '../src/pg-economy-cutover';
import { ZONE, profileBody, statsBody } from './quest-fixtures';

// The reconciliation report (#1513, #1347 plan T4) on PostgreSQL. A throwaway schema, not a throwaway database: search_path
// holds only this schema, so migrate() and the report see nothing of the suite's own tables.
let admin: pg.Pool, db: pg.Pool, schemaUrl: string;
const schema = 'wobble_report_' + randomBytes(6).toString('hex');
beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  admin = createPool(process.env.DATABASE_URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(process.env.DATABASE_URL); url.searchParams.set('options', `-c search_path=${schema}`);
  schemaUrl = url.toString();
  db = createPool(schemaUrl);
  await migrate(db);
});
afterAll(async () => { await db.end(); await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); });
beforeEach(async () => { await db.query('TRUNCATE accounts CASCADE'); });

const account = async (): Promise<string> =>
  (await db.query<{ id: string }>('INSERT INTO accounts(email) VALUES($1) RETURNING id', [`r${randomBytes(4).toString('hex')}@example.com`])).rows[0]!.id;
interface Client { gold: number; xp: number; goldEarned: number; rewardLevel: number; inventory?: string[]; achClaims?: Record<string, number>; quests?: QuestState }
const docs = (pid: string, c: Client) => {
  const stats = statsBody(pid, ZONE) as Record<string, unknown>;
  return [
    { key: `profile:${pid}`, body: profileBody(pid, c.inventory ?? []), updatedAt: 1 },
    { key: `stats:${pid}`, body: { ...stats, gold: c.gold, xp: c.xp, goldEarned: c.goldEarned, rewardLevel: c.rewardLevel, ...(c.achClaims ? { achClaims: c.achClaims } : {}), quests: c.quests ?? stats.quests }, updatedAt: 1 },
  ];
};
const save = (acc: string, profiles: Record<string, Client>) => db.query(
  'INSERT INTO account_collections(account_id,revision,body) VALUES($1,1,$2) ON CONFLICT (account_id) DO UPDATE SET body=excluded.body, revision=account_collections.revision+1',
  [acc, JSON.stringify(Object.entries(profiles).flatMap(([pid, c]) => docs(pid, c)))]);
const book = (acc: string, pid: string, source: string, gold: number, xp: number, o: { ticket?: string | null; request?: string; item?: string; at?: number } = {}) => db.query(
  'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at,request_id,item_id) VALUES($1,$2,$3,$4,$5,$6,1,$9,$7,$8)',
  [acc, pid, o.ticket === undefined ? `t${randomBytes(4).toString('hex')}` : o.ticket, source, gold, xp, o.request ?? null, o.item ?? null, o.at ?? 1]);
const serverQuests = (acc: string, pid: string, state: QuestState) =>
  db.query('INSERT INTO quest_state(account_id,profile_id,state,updated_at) VALUES($1,$2,$3::jsonb,1)', [acc, pid, JSON.stringify(state)]);
const questsOf = (pid: string): QuestState => structuredClone((statsBody(pid, ZONE) as { quests: QuestState }).quests);

/** XP whose level is `level`, far enough below the next level that +40 XP crosses nothing. */
const XP = 10_000, LEVEL = levelFor(XP);

it('labels the quest gap, the achievement gap and settlement quest rows; equal numbers and held gold the client paid give no row', async () => {
  expect(levelFor(XP + 60)).toBe(LEVEL);
  const acc = await account();
  const base = questsOf('pa'), [qa, qb] = base.daily.quests;
  const A: Client = { gold: 500, xp: XP, goldEarned: 900, rewardLevel: LEVEL, quests: base };
  const B: Client = { gold: 300, xp: XP, goldEarned: 300, rewardLevel: LEVEL };
  await save(acc, { pa: A, pb: B });
  await book(acc, 'pa', 'match', 7, 3); // before the baseline: not counted
  expect(await takeBaseline(db, 1_000)).toEqual({ stored: 2, kept: 0 });

  // Server since the baseline: pa +100 match, +qb's gold as a settlement quest row (no request id, before #1501). qa is finished
  // and unclaimed on the server. pb: +100 match, 50 held gold, one purchase of 'hat' for 80.
  await book(acc, 'pa', 'match', 100, 40);
  await book(acc, 'pa', 'quest', qb!.gold, 0, { ticket: `quest:${qb!.id}` });
  const server = structuredClone(base);
  server.daily.quests[0]!.progress = qa!.target;
  server.daily.quests[1]!.progress = qb!.target; server.daily.quests[1]!.receipt = `quest:${qb!.id}`;
  await serverQuests(acc, 'pa', server);
  await book(acc, 'pb', 'match', 100, 40);
  await book(acc, 'pb', 'held', 50, 20);
  await book(acc, 'pb', 'purchase', -80, 0, { ticket: null, request: 'r1', item: 'hat' });

  // The save since the baseline: pa claimed qa and qb locally and the 20-gold tier 1 of `wins`. pb is paid exactly as the server,
  // and the client also paid the held match (it knows nothing of held tickets and pays every match award locally).
  const saved = structuredClone(base);
  for (const q of saved.daily.quests.slice(0, 2)) { q.progress = q.target; q.receipt = `quest:${q.id}`; }
  const paid = 100 + qa!.gold + qb!.gold + 20;
  await save(acc, {
    pa: { gold: 500 + paid, xp: XP + 40, goldEarned: 900 + paid, rewardLevel: LEVEL, quests: saved, achClaims: { wins: 1 } },
    pb: { gold: 300 + 100 + 50 - 80, xp: XP + 40 + 20, goldEarned: 300 + 100 + 50, rewardLevel: LEVEL, inventory: ['hat'] },
  });

  const row = (field: 'gold' | 'goldEarned') => ({
    accountId: acc, profileId: 'pa', field, client: paid, server: 100 + qb!.gold, diff: qa!.gold + 20,
    labels: ['quest-gap', 'achievement-gap', 'quest-settled'], amounts: { 'quest-gap': qa!.gold, 'achievement-gap': 20, 'quest-settled': qb!.gold },
  });
  expect(await reconcile(db)).toEqual([row('gold'), row('goldEarned')]);
});

it('marks what no label explains as unexplained, and puts the level gold and milestone items of the server XP into the client level frame', async () => {
  const acc = await account();
  let xp0 = XP; while (levelFor(xp0 + 40) === levelFor(xp0)) xp0 += 40; // the first XP from which one match reaches a level
  const L0 = levelFor(xp0), L1 = levelFor(xp0 + 40), { gold: levelGold, items: levelItems } = levelRewards(L0, L1);
  // pe: the first level from L0 on whose step grants a milestone item; the client puts the item in the save.
  let xpe = xp0; while (levelRewards(levelFor(xpe), levelFor(xpe + 40)).items.length === 0) xpe += 40;
  const E0 = levelFor(xpe), E1 = levelFor(xpe + 40), milestone = levelRewards(E0, E1);
  expect(milestone.items.length).toBeGreaterThan(0);
  await save(acc, {
    pc: { gold: 100, xp: XP, goldEarned: 100, rewardLevel: LEVEL },
    pd: { gold: 100, xp: xp0, goldEarned: 100, rewardLevel: L0 },
    pe: { gold: 100, xp: xpe, goldEarned: 100, rewardLevel: E0 },
  });
  await takeBaseline(db, 1_000);
  // pc: 60 gold in the save that the server never booked. pd: one match that reaches the next level in the client's frame; the
  // shadow balance booked its own level gold (7) in its own frame, which the report does not count.
  await book(acc, 'pd', 'match', 10, 40);
  await book(acc, 'pd', 'level', 7, 0);
  await book(acc, 'pe', 'match', 10, 40);
  await save(acc, {
    pc: { gold: 160, xp: XP, goldEarned: 160, rewardLevel: LEVEL },
    pd: { gold: 110 + levelGold, xp: xp0 + 40, goldEarned: 110 + levelGold, rewardLevel: L1, inventory: levelItems },
    pe: { gold: 110 + milestone.gold, xp: xpe + 40, goldEarned: 110 + milestone.gold, rewardLevel: E1, inventory: milestone.items },
  });
  const rows = await reconcile(db);
  expect(L1).toBe(L0 + 1);
  expect(rows).toEqual(['gold', 'goldEarned'].map(field => ({
    accountId: acc, profileId: 'pc', field, client: 60, server: 0, diff: 60, labels: ['unexplained'], amounts: { unexplained: 60 },
  })));
});

it('keeps the first baseline on a second run, adds profiles first seen later, and goes with its account', async () => {
  const acc = await account(), other = await account();
  await save(acc, { p1: { gold: 1, xp: 0, goldEarned: 1, rewardLevel: 1 } });
  await save(other, { q1: { gold: 2, xp: 0, goldEarned: 2, rewardLevel: 1 } });
  expect(await takeBaseline(db, 1_000)).toEqual({ stored: 2, kept: 0 });
  await save(acc, { p1: { gold: 50, xp: 0, goldEarned: 50, rewardLevel: 1 }, p2: { gold: 3, xp: 0, goldEarned: 3, rewardLevel: 1 } });
  expect(await takeBaseline(db, 2_000)).toEqual({ stored: 1, kept: 2 });
  const baselines = async () => (await db.query('SELECT account_id, profile_id, gold::int AS gold, taken_at::int AS taken_at FROM economy_report_baselines ORDER BY profile_id')).rows;
  expect(await baselines()).toEqual([
    { account_id: acc, profile_id: 'p1', gold: 1, taken_at: 1_000 },
    { account_id: acc, profile_id: 'p2', gold: 3, taken_at: 2_000 },
    { account_id: other, profile_id: 'q1', gold: 2, taken_at: 1_000 },
  ]);
  await db.query('DELETE FROM accounts WHERE id=$1', [acc]);
  expect(await baselines()).toEqual([{ account_id: other, profile_id: 'q1', gold: 2, taken_at: 1_000 }]);
});

/** The operator command as the api container runs it, against this schema; its stdout, or the exit code and stderr. */
function cli(...args: string[]): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, ['--import', 'tsx', 'src/economy-report.ts', ...args],
      { cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...process.env, DATABASE_URL: schemaUrl }, encoding: 'utf8', stdio: 'pipe' });
    return { code: 0, out };
  } catch (e) {
    const x = e as { status: number; stderr: string };
    return { code: x.status, out: x.stderr };
  }
}
/** A bot ticket of (acc, pid) issued at `issuedAt`, as `match_tickets` stores it. */
const matchTicket = (acc: string, pid: string, id: string, issuedAt: number) => db.query(
  `INSERT INTO match_tickets(id,account_id,profile_id,declared_loadout,declared_quest_period,mode,rules,seed,version,issued_at,expires_at)
   VALUES($1,$2,$3,'{}'::jsonb,'{}'::jsonb,'bot','{}'::jsonb,1,'v',$4,$5)`, [id, acc, pid, issuedAt, issuedAt + 60_000]);

it('1532 economy-report --late lists the late rows per profile; --write-late adds their gold and XP to the save once', async () => {
  await db.query('TRUNCATE economy_epochs CASCADE');
  try {
    const acc = await account(), A: Client = { gold: 500, xp: XP, goldEarned: 900, rewardLevel: LEVEL };
    await save(acc, { pa: A });
    const cutover = pgEconomyCutover(db);
    await cutover.open(1_000);
    await matchTicket(acc, 'pa', 'live-1', 1_500);
    expect(await cutover.close(2_000)).toEqual({ epoch: 1, written: 1 });
    const closed = (await db.query<{ revision: string; through: string; closed_at: string }>(
      `SELECT c.revision, o.written_through_id AS through, e.closed_at FROM account_collections c, economy_openings o, economy_epochs e
        WHERE c.account_id=$1 AND o.account_id=$1 AND o.profile_id='pa'`, [acc])).rows[0]!;
    expect({ through: Number(closed.through), closedAt: Number(closed.closed_at) }).toEqual({ through: 0, closedAt: 2_000 });
    // Booked after the close for the ticket issued while live; a row of a ticket issued after the close is not late.
    await book(acc, 'pa', 'match', 30, 12, { ticket: 'live-1', at: 2_100 });
    await matchTicket(acc, 'pa', 'after-1', 2_500);
    await book(acc, 'pa', 'match', 70, 20, { ticket: 'after-1', at: 2_600 });

    expect(cli('--late')).toEqual({ code: 0, out: `${acc}  pa  late  count 1  gold 30  xp 12\n`
      + 'economy-report --late: 1 profiles with late rows not yet written back (gold 30, xp 12); write them back with --write-late. late-unopened rows have no opening and are never written back.\n' });
    expect(JSON.parse(cli('--late', '--json').out)).toEqual([{ accountId: acc, profileId: 'pa', label: 'late', count: 1, gold: 30, xp: 12 }]);
    expect(cli('--late', '--write-late')).toMatchObject({ code: 1, out: expect.stringContaining('Usage:') });

    expect(cli('--write-late')).toEqual({ code: 0, out: 'economy-report --write-late: 1 profiles written back (gold 30, xp 12), 0 skipped (no longer in the save)\n' });
    const stats = async () => {
      const r = (await db.query<{ body: string; revision: string }>('SELECT body, revision FROM account_collections WHERE account_id=$1', [acc])).rows[0]!;
      const doc = (JSON.parse(r.body) as { key: string; body: { gold: number; xp: number } }[]).find(d => d.key === 'stats:pa')!;
      return { revision: Number(r.revision), gold: doc.body.gold, xp: doc.body.xp };
    };
    const paid = await stats();
    expect(paid).toEqual({ revision: Number(closed.revision) + 1, gold: 530, xp: XP + 12 });
    expect(JSON.parse(cli('--late', '--json').out)).toEqual([{ accountId: acc, profileId: 'pa', label: 'late-written', count: 1, gold: 30, xp: 12 }]);
    expect(JSON.parse(cli('--write-late', '--json').out)).toEqual({ written: 0, skipped: 0, gold: 0, xp: 0 });
    expect(await stats()).toEqual(paid);
  } finally {
    await db.query('TRUNCATE economy_epochs CASCADE');
  }
}, 60_000);

it('counts weekend gold and XP in the same report balance without doubling level rewards', async () => {
  const acc = await account();
  const base: Client = { gold: 100, xp: XP, goldEarned: 100, rewardLevel: LEVEL };
  await save(acc, { p1: base });
  await takeBaseline(db, 1000);
  await book(acc, 'p1', 'match', 10, 5);
  await book(acc, 'p1', 'streak', 2, 1);
  await book(acc, 'p1', 'weekend', 12, 6);
  await save(acc, { p1: { gold: 124, xp: XP + 12, goldEarned: 124, rewardLevel: LEVEL } });
  expect(await reconcile(db)).toEqual([]);
});
