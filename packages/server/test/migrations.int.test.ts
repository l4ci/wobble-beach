import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate, MigrationError } from '../src/db';
import { NOTHING_LOOKED_UP, checkedCounts } from '../src/achievement-progress';
import { LEDGER_SOURCES } from '../src/ledger';
import { leaderboardReader, type LeaderboardStore } from '../src/leaderboard';
import { readProgress } from '../src/pg-achievement-progress';
import { pgLeaderboardStore } from '../src/pg-leaderboard';
import { throwawaySchemas } from './throwaway-schema';

const REAL = fileURLToPath(new URL('../migrations/', import.meta.url));
/** Each test migrates its own empty schema: catalogue queries below filter on current_schema(), never on 'public'. */
const schemas = throwawaySchemas();
const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map(d => rm(d, { recursive: true, force: true }))); });

/** A migrations directory holding copies of the real files with the given names. */
async function dirWith(names: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wobble-migrations-')); dirs.push(dir);
  await mkdir(dir, { recursive: true });
  for (const n of names) await copyFile(REAL + n, join(dir, n));
  return dir + '/';
}
/** The reserved source list as the files before 037 write it: 037 (#1347 T1) added preopen, 042 weekend, 043 referral, 045 career. */
const BEFORE_037 = LEDGER_SOURCES.filter(x => x !== 'preopen' && x !== 'weekend' && x !== 'referral' && x !== 'career' && x !== 'first-win').sort();
/**
 * 037 (#1347 T1) recreates the source check with preopen and lands after the whole 029-034 batch (Eve is at 028, every file
 * applies in name order at the dark deploy). A test of a late file among that batch stops before 037 and applies it last.
 */
const LATER = (f: string): boolean => f >= '037';
const realFiles = async () => (await readdir(REAL)).filter(f => f.endsWith('.sql')).sort();
const one = async (pool: pg.Pool, sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows[0];

describe('migrate() on a database with data', () => {
  it('keeps rows through every migration after 001 and applies the data changes of 005, 009 and 010', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));

    await upTo('001_init.sql');
    const dev = (await one(pool, "INSERT INTO devices(secret_hash) VALUES('seed-device') RETURNING id")).id;
    await pool.query("INSERT INTO docs(device_id,key,body,updated_at) VALUES($1,'streak:1','{\"cur\":2}',10),($1,'gone',NULL,11)", [dev]);
    const docsBefore = (await pool.query('SELECT key,body,updated_at,seq FROM docs ORDER BY key')).rows;

    await upTo('004_account_deletion.sql');
    const acc = (await one(pool, "INSERT INTO accounts(email,is_admin) VALUES('admin@example.com',true) RETURNING id")).id;
    await pool.query("INSERT INTO account_login_grants(token_hash,email,expires_at) VALUES('unowned','gone@example.com',10000)");
    await pool.query("INSERT INTO account_login_grants(token_hash,email,account_id,auth_epoch,expires_at) VALUES('owned','admin@example.com',$1,0,10000)", [acc]);
    await pool.query("UPDATE devices SET account_id=$1 WHERE id=$2", [acc, dev]);

    await upTo('008_replays.sql');
    await pool.query("INSERT INTO shared_replays(id,created_at,expires_at,body) VALUES('r1',1,2,'{\"a\":[1,2,3]}')");
    await pool.query("INSERT INTO account_replays(id,account_id,created_at,summary,body) VALUES('ar1',$1,5,'{}','{\"x\":1}')", [acc]);

    const applied = await migrate(pool);
    expect(applied).toEqual(files.slice(files.indexOf('008_replays.sql') + 1));
    expect(applied).toContain('016_account_last_online.sql');
    expect(await one(pool, 'SELECT last_online_at,previous_visit_at FROM accounts WHERE id=$1', [acc])).toEqual({ last_online_at: null, previous_visit_at: null });

    expect((await pool.query('SELECT key,body,updated_at,seq FROM docs ORDER BY key')).rows).toEqual(docsBefore);
    expect(await one(pool, 'SELECT account_id FROM devices WHERE id=$1', [dev])).toEqual({ account_id: acc });
    expect(await one(pool, "SELECT is_admin,activated FROM accounts WHERE email='admin@example.com'")).toEqual({ is_admin: true, activated: true });
    expect((await pool.query('SELECT token_hash FROM account_login_grants')).rows).toEqual([]); // 005 drops ownerless grants, 009 drops unbound ones
    expect(await one(pool, "SELECT bytes, octet_length(body::text) AS n FROM shared_replays WHERE id='r1'")).toEqual({ bytes: 16, n: 16 }); // jsonb reformats the text; the size is of the stored form
    expect(await one(pool, "SELECT count(*)::int AS n FROM account_replays")).toEqual({ n: 1 });
    expect((await pool.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map(r => r.name)).toEqual(files);
    expect(await one(pool, 'SELECT count(*)::int AS n FROM schema_migrations WHERE checksum IS NULL')).toEqual({ n: 0 });
    // 013 and 014 (visits) are additive: the tables start empty, a later run changes nothing.
    expect(applied).toEqual(expect.arrayContaining(['013_visits.sql', '014_visit_daily.sql']));
    for (const t of ['visits', 'visit_events', 'visit_daily']) expect(await one(pool, `SELECT count(*)::int AS n FROM ${t}`)).toEqual({ n: 0 });
    expect(await migrate(pool)).toEqual([]);
  });

  it('drops account_snapshots in 015 and leaves account_collections rows unchanged', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));

    await upTo('014_visit_daily.sql');
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('snap@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO account_collections(account_id,body) VALUES($1,'[{\"key\":\"streak:1\",\"body\":{\"cur\":1}}]')", [acc]);
    await pool.query("INSERT INTO account_snapshots(account_id,name,body,revision) VALUES($1,'initial','[]',0)", [acc]);
    expect(await one(pool, "SELECT to_regclass('account_snapshots') AS t")).not.toEqual({ t: null });
    const before = (await pool.query('SELECT * FROM account_collections ORDER BY account_id')).rows;

    expect(await upTo('015_drop_account_snapshots.sql')).toContain('015_drop_account_snapshots.sql');
    expect(await one(pool, "SELECT to_regclass('account_snapshots') AS t")).toEqual({ t: null });
    expect((await pool.query('SELECT * FROM account_collections ORDER BY account_id')).rows).toEqual(before);
  });

  it('has no account_snapshots table after migrating an empty database', async () => {
    const pool = await schemas.fresh();
    await migrate(pool);
    expect(await one(pool, "SELECT to_regclass('account_snapshots') AS t")).toEqual({ t: null });
  });

  it('fills the checksum of rows from before the column existed, then detects an edit', async () => {
    const files = await realFiles();
    const dir = await dirWith(files);
    const pool = await schemas.fresh();
    await migrate(pool, dir);
    // The table as the previous release left it: name and time only.
    await pool.query('ALTER TABLE schema_migrations DROP COLUMN checksum');
    expect(await migrate(pool, dir)).toEqual([]);
    expect(await one(pool, 'SELECT count(*)::int AS n FROM schema_migrations WHERE checksum IS NULL')).toEqual({ n: 0 });

    await writeFile(dir + files[2], (await readFile(dir + files[2], 'utf8')) + '\n-- edited\n');
    await expect(migrate(pool, dir)).rejects.toThrow(MigrationError);
  });
});

describe('migrate() guards', () => {
  it('stops on an edited applied file, names it and applies nothing new', async () => {
    const files = await realFiles();
    const dir = await dirWith(files.slice(0, 3));
    const pool = await schemas.fresh();
    await migrate(pool, dir);
    await writeFile(dir + files[1], (await readFile(dir + files[1], 'utf8')) + '\n-- edited later\n');
    await writeFile(dir + '999_next.sql', 'CREATE TABLE should_not_exist (id int);');
    const err = await migrate(pool, dir).catch(e => e);
    expect(err).toBeInstanceOf(MigrationError);
    expect(err.file).toBe(files[1]);
    expect(err.message).toMatch(/edited after it was applied/);
    expect(await one(pool, "SELECT to_regclass('should_not_exist') AS t")).toEqual({ t: null });
    expect((await pool.query('SELECT name FROM schema_migrations')).rowCount).toBe(3);
  });

  it('rolls a failing file back, names it and keeps the earlier ones', async () => {
    const files = await realFiles();
    const dir = await dirWith(files.slice(0, 2));
    const pool = await schemas.fresh();
    await writeFile(dir + '999_bad.sql', 'CREATE TABLE half_done (id int); SELECT * FROM missing_table;');
    const err = await migrate(pool, dir).catch(e => e);
    expect(err).toBeInstanceOf(MigrationError);
    expect(err.file).toBe('999_bad.sql');
    expect(await one(pool, "SELECT to_regclass('half_done') AS t")).toEqual({ t: null });
    expect((await pool.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map(r => r.name)).toEqual(files.slice(0, 2));
  });

  it('applies each file exactly once when two pools migrate at the same time', async () => {
    const files = await realFiles();
    const a = await schemas.fresh();
    const b = schemas.another(a);
    const [first, second] = await Promise.all([migrate(a), migrate(b)]);
    expect([...first, ...second].sort()).toEqual(files);
    expect(first.length === 0 || second.length === 0).toBe(true); // the one that waited on the lock finds nothing to do
    expect((await a.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map(r => r.name)).toEqual(files);
  });
});

describe('migration 019 (match tickets and verified results)', () => {
  it('only adds its two tables: rows of the earlier tables stay, and a second run applies nothing', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo('018_account_collection_growth_base.sql');
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('m@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO account_replays(id,account_id,created_at,summary,body) VALUES('r',$1,1,'{}','{}')", [acc]);
    const tables = async () => (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name")).rows.map(r => r.table_name as string);
    const before = await tables();
    const replaysBefore = (await pool.query('SELECT * FROM account_replays')).rows;
    const accountsBefore = (await pool.query('SELECT * FROM accounts')).rows;

    expect(await upTo('019_match_verification.sql')).toEqual(['019_match_verification.sql']);
    expect((await tables()).filter(t => !before.includes(t))).toEqual(['match_results', 'match_tickets']);
    expect((await pool.query('SELECT * FROM account_replays')).rows).toEqual(replaysBefore);
    expect((await pool.query('SELECT * FROM accounts')).rows).toEqual(accountsBefore);
    expect(await upTo('019_match_verification.sql')).toEqual([]);
    expect(await upTo('019_match_verification.sql')).toEqual([]);

    // The constraints hold: a self-opponent, an opponent on a bot ticket and an unknown mode are refused.
    const insert = (id: string, mode: string, opponent: string | null) => pool.query(
      "INSERT INTO match_tickets(id,account_id,opponent_account_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period,opponent_declared_loadout,opponent_declared_quest_period) VALUES($1,$2,$3,$4,'{}',1,'v',1,2,'{}','{}',CASE WHEN $3::uuid IS NULL THEN NULL ELSE '{}'::jsonb END,CASE WHEN $3::uuid IS NULL THEN NULL ELSE '{}'::jsonb END)", [id, acc, opponent, mode]);
    await expect(insert('self', 'online', acc)).rejects.toThrow();
    await insert('plain', 'bot', null);
    await expect(insert('bad-mode', 'bots', null)).rejects.toThrow();
    await expect(insert('bad id!', 'bot', null)).rejects.toThrow();
  });
});

describe('migration 020 (match endings: checkpoints, ends, mutual state, deadline, join time, presence, markers, divergence, closing, first evidence)', () => {
  it('only adds three nullable columns and an index to match_tickets: released rows stay as they were, and a second run applies nothing', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo('019_match_verification.sql');
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('e@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO match_tickets(id,account_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period,status,pending) VALUES('t1',$1,'online','{}',1,'v',1,2,'{}','{}','open','{\"winner\":0}')", [acc]);
    await pool.query("INSERT INTO match_tickets(id,account_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period,status,closed_at) VALUES('t2',$1,'bot','{}',1,'v',1,2,'{}','{}','settled',3)", [acc]);
    await pool.query("INSERT INTO match_results(ticket_id,mode,version,winner,result,ticks,checksum,digest,verified_at) VALUES('t2','bot','v',0,'{}',10,5,'\\x00',3)");
    const columns = async () => (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='match_tickets' ORDER BY ordinal_position")).rows.map(r => r.column_name as string);
    const before = await columns();
    const ticketsBefore = (await pool.query('SELECT * FROM match_tickets ORDER BY id')).rows;
    const resultsBefore = (await pool.query('SELECT * FROM match_results')).rows;

    expect(await upTo('020_match_endings.sql')).toEqual(['020_match_endings.sql']);
    expect((await columns()).filter(c => !before.includes(c))).toEqual(['checkpoints', 'ends', 'mutual', 'due_at', 'joined_at', 'seen', 'received', 'diverged', 'closing', 'evidence_at']);
    const after = (await pool.query('SELECT * FROM match_tickets ORDER BY id')).rows;
    const added = { checkpoints: undefined, ends: undefined, mutual: undefined, due_at: undefined, joined_at: undefined, seen: undefined, received: undefined, diverged: undefined, closing: undefined, evidence_at: undefined };
    expect(after.map(r => ({ ...r, ...added }))).toEqual(ticketsBefore.map(r => ({ ...r, ...added })));
    expect(after.map(r => [r.checkpoints, r.ends, r.mutual, r.due_at, r.joined_at, r.seen, r.received, r.diverged, r.closing, r.evidence_at])).toEqual([Array(10).fill(null), Array(10).fill(null)]);
    expect((await pool.query('SELECT * FROM match_results')).rows).toEqual(resultsBefore);
    expect((await pool.query("SELECT indexname FROM pg_indexes WHERE schemaname=current_schema() AND tablename='match_tickets' AND indexname='match_tickets_due'")).rowCount).toBe(1);
    expect(await upTo('020_match_endings.sql')).toEqual([]);
    expect(await migrate(pool)).toEqual(files.slice(files.indexOf('020_match_endings.sql') + 1));
  });
});

describe('migration 021 (ranked tickets)', () => {
  it('adds one boolean column: released rows read as unranked, and a second run applies nothing', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo('020_match_endings.sql');
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('e@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO match_tickets(id,account_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period) VALUES('t1',$1,'online','{}',1,'v',1,2,'{}','{}')", [acc]);
    const columns = async () => (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='match_tickets' ORDER BY ordinal_position")).rows.map(r => r.column_name as string);
    const before = await columns();

    expect(await upTo('021_ranked_tickets.sql')).toEqual(['021_ranked_tickets.sql']);
    expect((await columns()).filter(c => !before.includes(c))).toEqual(['ranked']);
    expect(await one(pool, "SELECT ranked FROM match_tickets WHERE id='t1'")).toEqual({ ranked: false });
    expect(await upTo('021_ranked_tickets.sql')).toEqual([]);
    expect(await migrate(pool)).toEqual(files.slice(files.indexOf('021_ranked_tickets.sql') + 1));
  });
});

describe('migration 022 (ratings)', () => {
  it('only adds its table: rows of the earlier tables stay, a second run applies nothing, games cannot go negative and the row goes with the account', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo('021_ranked_tickets.sql');
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('r@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO match_tickets(id,account_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period,ranked) VALUES('t1',$1,'online','{}',1,'v',1,2,'{}','{}',true)", [acc]);
    const tables = async () => (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name")).rows.map(r => r.table_name as string);
    const before = await tables(), ticketsBefore = (await pool.query('SELECT * FROM match_tickets')).rows, accountsBefore = (await pool.query('SELECT * FROM accounts')).rows;

    expect(await upTo('022_ratings.sql')).toEqual(['022_ratings.sql']);
    expect((await tables()).filter(t => !before.includes(t))).toEqual(['ratings']);
    expect((await pool.query('SELECT * FROM match_tickets')).rows).toEqual(ticketsBefore);
    expect((await pool.query('SELECT * FROM accounts')).rows).toEqual(accountsBefore);
    expect(await upTo('022_ratings.sql')).toEqual([]);

    await expect(pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,1000,-1,1)', [acc])).rejects.toThrow(/ratings_games_check/);
    await expect(pool.query("INSERT INTO ratings(account_id,rating,games,updated_at) VALUES('00000000-0000-0000-0000-000000000000',1000,0,1)")).rejects.toThrow(/ratings_account_id_fkey/);
    await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,1020,1,1)', [acc]);
    await expect(pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,1000,0,1)', [acc])).rejects.toThrow(/ratings_pkey/);
    await pool.query('DELETE FROM accounts WHERE id=$1', [acc]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM ratings')).n).toBe(0);
    expect(await migrate(pool)).toEqual(files.slice(files.indexOf('022_ratings.sql') + 1));
  });
});

describe('migration 023 (public board entries)', () => {
  it('only adds its table: rows of the earlier tables stay, a second run applies nothing, the checks refuse partial rows and the row goes with the account', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo('020_match_endings.sql');
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('b@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO account_replays(id,account_id,created_at,summary,body) VALUES('r',$1,1,'{}','{}')", [acc]);
    // Migrations numbered between 020 and 023 land from other branches (021 ranked tickets); apply them first so only 023 is measured.
    await upTo(files[files.indexOf('023_board_entries.sql') - 1]!);
    const tables = async () => (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name")).rows.map(r => r.table_name as string);
    const before = await tables();
    const replaysBefore = (await pool.query('SELECT * FROM account_replays')).rows;
    const accountsBefore = (await pool.query('SELECT * FROM accounts')).rows;

    expect(await upTo('023_board_entries.sql')).toEqual(['023_board_entries.sql']);
    expect((await tables()).filter(t => !before.includes(t))).toEqual(['board_entries']);
    expect((await pool.query('SELECT * FROM account_replays')).rows).toEqual(replaysBefore);
    expect((await pool.query('SELECT * FROM accounts')).rows).toEqual(accountsBefore);
    expect(await upTo('023_board_entries.sql')).toEqual([]);
    expect(await upTo('023_board_entries.sql')).toEqual([]);

    const insert = (...[profile, name, country]: [string | null, string | null, string | null]) => pool.query(
      'INSERT INTO board_entries(account_id,profile_id,name,country,updated_at) VALUES($1,$2,$3,$4,1) ON CONFLICT(account_id) DO UPDATE SET profile_id=excluded.profile_id,name=excluded.name,country=excluded.country', [acc, profile, name, country]);
    // A row with only `hidden` (all three null) is fine; a partial row, a bad id, an empty or 19-unit name and a bad country are refused.
    await pool.query('INSERT INTO board_entries(account_id,hidden,updated_at) VALUES($1,true,1)', [acc]);
    for (const args of [['p', null, null], [null, 'N', 'DE'], ['p', 'N', null], ['a b', 'N', 'DE'], ['p', '', 'DE'], ['p', 'x'.repeat(19), 'DE'], ['p', 'N', 'de'], ['p', 'N', 'ZZZ']] as const)
      await expect(insert(...(args as [string | null, string | null, string | null])), JSON.stringify(args)).rejects.toThrow();
    await insert('p', 'x'.repeat(18), 'XX');
    expect((await pool.query('SELECT hidden FROM board_entries WHERE account_id=$1', [acc])).rows).toEqual([{ hidden: true }]);

    await pool.query('DELETE FROM accounts WHERE id=$1', [acc]);
    expect((await pool.query('SELECT * FROM board_entries')).rowCount).toBe(0);
  });
});

describe('migration 024 (shadow economy ledger)', () => {
  it('only adds its two tables; entries are append-only, unique per ticket, profile and source, and go with their account', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo('020_match_endings.sql');
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('l@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO match_tickets(id,account_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period,status) VALUES('t1',$1,'bot','{}',1,'v',1,2,'{}','{}','settled')", [acc]);
    // Migrations numbered between 020 and 024 land from other branches; apply them first so only 024 is measured.
    await upTo(files[files.indexOf('024_economy_ledger.sql') - 1]!);
    const tables = async () => (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name")).rows.map(r => r.table_name as string);
    const before = await tables(), ticketsBefore = (await pool.query('SELECT * FROM match_tickets')).rows;

    expect(await upTo('024_economy_ledger.sql')).toEqual(['024_economy_ledger.sql']);
    expect((await tables()).filter(t => !before.includes(t))).toEqual(['ledger_balances', 'ledger_entries']);
    expect((await pool.query('SELECT * FROM match_tickets')).rows).toEqual(ticketsBefore);
    expect(await upTo('024_economy_ledger.sql')).toEqual([]);

    const book = (source: string) => pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','t1',$2,5,10,1,3)", [acc, source]);
    await book('match');
    await expect(book('match')).rejects.toThrow();
    await expect(book('bonus')).rejects.toThrow();
    await expect(pool.query('UPDATE ledger_entries SET gold=999')).rejects.toThrow(/append-only/);
    await pool.query("INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,'p1',5,10,5,1,1,3)", [acc]);
    // The ticket may go (the other seat's account was deleted): the booking stays.
    await pool.query("DELETE FROM match_tickets WHERE id='t1'");
    expect((await one(pool, 'SELECT count(*)::int AS n FROM ledger_entries')).n).toBe(1);
    await pool.query('DELETE FROM accounts WHERE id=$1', [acc]);
    expect((await one(pool, 'SELECT (SELECT count(*) FROM ledger_entries)::int + (SELECT count(*) FROM ledger_balances)::int AS n')).n).toBe(0);
  });
});

describe('migration 025 (shop purchases)', () => {
  it('keeps ticket entries; a purchase names its request and item, no ticket; one per request id and per profile item', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo('024_economy_ledger.sql');
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('s@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','t1','match',5,10,1,3)", [acc]);
    const entriesBefore = (await pool.query('SELECT * FROM ledger_entries')).rows;
    // Migrations numbered between 024 and 025 land from other branches; apply them first so only 025 is measured.
    await upTo(files[files.indexOf('025_shop_purchases.sql') - 1]!);
    expect(await upTo('025_shop_purchases.sql')).toEqual(['025_shop_purchases.sql']);
    expect((await pool.query('SELECT * FROM ledger_entries')).rows).toEqual(entriesBefore.map(r => ({ ...r, request_id: null, item_id: null })));
    expect(await upTo('025_shop_purchases.sql')).toEqual([]);

    const entry = (ticket: string | null, source: string, request: string | null, item: string | null, gold = -60, profile = 'p1') => pool.query(
      'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,0,1,3)',
      [acc, profile, ticket, request, item, source, gold]);
    await entry(null, 'purchase', 'r1', 'cap:rot');
    await expect(entry(null, 'purchase', 'r1', 'headband:rot')).rejects.toThrow(/ledger_entries_request/);
    await expect(entry(null, 'purchase', 'r2', 'cap:rot')).rejects.toThrow(/ledger_entries_purchased_item/);
    await entry(null, 'purchase', 'r2', 'cap:rot', -60, 'p2');
    await expect(entry(null, 'purchase', null, 'cap:gelb')).rejects.toThrow(/ledger_entries_purchase/);
    await expect(entry('t2', 'purchase', 'r3', 'cap:gelb')).rejects.toThrow(/ledger_entries_purchase/);
    await expect(entry(null, 'purchase', 'r3', 'cap:gelb', 60)).rejects.toThrow(/ledger_entries_purchase/);
    await expect(entry(null, 'match', null, null, 5)).rejects.toThrow(/ledger_entries_ticket_sources/);
    await expect(entry('t2', 'level', 'r4', null, 5)).rejects.toThrow(/ledger_entries_ticket_sources/);
    await expect(entry(null, 'refund', 'r5', 'cap:gelb')).rejects.toThrow(/ledger_entries_source_check/);
    await expect(pool.query('UPDATE ledger_entries SET gold=999')).rejects.toThrow(/append-only/);
    await pool.query('DELETE FROM accounts WHERE id=$1', [acc]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM ledger_entries')).n).toBe(0);
  });
});

describe('migration 027 (online endings per account and per pair, #1339)', () => {
  it('only adds its two tables: earlier columns, constraints and rows stay, a second run applies nothing, the checks hold and rows go with either account', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo('026_quest_state.sql');
    const acc = async (email: string) => (await one(pool, 'INSERT INTO accounts(email) VALUES($1) RETURNING id', [email])).id as string;
    const [lo, hi] = [await acc('a@example.com'), await acc('b@example.com')].sort() as [string, string];
    await pool.query("INSERT INTO match_tickets(id,account_id,opponent_account_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period,ranked,closing,opponent_declared_loadout,opponent_declared_quest_period) VALUES('t1',$1,$2,'online','{}',1,'v',1,2,'{}','{}',true,'{\"rule\":6}','{}','{}')", [lo, hi]);
    const tables = async () => (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name")).rows.map(r => r.table_name as string);
    const columns = async () => (await pool.query("SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name <> ALL($1) ORDER BY 1, 2", [['account_endings', 'pair_endings']])).rows;
    const constraints = async () => (await pool.query("SELECT conrelid::regclass::text AS t, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conrelid::regclass::text <> ALL($1) ORDER BY 1, 2", [['account_endings', 'pair_endings']])).rows;
    const before = { tables: await tables(), columns: await columns(), constraints: await constraints(), tickets: (await pool.query('SELECT * FROM match_tickets')).rows, accounts: (await pool.query('SELECT * FROM accounts ORDER BY id')).rows };

    expect(await upTo('027_ending_counts.sql')).toEqual(['027_ending_counts.sql']);
    expect((await tables()).filter(t => !before.tables.includes(t))).toEqual(['account_endings', 'pair_endings']);
    expect(await columns()).toEqual(before.columns);
    expect(await constraints()).toEqual(before.constraints);
    expect((await pool.query('SELECT * FROM match_tickets')).rows).toEqual(before.tickets);
    expect((await pool.query('SELECT * FROM accounts ORDER BY id')).rows).toEqual(before.accounts);
    expect(await upTo('027_ending_counts.sql')).toEqual([]);

    const pair = (a: string, b: string, endings: number, diverged = 0, results = 0, departure = 0, suspectLo = 0, suspectHi = 0) =>
      pool.query('INSERT INTO pair_endings(account_lo,account_hi,endings,diverged,interrupted,unconfirmed,one_receipt,departure,ranked_results,suspect_lo,suspect_hi,updated_at) VALUES($1,$2,$3,$4,0,0,0,$5,$6,$7,$8,1)',
        [a, b, endings, diverged, departure, results, suspectLo, suspectHi]);
    const account = (a: string, endings: number, departure: number, results: number, suspect: number) =>
      pool.query('INSERT INTO account_endings(account_id,endings,diverged,interrupted,unconfirmed,one_receipt,departure,ranked_results,ranked_suspect,updated_at) VALUES($1,$2,0,0,0,0,$3,$4,$5,1)', [a, endings, departure, results, suspect]);
    await expect(pair(hi, lo, 1)).rejects.toThrow(/pair_endings_check/);
    await expect(pair(lo, lo, 1)).rejects.toThrow(/pair_endings_check/);
    await expect(pair(lo, hi, 1, 2)).rejects.toThrow(/pair_endings_check/);
    await expect(pair(lo, hi, -1)).rejects.toThrow(/check constraint "pair_endings_/);
    // More ranked results than endings; more suspect results than ranked results; more than the suspect wins.
    await expect(pair(lo, hi, 3, 0, 4)).rejects.toThrow(/check constraint "pair_endings_/);
    await expect(pair(lo, hi, 3, 0, 2, 3, 2, 1)).rejects.toThrow(/check constraint "pair_endings_/);
    await expect(pair(lo, hi, 3, 0, 2, 1, 1, 1)).rejects.toThrow(/check constraint "pair_endings_/);
    await expect(account(lo, 1, 1, 0, 1)).rejects.toThrow(/account_endings_check/);
    await expect(account(lo, 2, 0, 1, 1)).rejects.toThrow(/account_endings_check/);
    await expect(pool.query("INSERT INTO account_endings(account_id,endings,diverged,interrupted,unconfirmed,one_receipt,departure,ranked_results,ranked_suspect,updated_at) VALUES('00000000-0000-0000-0000-000000000000',1,0,0,0,0,0,0,0,1)")).rejects.toThrow(/account_endings_account_id_fkey/);
    await pair(lo, hi, 3, 1, 2, 1, 0, 1);
    await expect(pair(lo, hi, 1)).rejects.toThrow(/pair_endings_pkey/);
    for (const a of [lo, hi]) await account(a, 3, 1, 2, a === hi ? 1 : 0);
    await pool.query('DELETE FROM accounts WHERE id=$1', [hi]);
    expect(await one(pool, 'SELECT (SELECT count(*)::int FROM account_endings) AS a, (SELECT count(*)::int FROM pair_endings) AS p')).toEqual({ a: 1, p: 0 });
    expect(await migrate(pool)).toEqual(files.slice(files.indexOf('027_ending_counts.sql') + 1));
  });
});

describe('migration 028 (each seat\'s rating step per ranked ticket, #1424)', () => {
  it('only adds its table: earlier columns, constraints and rows stay, a second run applies nothing, the checks hold and rows go with the account', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo('027_ending_counts.sql');
    const acc = async (email: string) => (await one(pool, 'INSERT INTO accounts(email) VALUES($1) RETURNING id', [email])).id as string;
    const [a, b] = [await acc('a@example.com'), await acc('b@example.com')];
    await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,1020,1,1),($2,980,1,1)', [a, b]);
    const tables = async () => (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name")).rows.map(r => r.table_name as string);
    const columns = async () => (await pool.query("SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name <> 'rating_changes' ORDER BY 1, 2")).rows;
    const constraints = async () => (await pool.query("SELECT conrelid::regclass::text AS t, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conrelid::regclass::text <> 'rating_changes' ORDER BY 1, 2")).rows;
    const before = { tables: await tables(), columns: await columns(), constraints: await constraints(), ratings: (await pool.query('SELECT * FROM ratings ORDER BY account_id')).rows, accounts: (await pool.query('SELECT * FROM accounts ORDER BY id')).rows };

    expect(await upTo('028_rating_changes.sql')).toEqual(['028_rating_changes.sql']);
    expect((await tables()).filter(t => !before.tables.includes(t))).toEqual(['rating_changes']);
    expect(await columns()).toEqual(before.columns);
    expect(await constraints()).toEqual(before.constraints);
    expect((await pool.query('SELECT * FROM ratings ORDER BY account_id')).rows).toEqual(before.ratings);
    expect((await pool.query('SELECT * FROM accounts ORDER BY id')).rows).toEqual(before.accounts);
    expect(await upTo('028_rating_changes.sql')).toEqual([]);

    const step = (account: string, ticket: string, ratingBefore: number | null, after: number | null, games: number | null) =>
      pool.query('INSERT INTO rating_changes(ticket_id,account_id,rating_before,rating_after,games,created_at) VALUES($1,$2,$3,$4,$5,1)', [ticket, account, ratingBefore, after, games]);
    // A rated step has all three values, an unrated (held) step none; a partial row or a step without a game is refused.
    await step(a, 't1', 1000, 1020, 1);
    await step(b, 't1', 1000, 980, 1);
    await step(a, 't2', null, null, null);
    await expect(step(a, 't3', 1000, null, null)).rejects.toThrow(/rating_changes_check/);
    await expect(step(a, 't3', null, null, 1)).rejects.toThrow(/rating_changes_check/);
    await expect(step(a, 't3', 1000, 1020, 0)).rejects.toThrow(/rating_changes_games_check/);
    await expect(step(a, 't1', 1000, 1020, 1)).rejects.toThrow(/rating_changes_pkey/);
    await expect(step('00000000-0000-0000-0000-000000000000', 't1', 1000, 1020, 1)).rejects.toThrow(/rating_changes_account_id_fkey/);
    // No foreign key to the ticket: deleting one account removes its steps, the other seat keeps its own.
    await pool.query('DELETE FROM accounts WHERE id=$1', [a]);
    expect((await pool.query('SELECT account_id, ticket_id FROM rating_changes')).rows).toEqual([{ account_id: b, ticket_id: 't1' }]);
    expect(await migrate(pool)).toEqual(files.slice(files.indexOf('028_rating_changes.sql') + 1));
  });
});

/** Columns, constraints, indexes and triggers of the test's schema, ordered by name: equal schemas compare equal whatever order built them. */
async function schemaOf(pool: pg.Pool) {
  const rows = async (sql: string) => (await pool.query(sql)).rows;
  return {
    columns: await rows("SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema=current_schema() ORDER BY table_name, column_name"),
    constraints: await rows("SELECT conrelid::regclass::text AS tab, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE connamespace=current_schema()::regnamespace ORDER BY tab, conname"),
    // indexdef always names the table with its schema; strip it so two throwaway schemas compare equal.
    indexes: await rows("SELECT tablename, indexname, replace(indexdef, current_schema() || '.', '') AS indexdef FROM pg_indexes WHERE schemaname=current_schema() ORDER BY tablename, indexname"),
    triggers: await rows("SELECT tgrelid::regclass::text AS tab, tgname FROM pg_trigger JOIN pg_class c ON c.oid=tgrelid WHERE NOT tgisinternal AND c.relnamespace=current_schema()::regnamespace ORDER BY tab, tgname"),
  };
}

// Production order (maintainer decision on #1331): main ships 024-026 before milestone M02 lands, so production applies 021 and 022
// (and 023) to a database that already holds the later files. migrate() applies every missing file in name order; this checks that
// the result has the same schema as a database built in name order, and that rows from before survive.
describe('migration order of milestone M02 on production (021 and 022 after 024-026)', () => {
  const held = {
    // 027 (#1339) and 028 (#1424) ship with milestone M02, so production applies them with 021-023.
    'main today (024-026)': (f: string) => f < '021' || (f >= '024' && f < '027'),
    'brief of #1333 (023-026)': (f: string) => f < '021' || (f >= '023' && f < '027'),
  };
  it.each(Object.entries(held))('applies the missing files onto a database that holds %s and ends with the name-order schema', async (_label, holds) => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const before = files.filter(holds), missing = files.filter(f => !holds(f));
    expect(missing).toEqual(expect.arrayContaining(['021_ranked_tickets.sql', '022_ratings.sql', '027_ending_counts.sql', '028_rating_changes.sql']));
    expect(await migrate(pool, await dirWith(before))).toEqual(before);
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('m@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO match_tickets(id,account_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period) VALUES('t1',$1,'online','{}',1,'v',1,2,'{}','{}')", [acc]);
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','t1','match',5,10,1,3)", [acc]);
    const entries = (await pool.query('SELECT * FROM ledger_entries')).rows;

    expect(await migrate(pool)).toEqual(missing);
    expect(await migrate(pool)).toEqual([]);
    expect(await one(pool, "SELECT ranked FROM match_tickets WHERE id='t1'")).toEqual({ ranked: false });
    expect((await pool.query('SELECT * FROM ledger_entries')).rows).toEqual(entries);
    await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,1020,1,1)', [acc]);

    const reference = await schemas.fresh();
    expect(await migrate(reference)).toEqual(files);
    expect(await schemaOf(pool)).toEqual(await schemaOf(reference));
    expect((await pool.query('SELECT name FROM schema_migrations ORDER BY name')).rows).toEqual(files.map(name => ({ name })));
  });
});

describe('migration 029 (achievement claims)', () => {
  /** The sources the check allows, read back from the catalogue. */
  const allowed = async (pool: pg.Pool): Promise<string[]> => {
    const def = (await one(pool, "SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conname='ledger_entries_source_check'")).d as string;
    return [...def.matchAll(/'([a-z-]+)'/g)].map(m => m[1]!).sort();
  };

  it('keeps every entry; the check holds the full reserved list (LEDGER_SOURCES); a claim names its receipt and request, positive gold', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo(files[files.indexOf('029_achievement_claims.sql') - 1]!);
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('a@example.com') RETURNING id")).id;
    const entry = (ticket: string | null, source: string, request: string | null, item: string | null, gold: number, xp = 0) => pool.query(
      'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,3)',
      [acc, 'p1', ticket, request, item, source, gold, xp]);
    await entry('t1', 'match', null, null, 5, 10);
    await entry(null, 'purchase', 'r1', 'cap:rot', -60);
    await entry('quest:d1', 'quest', null, null, 30);
    const entriesBefore = (await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows;
    expect(await upTo('029_achievement_claims.sql')).toEqual(['029_achievement_claims.sql']);
    expect((await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows).toEqual(entriesBefore);
    expect(await upTo('029_achievement_claims.sql')).toEqual([]);
    expect(await allowed(pool)).toEqual(BEFORE_037);

    await entry('achievement:games:1', 'achievement', 'r2', null, 20);
    await expect(entry('achievement:games:1', 'achievement', 'r3', null, 20)).rejects.toThrow(/ledger_entries_ticket_id_account_id_profile_id_source_key/);
    await expect(entry('achievement:games:2', 'achievement', 'r1', null, 50)).rejects.toThrow(/ledger_entries_request/);
    await expect(entry(null, 'achievement', 'r4', null, 50)).rejects.toThrow(/ledger_entries_achievement/);
    await expect(entry('achievement:games:2', 'achievement', null, null, 50)).rejects.toThrow(/ledger_entries_achievement/);
    await expect(entry('achievement:games:2', 'achievement', 'r4', 'cap:rot', 50)).rejects.toThrow(/ledger_entries_achievement/);
    await expect(entry('achievement:games:2', 'achievement', 'r4', null, 0)).rejects.toThrow(/ledger_entries_achievement/);
    await expect(entry('achievement:games:2', 'achievement', 'r4', null, 50, 5)).rejects.toThrow(/ledger_entries_achievement/);
    await expect(entry('t2', 'refund', null, null, 5)).rejects.toThrow(/ledger_entries_source_check/);
    await pool.query('DELETE FROM accounts WHERE id=$1', [acc]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM ledger_entries')).n).toBe(0);
  });

  it('gives the same check when a later source migration ran first: 029 after a file that already widened the list', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    // A stand-in for 031 (#1346) applied before 029, as a database that ran a #1346 branch early sees them: the full list.
    const dir = await dirWith(files.filter(f => f < '029_achievement_claims.sql'));
    const sql = (await readFile(REAL + '029_achievement_claims.sql', 'utf8')).split('\n').filter(l => /source_check/.test(l)).join('\n');
    await writeFile(join(dir, '028_zz_reserved_list.sql'), sql + '\n');
    await migrate(pool, dir);
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('b@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','tour:1','tournament',60,0,1,3)", [acc]);
    await copyFile(REAL + '029_achievement_claims.sql', join(dir, '029_achievement_claims.sql'));
    expect(await migrate(pool, dir)).toEqual(['029_achievement_claims.sql']);
    expect(await allowed(pool)).toEqual(BEFORE_037);
    expect((await one(pool, "SELECT count(*)::int AS n FROM ledger_entries WHERE source='tournament'")).n).toBe(1);
  });
});

describe('migration 032 (held match gold, #1445)', () => {
  /** The sources the check allows, read back from the catalogue. */
  const allowed = async (pool: pg.Pool): Promise<string[]> => {
    const def = (await one(pool, "SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conname='ledger_entries_source_check'")).d as string;
    return [...def.matchAll(/'([a-z-]+)'/g)].map(m => m[1]!).sort();
  };
  it('keeps every entry; the check holds the full reserved list with held; a held row names its ticket, no request, no item', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    // Migrations numbered before 032 land from other branches; apply them first so only 032 is measured.
    await upTo(files[files.indexOf('032_held_match_gold.sql') - 1]!);
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('h@example.com') RETURNING id")).id;
    const entry = (ticket: string | null, source: string, request: string | null = null, item: string | null = null, gold = 5) => pool.query(
      'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,0,1,3)',
      [acc, 'p1', ticket, request, item, source, gold]);
    await entry('t1', 'match');
    await entry(null, 'purchase', 'r1', 'cap:rot', -60);
    await entry('quest:d1', 'quest', null, null, 30);
    const entriesBefore = (await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows;
    // 029 already writes the full reserved list with held; 032 adds the shape check of a held row.
    const heldCheck = async () => (await one(pool, "SELECT count(*)::int AS n FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conname='ledger_entries_held'")).n;
    expect(await heldCheck()).toBe(0);
    expect(await upTo('032_held_match_gold.sql')).toEqual(['032_held_match_gold.sql']);
    expect((await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows).toEqual(entriesBefore);
    expect(await upTo('032_held_match_gold.sql')).toEqual([]);
    expect(await allowed(pool)).toEqual(['achievement', 'afk', 'departure', 'held', 'level', 'match', 'purchase', 'quest', 'streak', 'tournament']);
    expect(await heldCheck()).toBe(1);

    await entry('t2', 'held', null, null, 12);
    await expect(entry('t2', 'held')).rejects.toThrow(/ledger_entries_ticket_id_account_id_profile_id_source_key/);
    await expect(entry(null, 'held', 'r2')).rejects.toThrow(/ledger_entries_held/);
    await expect(entry('t3', 'held', 'r3')).rejects.toThrow(/ledger_entries_held/);
    await expect(entry('t3', 'held', null, 'cap:rot')).rejects.toThrow(/ledger_entries_held/);
    await pool.query('DELETE FROM accounts WHERE id=$1', [acc]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM ledger_entries')).n).toBe(0);
  });
  it('allows held after every migration in name order, whichever file recreates the check last', async () => {
    // 029 (#1409, on main), 030 and 031 (other branches) each recreate the source check; the last file in name order decides it
    // (042 since #1705, which adds weekend).
    const files = await realFiles();
    const pool = await schemas.fresh();
    expect(await migrate(pool, await dirWith(files))).toEqual(files);
    expect(await allowed(pool)).toEqual([...LEDGER_SOURCES].sort());
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('o@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','t1','held',5,0,1,3)", [acc]);
  });
});

describe('migration 033 (achievement progress)', () => {
  it('only adds its table and two ticket indexes: earlier rows stay, a second run applies nothing, the checks hold and rows go with the account', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo(files[files.indexOf('033_achievement_progress.sql') - 1]!);
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('p@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO match_tickets(id,account_id,profile_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period) VALUES('t1',$1,'p1','bot','{}',1,'v',1,2,'{}','{}')", [acc]);
    const tables = async () => (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name")).rows.map(r => r.table_name as string);
    const before = await tables(), tickets = (await pool.query('SELECT * FROM match_tickets')).rows;

    expect(await upTo('033_achievement_progress.sql')).toEqual(['033_achievement_progress.sql']);
    expect((await tables()).filter(t => !before.includes(t))).toEqual(['achievement_progress']);
    expect((await pool.query('SELECT * FROM match_tickets')).rows).toEqual(tickets);
    expect((await pool.query("SELECT indexname FROM pg_indexes WHERE schemaname=current_schema() AND tablename='match_tickets' AND indexname LIKE '%profile_issued' ORDER BY 1")).rows.map(r => r.indexname))
      .toEqual(['match_tickets_opponent_profile_issued', 'match_tickets_profile_issued']);
    expect(await upTo('033_achievement_progress.sql')).toEqual([]);

    const row = (counters: string | null, through: number | null, throughId: string | null, baseline: [string, string, string, number] | null) => pool.query(
      'INSERT INTO achievement_progress(account_id,profile_id,counters,counted_through,counted_through_id,baseline_stats,baseline_inventory,baseline_claims,baseline_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,1)',
      [acc, `p${Math.random()}`, counters, through, throughId, ...(baseline ?? [null, null, null, null])]);
    await row(null, null, null, null);
    await row('{"games":1}', 5, 't1', null);
    await row(null, null, null, ['{}', '[]', '{}', 3]);
    await expect(row('{"games":1}', null, null, null)).rejects.toThrow(/achievement_progress_counters/);
    await expect(row(null, 5, 't1', null)).rejects.toThrow(/achievement_progress_counters/);
    await expect(row('{"games":1}', 5, null, null)).rejects.toThrow(/achievement_progress_counters/);
    await expect(row(null, null, null, ['{}', '[]', '{}', null as unknown as number])).rejects.toThrow(/achievement_progress_baseline/);
    await pool.query('DELETE FROM accounts WHERE id=$1', [acc]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM achievement_progress')).n).toBe(0);
  });
});

describe('migration 031 (side-correct local tickets and the tournament podium, #1346)', () => {
  const SEAT = '031_tournament_award.sql';
  /** A ticket row with the given seats; `declared` follows 019's third check (an opponent account and its claim come together). */
  const ticket = (pool: pg.Pool, id: string, mode: string, account: string, profile: string | null, opponent: string | null, opponentProfile: string | null) => pool.query(
    `INSERT INTO match_tickets(id,account_id,profile_id,opponent_account_id,opponent_profile_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period,opponent_declared_loadout,opponent_declared_quest_period)
     VALUES($1,$2,$3,$4,$5,$6,'{}',1,'v',1,2,'{}','{}',CASE WHEN $4::uuid IS NULL THEN NULL ELSE '{}'::jsonb END,CASE WHEN $4::uuid IS NULL THEN NULL ELSE '{}'::jsonb END)`,
    [id, account, profile, opponent, opponentProfile, mode]);

  it('019 refuses a local second profile of the account; 031 allows exactly that and keeps the online rule', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < SEAT)));
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('s1@example.com') RETURNING id")).id;
    const b = (await one(pool, "INSERT INTO accounts(email) VALUES('s2@example.com') RETURNING id")).id;
    await expect(ticket(pool, 'before', '2p', a, 'p1', a, 'p2')).rejects.toThrow(/match_tickets_check/);

    expect(await migrate(pool, await dirWith(files.filter(f => f < SEAT)))).toEqual([]);
    expect(await migrate(pool)).toEqual(files.filter(f => f >= SEAT));
    await ticket(pool, 'two', '2p', a, 'p1', a, 'p2');
    await ticket(pool, 'guest', '2p', a, null, a, 'p1');
    await ticket(pool, 'tour', 'tournament', a, 'p1', a, 'p2');
    await ticket(pool, 'bot', 'bot', a, 'p1', null, null);
    await ticket(pool, 'online', 'online', a, 'p1', b, 'p1');
    await expect(ticket(pool, 'same', '2p', a, 'p1', a, 'p1')).rejects.toThrow(/match_tickets_local_seat/);
    await expect(ticket(pool, 'noprofile', '2p', a, 'p1', a, null)).rejects.toThrow(/match_tickets_local_seat/);
    await expect(ticket(pool, 'botseat', 'bot', a, 'p1', a, 'p2')).rejects.toThrow(/match_tickets_local_seat/);
    await expect(ticket(pool, 'ownonline', 'online', a, 'p1', a, 'p2')).rejects.toThrow(/match_tickets_opponent_other/);
    await expect(ticket(pool, 'botb', 'bot', a, 'p1', b, 'p1')).rejects.toThrow(/match_tickets_local_seat/);
    await expect(pool.query("INSERT INTO match_tickets(id,account_id,opponent_account_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period) VALUES('half',$1,$1,'2p','{}',1,'v',1,2,'{}','{}')", [a])).rejects.toThrow(/violates check constraint/);
  });

  it('adds the podium table and shape check: a row per ticket, gone with its ticket and its account; a podium entry has positive gold, a receipt, no request, no item, no XP', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith(files));
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('t1@example.com') RETURNING id")).id;
    await ticket(pool, 't1', 'tournament', a, 'p1', null, null);
    await ticket(pool, 't2', 'tournament', a, 'p1', null, null);
    const row = (id: string, receipt = 'tournament:t2') => pool.query('INSERT INTO tournament_matches(ticket_id,account_id,receipt,registered_at) VALUES($1,$2,$3,5)', [id, a, receipt]);
    await row('t1');
    await row('t2');
    await expect(row('t1', 'tournament:other')).rejects.toThrow(/tournament_matches_pkey/);
    await expect(row('nothing')).rejects.toThrow(/tournament_matches_ticket_id_fkey/);
    const entry = (ticketId: string | null, request: string | null, item: string | null, gold: number, xp: number) => pool.query(
      "INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1',$2,$3,$4,'tournament',$5,$6,1,3)", [a, ticketId, request, item, gold, xp]);
    await entry('tournament:t2', null, null, 60, 0);
    await expect(entry('tournament:t2', null, null, 60, 0)).rejects.toThrow(/ledger_entries_ticket_id_account_id_profile_id_source_key/);
    await expect(entry(null, null, null, 60, 0)).rejects.toThrow(/ledger_entries_tournament/);
    await expect(entry('tournament:t3', 'r1', null, 60, 0)).rejects.toThrow(/ledger_entries_tournament/);
    await expect(entry('tournament:t3', null, 'cap:rot', 60, 0)).rejects.toThrow(/ledger_entries_tournament/);
    await expect(entry('tournament:t3', null, null, 0, 0)).rejects.toThrow(/ledger_entries_tournament/);
    await expect(entry('tournament:t3', null, null, 60, 5)).rejects.toThrow(/ledger_entries_tournament/);
    await pool.query("DELETE FROM match_tickets WHERE id='t1'");
    expect((await pool.query('SELECT ticket_id FROM tournament_matches')).rows).toEqual([{ ticket_id: 't2' }]);
    await pool.query('DELETE FROM accounts WHERE id=$1', [a]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM tournament_matches')).n).toBe(0);
  });

  it('production order: every other file first, 031 after 032 and 033, gives the name-order schema and every ledger source writes', async () => {
    const files = await realFiles();
    expect(files.filter(f => f > SEAT)).toEqual(expect.arrayContaining(['032_held_match_gold.sql', '033_achievement_progress.sql']));
    const pool = await schemas.fresh();
    const before = files.filter(f => f !== SEAT && !LATER(f));
    expect(await migrate(pool, await dirWith(before))).toEqual(before);
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('o1@example.com') RETURNING id")).id;
    await ticket(pool, 'keep', '2p', a, 'p1', null, null);
    expect(await migrate(pool)).toEqual([SEAT, ...files.filter(LATER)]);
    expect(await migrate(pool)).toEqual([]);
    await ticket(pool, 'after', '2p', a, 'p1', a, 'p2');

    const reference = await schemas.fresh();
    expect(await migrate(reference)).toEqual(files);
    expect(await schemaOf(pool)).toEqual(await schemaOf(reference));
    const defs = async (p: pg.Pool) => (await p.query("SELECT conrelid::regclass::text AS t, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid IN ('match_tickets'::regclass,'ledger_entries'::regclass) ORDER BY 1, 2")).rows;
    expect(await defs(pool)).toEqual(await defs(reference));

    // One insert per reserved source, each in the shape its own check asks for.
    const shapes: Record<(typeof LEDGER_SOURCES)[number], [ticket: string | null, request: string | null, item: string | null, gold: number, xp: number]> = {
      match: ['m1', null, null, 5, 10], afk: ['m2', null, null, 5, 10], departure: ['m3', null, null, 5, 10], streak: ['m4', null, null, 5, 10], level: ['m5', null, null, 5, 0],
      purchase: [null, 'r1', 'cap:rot', -60, 0], quest: ['quest:d1', null, null, 30, 0], achievement: ['achievement:games:1', 'r2', null, 20, 0],
      tournament: ['tournament:t2', null, null, 60, 0], held: ['m6', null, null, 5, 10], preopen: ['m7', null, null, 5, 10], weekend: ['m8', null, null, 5, 10],
      referral: ['referral:x1', 'referral/x1', null, 200, 0], career: ['career:sunny', null, null, 40, 0], 'first-win': ['first-win', null, null, 100, 0],
    };
    for (const source of LEDGER_SOURCES) {
      const [t, request, item, gold, xp] = shapes[source];
      await pool.query('INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,3)', [a, 'p1', t, request, item, source, gold, xp]);
    }
    expect((await one(pool, 'SELECT count(*)::int AS n FROM ledger_entries')).n).toBe(LEDGER_SOURCES.length);
    expect(Object.keys(shapes).sort()).toEqual([...LEDGER_SOURCES].sort());
    // The earlier ticket row of 019's shape survived.
    expect((await one(pool, "SELECT count(*)::int AS n FROM match_tickets WHERE id='keep'")).n).toBe(1);
  });

  it('is idempotent as a script: its statements run a second time and leave the schema as it was', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => !LATER(f))));
    const once = await schemaOf(pool);
    await pool.query(await readFile(REAL + SEAT, 'utf8'));
    expect(await schemaOf(pool)).toEqual(once);
  });
});

describe('migration 034 (server-issued tournament brackets, #1497)', () => {
  const BRACKETS = '034_tournament_brackets.sql';
  const ticket = (pool: pg.Pool, id: string, mode: string, account: string, bracket: string | null) => pool.query(
    `INSERT INTO match_tickets(id,account_id,profile_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period,bracket_id) VALUES($1,$2,'p1',$3,'{}',1,'v',1,2,'{}','{}',$4)`, [id, account, mode, bracket]);
  const bracket = (pool: pg.Pool, id: string, account: string, format = 'single', players = 4, paid: [number, string, string] | [null, null, null] = [null, null, null]) => pool.query(
    'INSERT INTO tournament_brackets(id,account_id,format,players,issued_at,paid_at,paid_profile_id,final_ticket_id) VALUES($1,$2,$3,$4,1,$5,$6,$7)', [id, account, format, players, ...paid]);

  it('adds the bracket table and the ticket column: a bracket per account, a tournament ticket names one, both go with it and with the account', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < BRACKETS)));
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('b1@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO match_tickets(id,account_id,profile_id,mode,rules,seed,version,issued_at,expires_at,declared_loadout,declared_quest_period) VALUES('old',$1,'p1','tournament','{}',1,'v',1,2,'{}','{}')", [a]);

    expect(await migrate(pool)).toEqual(files.filter(f => f >= BRACKETS));
    expect(await migrate(pool)).toEqual([]);
    // The ticket issued before 034 has no bracket and stays valid.
    expect((await one(pool, "SELECT bracket_id FROM match_tickets WHERE id='old'")).bracket_id).toBeNull();

    await bracket(pool, 'b1', a);
    await bracket(pool, 'b2', a, 'double', 64);
    await bracket(pool, 'b3', a, 'single', 3, [5, 'p1', 't2']);
    await expect(bracket(pool, 'b1', a)).rejects.toThrow(/tournament_brackets_pkey/);
    await expect(bracket(pool, 'bx', a, 'triple')).rejects.toThrow(/tournament_brackets_format_check/);
    await expect(bracket(pool, 'bx', a, 'single', 2)).rejects.toThrow(/tournament_brackets_players_check/);
    await expect(bracket(pool, 'bx', a, 'single', 65)).rejects.toThrow(/tournament_brackets_players_check/);
    // Who was paid and for which final come together with the time.
    for (const paid of [[5, null, null], [null, 'p1', null], [null, null, 't2'], [5, 'p1', null]]) {
      await expect(pool.query('INSERT INTO tournament_brackets(id,account_id,format,players,issued_at,paid_at,paid_profile_id,final_ticket_id) VALUES($1,$2,$3,$4,1,$5,$6,$7)', ['bp', a, 'single', 4, ...paid])).rejects.toThrow(/tournament_brackets_paid/);
    }
    await expect(pool.query("INSERT INTO tournament_brackets(id,account_id,format,players,issued_at) VALUES('bn','00000000-0000-0000-0000-000000000000','single',4,1)")).rejects.toThrow(/tournament_brackets_account_id_fkey/);

    await ticket(pool, 't1', 'tournament', a, 'b1');
    await ticket(pool, 't2', 'tournament', a, 'b1');
    await ticket(pool, 'plain', 'tournament', a, null);
    await ticket(pool, 'bot', 'bot', a, null);
    await expect(ticket(pool, 'botb', 'bot', a, 'b1')).rejects.toThrow(/match_tickets_bracket_mode/);
    await expect(ticket(pool, 'twob', '2p', a, 'b1')).rejects.toThrow(/match_tickets_bracket_mode/);
    await expect(ticket(pool, 'ghost', 'tournament', a, 'nothing')).rejects.toThrow(/match_tickets_bracket_id_fkey/);
    expect((await one(pool, "SELECT count(*)::int AS n FROM match_tickets WHERE bracket_id='b1'")).n).toBe(2);

    // 031's table is superseded, not dropped.
    expect((await one(pool, "SELECT to_regclass('tournament_matches')::text AS t")).t).toBe('tournament_matches');
    await pool.query("DELETE FROM tournament_brackets WHERE id='b1'");
    expect((await pool.query("SELECT id FROM match_tickets WHERE id IN ('t1','t2')")).rows).toEqual([]);
    expect((await pool.query("SELECT id FROM match_tickets WHERE id IN ('plain','bot')")).rowCount).toBe(2);
    await pool.query('DELETE FROM accounts WHERE id=$1', [a]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM tournament_brackets')).n).toBe(0);
  });

  it('is idempotent as a script: its statements run a second time and leave the schema as it was', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith(files));
    const once = await schemaOf(pool);
    await pool.query(await readFile(REAL + BRACKETS, 'utf8'));
    expect(await schemaOf(pool)).toEqual(once);
  });
});

describe('migration 030 (quest claims, #1408 AC-5)', () => {
  const CLAIMS = '030_quest_claims.sql';
  const allowed = async (pool: pg.Pool): Promise<string[]> => {
    const def = (await one(pool, "SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conname='ledger_entries_source_check'")).d as string;
    return [...def.matchAll(/'([a-z-]+)'/g)].map(m => m[1]!).sort();
  };
  const quest = (pool: pg.Pool, a: string, ticket: string | null, request: string | null, item: string | null, gold: number, xp = 0) => pool.query(
    "INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1',$2,$3,$4,'quest',$5,$6,1,3)", [a, ticket, request, item, gold, xp]);

  it('keeps settlement quest rows; a claim row names its receipt and request, positive gold, no XP, no item; once per receipt and per request', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < CLAIMS)));
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('q1@example.com') RETURNING id")).id;
    await quest(pool, a, 'quest:p1:daily:2026-11-24:A', null, null, 10);
    // 026's shape: a quest row carries no request id.
    await expect(quest(pool, a, 'quest:p1:daily:2026-11-24:B', 'r0', null, 10)).rejects.toThrow(/ledger_entries_quest/);
    const before = (await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows;
    expect(await migrate(pool, await dirWith(files.filter(f => f <= CLAIMS)))).toEqual([CLAIMS]);
    expect((await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows).toEqual(before);
    expect(await allowed(pool)).toEqual(BEFORE_037);

    await quest(pool, a, 'quest:p1:daily:2026-11-25:A', 'r1', null, 10);
    await expect(quest(pool, a, 'quest:p1:daily:2026-11-25:A', 'r2', null, 10)).rejects.toThrow(/ledger_entries_ticket_id_account_id_profile_id_source_key/);
    await expect(quest(pool, a, 'quest:p1:daily:2026-11-25:B', 'r1', null, 10)).rejects.toThrow(/ledger_entries_request/);
    await expect(quest(pool, a, null, 'r3', null, 10)).rejects.toThrow(/ledger_entries_quest/);
    await expect(quest(pool, a, 'quest:p1:daily:2026-11-25:B', 'r3', 'cap:rot', 10)).rejects.toThrow(/ledger_entries_quest/);
    await expect(quest(pool, a, 'quest:p1:daily:2026-11-25:B', 'r3', null, 0)).rejects.toThrow(/ledger_entries_quest/);
    await expect(quest(pool, a, 'quest:p1:daily:2026-11-25:B', 'r3', null, 10, 5)).rejects.toThrow(/ledger_entries_quest/);
    await pool.query('DELETE FROM accounts WHERE id=$1', [a]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM ledger_entries')).n).toBe(0);
  });

  it('both orders give the name-order schema: 030 between 029 and 031 on a fresh database, and after 031 to 033 on production', async () => {
    const files = await realFiles();
    expect(files.filter(f => f > CLAIMS)).toEqual(expect.arrayContaining(['031_tournament_award.sql', '032_held_match_gold.sql', '033_achievement_progress.sql']));
    const reference = await schemas.fresh();
    expect(await migrate(reference)).toEqual(files);
    // Production: every other file is applied, then 030 arrives with rows of every reserved source in the ledger.
    const pool = await schemas.fresh();
    const others = files.filter(f => f !== CLAIMS && !LATER(f));
    expect(await migrate(pool, await dirWith(others))).toEqual(others);
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('q2@example.com') RETURNING id")).id;
    const rows: [string, string | null, string | null, string | null, number, number][] = [
      ['match', 'm1', null, null, 5, 10], ['held', 'm2', null, null, 5, 10], ['purchase', null, 'r1', 'cap:rot', -60, 0],
      ['quest', 'quest:p1:daily:2026-11-24:A', null, null, 10, 0], ['achievement', 'achievement:games:1', 'r2', null, 20, 0], ['tournament', 'tournament:t1', null, null, 60, 0],
    ];
    for (const [source, t, request, item, gold, xp] of rows) {
      await pool.query('INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,3)', [a, 'p1', t, request, item, source, gold, xp]);
    }
    const before = (await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows;
    expect(await migrate(pool)).toEqual([CLAIMS, ...files.filter(LATER)]);
    expect(await migrate(pool)).toEqual([]);
    expect((await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows).toEqual(before);
    expect(await schemaOf(pool)).toEqual(await schemaOf(reference));
    await quest(pool, a, 'quest:p1:daily:2026-11-25:A', 'r3', null, 10);
  });

  it('is idempotent as a script: its statements run a second time and leave the schema as it was', async () => {
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith((await realFiles()).filter(f => !LATER(f))));
    const once = await schemaOf(pool);
    await pool.query(await readFile(REAL + CLAIMS, 'utf8'));
    expect(await schemaOf(pool)).toEqual(once);
  });
});

describe('migration 037 (economy cutover, #1347 T1)', () => {
  const CUTOVER = '037_economy_cutover.sql';
  const allowed = async (pool: pg.Pool): Promise<string[]> => {
    const def = (await one(pool, "SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conname='ledger_entries_source_check'")).d as string;
    return [...def.matchAll(/'([a-z-]+)'/g)].map(m => m[1]!).sort();
  };
  const entry = (pool: pg.Pool, a: string, ticket: string | null, source: string, request: string | null = null, item: string | null = null, gold = 5, xp = 0) => pool.query(
    'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,3)', [a, 'p1', ticket, request, item, source, gold, xp]);
  const epoch = (pool: pg.Pool, n: number, opened: number, closed: number | null, boundary = 0) =>
    pool.query('INSERT INTO economy_epochs(epoch,opened_at,closed_at,boundary_id) VALUES($1,$2,$3,$4)', [n, opened, closed, boundary]);
  const opening = (pool: pg.Pool, a: string, profile: string, n: number, over: { provenance?: string; owned?: string } = {}) => pool.query(
    "INSERT INTO economy_openings(account_id,profile_id,epoch,gold,xp,owned,gold_earned,reward_streak,reward_level,provenance,opened_at) VALUES($1,$2,$3,1234,5678,$4::jsonb,2000,3,4,$5,10)",
    [a, profile, n, over.owned ?? '["cap:rot"]', over.provenance ?? 'unverified']);

  it('adds the epoch and opening tables and preopen: earlier rows stay, the check equals LEDGER_SOURCES, one open epoch, openings go with the account', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < CUTOVER)));
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('c1@example.com') RETURNING id")).id;
    await entry(pool, a, 'm1', 'match', null, null, 5, 10);
    await entry(pool, a, 'm2', 'held', null, null, 5, 10);
    await entry(pool, a, null, 'purchase', 'r1', 'cap:rot', -60);
    await expect(entry(pool, a, 'm3', 'preopen')).rejects.toThrow(/ledger_entries_source_check/);
    const before = (await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows;

    expect(await migrate(pool)).toEqual(files.filter(f => f >= CUTOVER));
    expect(await migrate(pool)).toEqual([]);
    expect((await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows).toEqual(before);
    expect(await allowed(pool)).toEqual([...LEDGER_SOURCES].sort());

    // A preopen row names its ticket, no request, no item; once per ticket, account, profile.
    await entry(pool, a, 'm3', 'preopen', null, null, 5, 10);
    await expect(entry(pool, a, 'm3', 'preopen')).rejects.toThrow(/ledger_entries_ticket_id_account_id_profile_id_source_key/);
    await expect(entry(pool, a, null, 'preopen', 'r2')).rejects.toThrow(/ledger_entries_preopen/);
    await expect(entry(pool, a, 'm4', 'preopen', 'r3')).rejects.toThrow(/ledger_entries_preopen/);
    await expect(entry(pool, a, 'm4', 'preopen', null, 'cap:rot')).rejects.toThrow(/ledger_entries_preopen/);

    await epoch(pool, 1, 10, null, 3);
    await expect(epoch(pool, 2, 20, null)).rejects.toThrow(/economy_epochs_one_open/);
    await expect(epoch(pool, 0, 20, 30)).rejects.toThrow(/economy_epochs_epoch_check/);
    await expect(epoch(pool, 2, 20, 19)).rejects.toThrow(/economy_epochs_closed/);
    await expect(epoch(pool, 2, 20, 30, -1)).rejects.toThrow(/economy_epochs_boundary_id_check/);
    await epoch(pool, 2, 20, 30);

    await opening(pool, a, 'p1', 1);
    await opening(pool, a, 'p1', 2);
    await expect(opening(pool, a, 'p1', 1)).rejects.toThrow(/economy_openings_pkey/);
    await expect(opening(pool, a, 'p2', 1, { provenance: 'verified' })).rejects.toThrow(/economy_openings_provenance_check/);
    await expect(opening(pool, a, 'p2', 1, { owned: '{}' })).rejects.toThrow(/economy_openings_owned_check/);
    await expect(opening(pool, a, 'p2', 3)).rejects.toThrow(/economy_openings_epoch_fkey/);
    await expect(opening(pool, '00000000-0000-0000-0000-000000000000', 'p2', 1)).rejects.toThrow(/economy_openings_account_id_fkey/);
    await pool.query('DELETE FROM accounts WHERE id=$1', [a]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM economy_openings')).n).toBe(0);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM ledger_entries')).n).toBe(0);
  });

  it('applied last on a database with every other file gives the name-order schema; files from 035 to 041 write the historical list', async () => {
    const files = (await realFiles()).filter(f => f < '042');
    const historicalDir = await dirWith(files);
    const reference = await schemas.fresh();
    expect(await migrate(reference, historicalDir)).toEqual(files);
    const pool = await schemas.fresh();
    const others = files.filter(f => f !== CUTOVER);
    expect(await migrate(pool, await dirWith(others))).toEqual(others);
    expect(await migrate(pool, historicalDir)).toEqual([CUTOVER]);
    expect(await schemaOf(pool)).toEqual(await schemaOf(reference));
    // Any file from 035 on that recreates the source check writes the list with preopen, so whichever is applied last leaves
    // the same check (the plan's reserved list). 035 (T4) adds only its table; #1511 shipped without a migration.
    for (const f of files.filter(x => x >= '035')) {
      const sql = await readFile(REAL + f, 'utf8');
      const add = /ADD CONSTRAINT ledger_entries_source_check CHECK \(source IN \(([^)]*)\)\)/.exec(sql);
      if (add) expect([...add[1]!.matchAll(/'([a-z-]+)'/g)].map(m => m[1]!).sort(), f).toEqual(LEDGER_SOURCES.filter(x => x !== 'weekend' && x !== 'referral' && x !== 'career' && x !== 'first-win').sort());
    }
  });

  it('is idempotent as a script: its statements run a second time and leave the schema as it was', async () => {
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith((await realFiles()).filter(f => f < '042')));
    const once = await schemaOf(pool);
    await pool.query(await readFile(REAL + CUTOVER, 'utf8'));
    expect(await schemaOf(pool)).toEqual(once);
  });
});

describe('migration 035 (reconciliation report baselines, #1513)', () => {
  it('only adds its table: earlier rows stay, a second run applies nothing, a row goes with its account', async () => {
    const files = await realFiles(), file = '035_report_baselines.sql';
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo(files[files.indexOf(file) - 1]!);
    const acc = (await one(pool, "INSERT INTO accounts(email) VALUES('p@example.com') RETURNING id")).id;
    await pool.query("INSERT INTO account_collections(account_id,revision,body) VALUES($1,3,'[]')", [acc]);
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','t1','match',5,2,1,3)", [acc]);
    const tables = async () => (await pool.query('SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name')).rows.map(r => r.table_name as string);
    const before = await tables(), saves = (await pool.query('SELECT * FROM account_collections')).rows, entries = (await pool.query('SELECT * FROM ledger_entries')).rows;

    expect(await upTo(file)).toEqual([file]);
    expect((await tables()).filter(t => !before.includes(t))).toEqual(['economy_report_baselines']);
    expect((await pool.query('SELECT * FROM account_collections')).rows).toEqual(saves);
    expect((await pool.query('SELECT * FROM ledger_entries')).rows).toEqual(entries);
    expect(await upTo(file)).toEqual([]);

    await pool.query(`INSERT INTO economy_report_baselines(account_id,profile_id,gold,xp,inventory,gold_earned,reward_level,quest_receipts,ach_claims,ledger_through,taken_at)
      VALUES($1,'p1',500,10,'[]',900,3,'[]','{}',1,1000)`, [acc]);
    await expect(pool.query(`INSERT INTO economy_report_baselines(account_id,profile_id,gold,xp,inventory,gold_earned,reward_level,quest_receipts,ach_claims,ledger_through,taken_at)
      VALUES($1,'p1',1,1,'[]',1,1,'[]','{}',1,1)`, [acc])).rejects.toThrow(/economy_report_baselines_pkey/);
    await pool.query('DELETE FROM accounts WHERE id=$1', [acc]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM economy_report_baselines')).n).toBe(0);
  });
});

describe('migration 040 (devices created_at index, #1658)', () => {
  it('only adds an index on devices(created_at): device rows stay, and a second run applies nothing', async () => {
    const files = await realFiles();
    expect(files).toContain('040_devices_created_at_index.sql');
    const pool = await schemas.fresh();
    const upTo = async (last: string) => migrate(pool, await dirWith(files.slice(0, files.indexOf(last) + 1)));
    await upTo(files[files.indexOf('040_devices_created_at_index.sql') - 1]!);
    await pool.query("INSERT INTO devices(secret_hash, created_at) VALUES('d1', '2026-11-02T08:00:00Z')");

    expect(await upTo('040_devices_created_at_index.sql')).toEqual(['040_devices_created_at_index.sql']);
    const index = await one(pool, "SELECT indexdef FROM pg_indexes WHERE schemaname=current_schema() AND tablename='devices' AND indexname='devices_created_at_idx'");
    expect(index?.indexdef).toMatch(/USING btree \(created_at\)$/);
    expect(await one(pool, "SELECT secret_hash, created_at FROM devices")).toEqual({ secret_hash: 'd1', created_at: new Date('2026-11-02T08:00:00Z') });
    expect(await upTo('040_devices_created_at_index.sql')).toEqual([]);
    expect(await migrate(pool)).toEqual(files.slice(files.indexOf('040_devices_created_at_index.sql') + 1));
  });
});

describe('migration 041 (fixed account numbers, #1702)', () => {
  const NUMBERS = '041_account_numbers.sql';
  const numbers = async (pool: pg.Pool) => (await pool.query<{ number: number; account_id: string | null }>('SELECT number,account_id FROM account_numbers ORDER BY number')).rows;

  it('backfills only activated accounts with distinct four-digit numbers and is idempotent through migrate and the raw script', async () => {
    const files = await realFiles();
    const pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < NUMBERS)));
    const accounts = (await pool.query<{ id: string; activated: boolean }>("INSERT INTO accounts(email,activated) SELECT 'number-' || n || '@example.com', n <= 3 FROM generate_series(1,5) n RETURNING id,activated")).rows;
    await migrate(pool);
    // Assert the missing feature before querying it: the pre-migration RED is an assertion, not a setup error.
    expect(await one(pool, "SELECT to_regclass('account_numbers') AS t")).toEqual({ t: 'account_numbers' });
    const before = await numbers(pool);
    expect(before).toHaveLength(3);
    expect(new Set(before.map(r => r.number)).size).toBe(3);
    expect(before.every(r => Number.isInteger(r.number) && r.number >= 1000 && r.number <= 9999)).toBe(true);
    expect(before.map(r => r.account_id).sort()).toEqual(accounts.filter(a => a.activated).map(a => a.id).sort());
    const schema = await schemaOf(pool);
    expect(await migrate(pool)).toEqual([]);
    await pool.query(await readFile(REAL + NUMBERS, 'utf8'));
    expect(await numbers(pool)).toEqual(before);
    expect(await schemaOf(pool)).toEqual(schema);
  });

  it('rejects exhausted four-digit backfill with its own error and rolls back every write', async () => {
    const pool = await schemas.fresh();
    await migrate(pool);
    await pool.query('INSERT INTO account_numbers(number) SELECT generate_series(1000,9999)');
    await pool.query("INSERT INTO accounts(email,activated) SELECT 'overflow-' || n || '@example.com', true FROM generate_series(1,1001) n");
    await pool.query('DELETE FROM schema_migrations WHERE name=$1', [NUMBERS]);
    const before = await numbers(pool);
    const accounts = (await pool.query('SELECT * FROM accounts ORDER BY id')).rows;
    const schema = await schemaOf(pool);
    await expect(migrate(pool)).rejects.toThrow(/account numbers.*four-digit.*exhausted/i);
    expect(await numbers(pool)).toEqual(before);
    expect((await pool.query('SELECT * FROM accounts ORDER BY id')).rows).toEqual(accounts);
    expect(await schemaOf(pool)).toEqual(schema);
    expect(await one(pool, 'SELECT count(*)::int AS n FROM schema_migrations WHERE name=$1', [NUMBERS])).toEqual({ n: 0 });
  });

  it('enforces unique account ownership and retains an unlinked number when its account is deleted', async () => {
    const pool = await schemas.fresh();
    await migrate(pool);
    const account = (await one(pool, "INSERT INTO accounts(email) VALUES('number-owner@example.com') RETURNING id")).id;
    await pool.query('INSERT INTO account_numbers(number,account_id) VALUES(4821,$1)', [account]);
    await expect(pool.query('INSERT INTO account_numbers(number,account_id) VALUES(4822,$1)', [account])).rejects.toMatchObject({ code: '23505' });
    await expect(pool.query('INSERT INTO account_numbers(number) VALUES(999)')).rejects.toMatchObject({ code: '23514' });
    await pool.query('DELETE FROM accounts WHERE id=$1', [account]);
    expect(await numbers(pool)).toEqual([{ number: 4821, account_id: null }]);
    await expect(pool.query('INSERT INTO account_numbers(number) VALUES(4821)')).rejects.toMatchObject({ code: '23505' });
  });
});


describe('migration 042 (weekend bonus)', () => {
  it('preserves rows, accepts one weekend row per ticket and requires the ticket shape', async () => {
    const files = await realFiles(), pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < '042')));
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('weekend@example.com') RETURNING id")).id;
    const insert = (ticket: string | null, request: string | null = null, item: string | null = null) => pool.query(
      "INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1',$2,$3,$4,'weekend',5,10,2,3)", [a, ticket, request, item]);
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','old','match',7,11,1,1)", [a]);
    const before = (await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows;
    await expect(insert('before')).rejects.toThrow(/ledger_entries_source_check/);
    // Up to 042 only: 043 (#1703) recreates the source check with referral, so a re-run of 042 after it would narrow it again.
    expect(await migrate(pool, await dirWith(files.filter(f => f < '043')))).toEqual(['042_weekend_bonus.sql']);
    expect((await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows).toEqual(before);
    await insert('weekend');
    await expect(insert('weekend')).rejects.toThrow(/ledger_entries_ticket_id_account_id_profile_id_source_key/);
    await expect(insert(null)).rejects.toThrow(/ledger_entries_ticket_sources/);
    await expect(insert('other', 'request')).rejects.toThrow(/ledger_entries_ticket_sources/);
    await expect(insert('other', null, 'item')).rejects.toThrow(/ledger_entries_ticket_sources/);
    expect(await migrate(pool, await dirWith(files.filter(f => f < '043')))).toEqual([]);
    const once = await schemaOf(pool);
    await pool.query(await readFile(REAL + '042_weekend_bonus.sql', 'utf8'));
    expect(await schemaOf(pool)).toEqual(once);
    expect((await one(pool, "SELECT count(*)::int AS n FROM ledger_entries WHERE source='weekend'")).n).toBe(1);
  });
});

describe('migration 043 (invite friends, #1703)', () => {
  it('preserves rows, accepts a referral row only in its receipt shape and is re-runnable as a script', async () => {
    const files = await realFiles(), pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < '043')));
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('ref@example.com') RETURNING id")).id;
    const b = (await one(pool, "INSERT INTO accounts(email) VALUES('ref2@example.com') RETURNING id")).id;
    const dev = (await one(pool, "INSERT INTO devices(secret_hash,account_id) VALUES('ref-device',$1) RETURNING id", [a])).id;
    const insert = (ticket: string | null, request: string | null, gold = 200, xp = 0, item: string | null = null) => pool.query(
      "INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1',$2,$3,$4,'referral',$5,$6,2,3)", [a, ticket, request, item, gold, xp]);
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','old','match',7,11,1,1)", [a]);
    const before = (await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows;
    await expect(insert('referral:1', 'referral/1')).rejects.toThrow(/ledger_entries_source_check/);
    // Up to 044 only: 045 (#1725) recreates the source check with career, so a re-run of 043 after it would narrow it again.
    const upTo044 = await dirWith(files.filter(f => f < '045'));
    expect(await migrate(pool, upTo044)).toEqual(files.filter(f => f >= '043' && f < '045'));
    expect((await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows).toEqual(before);
    expect(await one(pool, 'SELECT account_id, referral_code, referral_at FROM devices WHERE id=$1', [dev])).toEqual({ account_id: a, referral_code: null, referral_at: null });
    await insert('referral:1', 'referral/1');
    await expect(insert('referral:1', 'referral/1')).rejects.toThrow(/ledger_entries_request|ledger_entries_ticket_id_account_id_profile_id_source_key/);
    for (const [t, r, gold, xp, item] of [[null, 'referral/2', 200, 0, null], ['referral:2', null, 200, 0, null], ['referral:2', 'referral/3', 200, 0, null],
      ['quest:2', 'referral/2', 200, 0, null], ['referral:2', 'referral/2', 0, 0, null], ['referral:2', 'referral/2', 200, 5, null], ['referral:2', 'referral/2', 200, 0, 'cap:rot']] as const)
      await expect(insert(t, r, gold, xp, item)).rejects.toThrow(/ledger_entries_referral/);
    await pool.query("INSERT INTO referral_codes(code,account_id) VALUES('ABCDEFGH',$1)", [a]);
    await expect(pool.query("INSERT INTO referral_codes(code,account_id) VALUES('ABCDEFG0',$1)", [b])).rejects.toThrow(/referral_codes_format/);
    await pool.query('INSERT INTO referrals(inviter_account_id,invitee_account_id,bound_at) VALUES($1,$2,1)', [a, b]);
    await expect(pool.query('INSERT INTO referrals(inviter_account_id,invitee_account_id,bound_at) VALUES($2,$1,1),($1,$2,1)', [a, b])).rejects.toThrow(/referrals_invitee_account_id_key/);
    await expect(pool.query("UPDATE devices SET referral_code='ABCDEFGH' WHERE id=$1", [dev])).rejects.toThrow(/devices_referral_together/);
    expect(await migrate(pool, upTo044)).toEqual([]);
    const once = await schemaOf(pool);
    await pool.query(await readFile(REAL + '043_referrals.sql', 'utf8'));
    expect(await schemaOf(pool)).toEqual(once);
    // The invitee's deletion keeps the inviter's row without it; the inviter's takes the row along and leaves its code retired.
    await pool.query('DELETE FROM accounts WHERE id=$1', [b]);
    expect(await one(pool, 'SELECT invitee_account_id FROM referrals')).toEqual({ invitee_account_id: null });
    await pool.query('DELETE FROM accounts WHERE id=$1', [a]);
    expect((await one(pool, 'SELECT count(*)::int AS n FROM referrals')).n).toBe(0);
    expect(await one(pool, "SELECT account_id FROM referral_codes WHERE code='ABCDEFGH'")).toEqual({ account_id: null });
  });
});

describe('migration 045 (career ladder, #1725)', () => {
  it('preserves rows, accepts a career row only in its receipt shape, a career only on a bot ticket of a profile, and is re-runnable as a script', async () => {
    const files = (await realFiles()).filter(f => f < '048'), pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < '045')));
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('career@example.com') RETURNING id")).id;
    const insert = (ticket: string | null, gold = 40, xp = 0, request: string | null = null, item: string | null = null) => pool.query(
      "INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1',$2,$3,$4,'career',$5,$6,2,3)", [a, ticket, request, item, gold, xp]);
    const ticket = (id: string, mode: string, career: unknown, profile: string | null = 'p1') => pool.query(
      `INSERT INTO match_tickets(id,account_id,profile_id,mode,rules,seed,initial_frame,version,issued_at,expires_at,declared_loadout,declared_quest_period,career)
        VALUES($1,$2,$3,$4,'{}',1,0,'v',1,2,'{}','{}',$5)`, [id, a, profile, mode, career === null ? null : JSON.stringify(career)]);
    await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','old','match',7,11,1,1)", [a]);
    const before = (await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows;
    await expect(insert('career:sunny')).rejects.toThrow(/ledger_entries_source_check/);
    expect(await migrate(pool, await dirWith(files))).toEqual(files.filter(f => f >= '045'));
    expect((await pool.query('SELECT * FROM ledger_entries ORDER BY id')).rows).toEqual(before);
    // The source check holds exactly the reserved list.
    const def = (await one(pool, "SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conname='ledger_entries_source_check'")).d as string;
    expect([...def.matchAll(/'([a-z-]+)'/g)].map(m => m[1]).sort()).toEqual(LEDGER_SOURCES.filter(x => x !== 'first-win').sort());
    await insert('career:sunny');
    await expect(insert('career:sunny')).rejects.toThrow(/ledger_entries_ticket_id_account_id_profile_id_source_key/);
    for (const [t, gold, xp, request, item] of [[null, 40, 0, null, null], ['quest:x', 40, 0, null, null], ['career:x', 0, 0, null, null], ['career:x', 40, 5, null, null],
      ['career:x', 40, 0, 'r1', null], ['career:x', 40, 0, null, 'cap:rot']] as const)
      await expect(insert(t, gold, xp, request, item)).rejects.toThrow(/ledger_entries_career/);
    await ticket('c1', 'bot', { id: 'sunny', next: true });
    for (const [id, mode, career, profile] of [['c2', 'online', { id: 'sunny', next: true }, 'p1'], ['c3', 'bot', { id: 'sunny', next: true }, null], ['c4', 'bot', { id: 'sunny' }, 'p1'], ['c5', 'bot', 'sunny', 'p1']] as const)
      await expect(ticket(id, mode, career, profile)).rejects.toThrow(/match_tickets_career_mode/);
    expect(await migrate(pool, await dirWith(files))).toEqual([]);
    const once = await schemaOf(pool);
    await pool.query(await readFile(REAL + '045_career.sql', 'utf8'));
    expect(await schemaOf(pool)).toEqual(once);
  });
});

describe('migration 047 (anonymous device activity)', () => {
  it('gives existing guest saves a full grace period without changing their creation time or data', async () => {
    const files = await realFiles(), pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < '047')));
    const device = await one(pool, "INSERT INTO devices(secret_hash,created_at) VALUES('old-guest',now()-interval '365 days') RETURNING id,created_at");
    await pool.query("INSERT INTO docs(device_id,key,body,updated_at) VALUES($1,'streak:1',NULL,1)", [device.id]);
    const before = Date.now();
    await migrate(pool);
    const row = await one(pool, 'SELECT created_at,last_active_at FROM devices WHERE id=$1', [device.id]);
    expect(row.created_at).toEqual(device.created_at);
    expect(row.last_active_at.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect((await pool.query('SELECT * FROM docs WHERE device_id=$1', [device.id])).rowCount).toBe(1);
    expect(await migrate(pool)).toEqual([]);
  });
});


describe('migration 048 (profile first-win bonus, #2165)', () => {
  it('accepts one exact first-win receipt per profile and is re-runnable', async () => {
    const files = await realFiles(), pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < '048')));
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('first-win@example.com') RETURNING id")).id;
    await migrate(pool);
    const insert = (ticket: string | null, gold = 100, xp = 0, request: string | null = null, item: string | null = null, profile = 'p1') => pool.query(
      "INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,'first-win',$6,$7,3,3)", [a, profile, ticket, request, item, gold, xp]);
    await insert('first-win');
    await expect(insert('first-win')).rejects.toThrow(/ledger_entries_ticket_id_account_id_profile_id_source_key/);
    await insert('first-win', 100, 0, null, null, 'p2');
    await insert('first-win', 0, 0, null, null, 'imported');
    for (const [t, gold, xp, request, item] of [[null, 100, 0, null, null], ['win-2', 100, 0, null, null], ['first-win', 99, 0, null, null],
      ['first-win', 100, 1, null, null], ['first-win', 100, 0, 'r1', null], ['first-win', 100, 0, null, 'cap:rot']] as const)
      await expect(insert(t, gold, xp, request, item, 'invalid')).rejects.toThrow(/ledger_entries_first_win/);
    const once = await schemaOf(pool);
    await pool.query(await readFile(REAL + '048_first_win.sql', 'utf8'));
    expect(await schemaOf(pool)).toEqual(once);
  });
});

describe('migration 056 (ranked modes, #2926)', () => {
  /** The board query of v0.36.0, the server a rollback starts again: it must read the same rows before and after. */
  const V036 = `SELECT r.account_id, r.rating, r.games, e.updated_at AS at, e.name, e.country, e.public_id,
      GREATEST(r.updated_at, (SELECT max(c.created_at) FROM rating_changes c WHERE c.account_id = r.account_id)) AS last_ranked_at
    FROM ratings r JOIN board_entries e ON e.account_id = r.account_id WHERE e.name IS NOT NULL AND NOT e.hidden`;
  const DAY = 86_400_000, NOW = 100 * DAY;
  const v036 = (pool: pg.Pool): LeaderboardStore => ({
    listed: async () => (await pool.query(V036)).rows.map(r => ({ id: r.account_id, rating: r.rating, games: r.games, at: Number(r.at), name: r.name, country: r.country, lastRankedAt: Number(r.last_ranked_at), publicId: r.public_id })),
    own: () => Promise.reject(new Error('not read here')),
  });

  it('keeps every Classic rating, step, rank and board row; Turbo starts empty; the old server still reads and writes', async () => {
    const files = await realFiles(), pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < '056')));
    const ids: string[] = [];
    // 60 players: equal ratings, several countries, hidden, inactive, held-only activity and an entry without a rating.
    for (let i = 0; i < 60; i++) {
      const id = (await one(pool, 'INSERT INTO accounts(email) VALUES($1) RETURNING id', [`p${i}@example.com`])).id as string;
      ids.push(id);
      await pool.query("INSERT INTO board_entries(account_id,profile_id,name,country,chosen,hidden,updated_at) VALUES($1,'p',$2,$3,false,$4,$5)", [id, `P${i}`, ['DE', 'FR', 'JP'][i % 3], i % 10 === 0, 1000 + i]);
      if (i % 15 === 7) continue;
      const played = NOW - (i % 7 === 0 ? 45 : i % 20) * DAY;
      await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,$2,$3,$4)', [id, 900 + 10 * (i % 25), 1 + (i % 14), played]);
      await pool.query('INSERT INTO rating_changes(ticket_id,account_id,rating_before,rating_after,games,created_at) VALUES($1,$2,1000,$3,$4,$5)', [`t${i}`, id, 900 + 10 * (i % 25), 1 + (i % 14), played]);
      if (i % 14 === 0) await pool.query('INSERT INTO rating_changes(ticket_id,account_id,created_at) VALUES($1,$2,$3)', [`held${i}`, id, NOW - DAY]);
    }
    const open = { activeDays: 30, countryThreshold: 0, continentThreshold: 0 };
    const view = async (store: LeaderboardStore) => {
      const reader = leaderboardReader(store, 0, open);
      return { boards: await Promise.all([null, 'DE', 'FR', 'JP'].map(c => reader.readGuest(NOW, c))), ranks: await Promise.all(ids.map(id => reader.rankOf(NOW, id))) };
    };
    const rows = async () => ({ ratings: (await pool.query('SELECT * FROM ratings ORDER BY account_id')).rows,
      steps: (await pool.query('SELECT ticket_id,account_id,rating_before,rating_after,games,created_at FROM rating_changes ORDER BY ticket_id')).rows });
    const before = { rows: await rows(), view: await view(v036(pool)) };
    expect(before.rows.ratings).toHaveLength(56);
    expect(before.view.ranks.filter(r => r !== null).length).toBeGreaterThan(30);

    expect(await migrate(pool)).toEqual(files.filter(f => f >= '056'));
    expect(files).toContain('056_turbo_ratings.sql');
    expect(await rows()).toEqual(before.rows);
    expect(await view(pgLeaderboardStore(pool))).toEqual(before.view);
    expect(await view(v036(pool))).toEqual(before.view);
    expect(await one(pool, 'SELECT count(*)::int AS n FROM turbo_ratings')).toEqual({ n: 0 });
    expect((await pool.query('SELECT DISTINCT mode FROM rating_changes')).rows).toEqual([{ mode: 'classic' }]);

    // The old server names no mode: its step is Classic. Any other mode than the two is refused.
    await pool.query('INSERT INTO rating_changes(ticket_id,account_id,created_at) VALUES($1,$2,$3)', ['old-server', ids[0], NOW]);
    expect(await one(pool, "SELECT mode FROM rating_changes WHERE ticket_id='old-server'")).toEqual({ mode: 'classic' });
    await expect(pool.query("INSERT INTO rating_changes(ticket_id,account_id,created_at,mode) VALUES('x',$1,1,'blitz')", [ids[0]])).rejects.toThrow(/rating_changes_mode_check/);
    await pool.query('INSERT INTO turbo_ratings(account_id,rating,games,updated_at) VALUES($1,1500,1,$2)', [ids[1], NOW]);
    await expect(pool.query('INSERT INTO turbo_ratings(account_id,rating,games,updated_at) VALUES($1,1500,-1,1)', [ids[2]])).rejects.toThrow(/turbo_ratings_games_check/);
    await pool.query('DELETE FROM accounts WHERE id=$1', [ids[1]]);
    expect(await one(pool, 'SELECT count(*)::int AS n FROM turbo_ratings')).toEqual({ n: 0 });
    expect(await migrate(pool)).toEqual([]);
  });
});

describe('migration 060 (won matches of the Bonus Run, #3101)', () => {
  const FILE = '060_run_wins.sql';
  const OPENED = 1000;
  async function before() {
    const files = await realFiles(), pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < '060')));
    await pool.query('INSERT INTO economy_epochs(epoch,opened_at,boundary_id) VALUES(1,$1,0)', [OPENED]);
    let n = 0;
    const account = async (name: string): Promise<string> => (await one(pool, 'INSERT INTO accounts(email) VALUES($1) RETURNING id', [`${name}@example.com`])).id;
    /** One ticket of a run match; `winner` null: it never settled. */
    const match = async (a: string, profile: string | null, winner: 0 | 1 | null, over: { rules?: object; result?: object; status?: string; at?: number } = {}): Promise<void> => {
      const id = `m${++n}`, at = over.at ?? OPENED + n;
      await pool.query("INSERT INTO match_tickets(id,account_id,profile_id,mode,rules,seed,version,status,issued_at,expires_at,declared_loadout,declared_quest_period) VALUES($1,$2,$3,'bot',$4,1,'v',$5,$6,$7,'{}','{}')",
        [id, a, profile, JSON.stringify(over.rules ?? { run: { v: 1, step: 1, picks: [] } }), over.status ?? (winner === null ? 'open' : 'settled'), at, at + 1]);
      if (winner !== null) await pool.query("INSERT INTO match_results(ticket_id,mode,version,winner,result,ticks,checksum,digest,verified_at) VALUES($1,'bot','v',$2,$3,1,1,'\\x00',$4)", [id, winner, JSON.stringify(over.result ?? {}), at + 5]);
    };
    const wins = async (a: string, profile = 'p1'): Promise<number | undefined> => checkedCounts(await readProgress(pool, a, profile), NOTHING_LOOKED_UP).runwins;
    const rows = async () => (await pool.query('SELECT * FROM achievement_progress ORDER BY account_id, profile_id')).rows;
    const script = async () => pool.query(await readFile(REAL + FILE, 'utf8'));
    /** The step of docs/deploy.md after the old server has stopped: the same SQL, with settlements held back, in one transaction. */
    const repeat = async () => {
      const c = await pool.connect();
      try { await c.query('BEGIN'); await c.query('LOCK TABLE achievement_progress IN SHARE ROW EXCLUSIVE MODE'); await c.query(await readFile(REAL + FILE, 'utf8')); await c.query('COMMIT'); } finally { c.release(); }
    };
    return { files, pool, account, match, wins, rows, script, repeat };
  }

  it('sets the number from the checked matches: each profile its own, and only wins of a run', async () => {
    const db = await before(), a = await db.account('several'), b = await db.account('none');
    for (const winner of [0, 0, 0, 1] as const) await db.match(a, 'p1', winner);
    await db.match(a, 'p2', 0);
    // None of these is a won run match that counts.
    await db.match(a, 'p1', null); await db.match(a, 'p1', null, { status: 'void' });
    await db.match(a, 'p1', 0, { rules: {} }); await db.match(a, 'p1', 0, { rules: { moves: {} } });
    await db.match(a, 'p1', 0, { result: { ending: 'giveup', giver: 0 } });
    await db.match(a, 'p1', 0, { at: OPENED - 1 }); await db.match(a, null, 0);
    await db.match(b, 'p1', 0, { rules: {} }); await db.match(b, 'p1', 1);
    expect(await migrate(db.pool)).toEqual(db.files.filter(f => f >= '060'));
    expect(db.files).toContain(FILE);
    expect([await db.wins(a), await db.wins(a, 'p2'), await db.wins(b)]).toEqual([3, 1, 0]);
    expect((await db.rows()).map(r => r.account_id), 'expected no row for an account without a won run match').toEqual([a, a]);
  });

  it('counts the win issued at the very moment of the opening, and every win before any opening', async () => {
    const db = await before(), a = await db.account('edge');
    await db.match(a, 'p1', 0, { at: OPENED }); await db.match(a, 'p1', 0, { at: OPENED - 1 });
    await migrate(db.pool);
    expect(await db.wins(a)).toBe(1);
    await db.pool.query('DELETE FROM economy_epochs'); await db.script();
    expect(await db.wins(a)).toBe(2);
  });

  it('changes nothing on a second start, neither through migrate nor as a script', async () => {
    const db = await before(), a = await db.account('twice');
    await db.match(a, 'p1', 0); await db.match(a, 'p1', 0);
    await migrate(db.pool);
    const once = await db.rows();
    expect(await migrate(db.pool)).toEqual([]);
    await db.script(); await db.script();
    expect(await db.rows()).toEqual(once);
    expect(await db.wins(a)).toBe(2);
  });

  it('sets the number of a profile that was already counted and leaves its other counters, its streak mark and its baseline alone', async () => {
    const db = await before(), a = await db.account('counted');
    for (let i = 0; i < 3; i++) await db.match(a, 'p1', 0);
    await db.match(a, 'p2', 0); await db.match(a, 'p3', 0);
    const insert = (profile: string, counters: object | null, through: number | null, baseline: object | null) => db.pool.query(
      `INSERT INTO achievement_progress(account_id,profile_id,counters,counted_through,counted_through_id,baseline_stats,baseline_inventory,baseline_claims,baseline_at,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,9000)`, [a, profile, counters && JSON.stringify(counters), through, through === null ? null : 'x9', baseline && JSON.stringify(baseline), baseline && '[]', baseline && '{}', baseline && 900]);
    await insert('p1', { games: 7, streak: 4, bestStreak: 5, secret: { runwins: 1, arena_moon: 1 } }, 1500, { games: 20 });
    await insert('p2', { games: 2 }, 1600, null);
    await insert('p3', null, null, { games: 8 });
    await insert('p4', { games: 1, secret: { zero: 1 } }, 1700, null);
    const was = await db.rows();
    await migrate(db.pool);
    const now = await db.rows();
    expect(await Promise.all(['p1', 'p2', 'p3', 'p4'].map(p => db.wins(a, p)))).toEqual([3, 1, 1, 0]);
    expect(now[0]).toEqual({ ...was[0], counters: { ...was[0].counters, secret: { runwins: 3, arena_moon: 1 } } });
    expect(now[1]).toEqual({ ...was[1], counters: { games: 2, secret: { runwins: 1 } } });
    expect(now[2]).toEqual({ ...was[2], counters: { secret: { runwins: 1 } }, counted_through: '0', counted_through_id: '' });
    expect(now[3]).toEqual(was[3]);
  });

  it('brings the count back after the old server wrote the counters without it, and keeps what that server counted', async () => {
    const db = await before(), a = await db.account('old-server');
    for (let i = 0; i < 4; i++) await db.match(a, 'p1', 0);
    await migrate(db.pool);
    expect(await db.wins(a)).toBe(4);
    // Version 0.39.0 settles one more won run match: it rebuilds `secret` from the keys it knows.
    await db.match(a, 'p1', 0);
    const old = { games: 9, wins: 8, streak: 3, secret: { arena_moon: 1, houserules: 2, zero: 0 } };
    await db.pool.query("UPDATE achievement_progress SET counters=$2, counted_through=7000, counted_through_id='m5', updated_at=7001 WHERE account_id=$1", [a, JSON.stringify(old)]);
    expect(await db.wins(a)).toBe(0);
    const was = await db.rows();
    await db.repeat();
    const now = await db.rows();
    expect(await db.wins(a)).toBe(5);
    expect(now).toEqual([{ ...was[0], counters: { ...old, secret: { ...old.secret, runwins: 5 } } }]);
    await db.repeat();
    expect(await db.rows()).toEqual(now);
  });

  it('loses no win that settles while the step runs', async () => {
    const db = await before(), a = await db.account('busy');
    await db.match(a, 'p1', 0); await migrate(db.pool);
    await db.match(a, 'p1', null);   // m2, settled below by the running server
    const server = await db.pool.connect();
    try {
      await server.query('BEGIN');
      await server.query("UPDATE match_tickets SET status='settled' WHERE id='m2'");
      await server.query("INSERT INTO match_results SELECT 'm2', mode, version, winner, result, ticks, checksum, digest, verified_at FROM (SELECT * FROM match_results WHERE ticket_id='m1') r");
      await server.query("UPDATE achievement_progress SET counters=jsonb_set(counters, '{secret,runwins}', '2') WHERE account_id=$1", [a]);
      const step = db.repeat();
      await new Promise(done => setTimeout(done, 200));
      await server.query('COMMIT');
      await step;
    } finally { server.release(); }
    expect(await db.wins(a)).toBe(2);
  });
});

describe('migration 061 (feedback and bug reports, #3096)', () => {
  it('adds one empty table, changes no other, and its account rows go with the account', async () => {
    const files = await realFiles(), pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < '061')));
    const columns = async () => (await pool.query("SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name NOT IN ('feedback_messages','push_subscriptions') ORDER BY 1,2")).rows;
    const a = (await one(pool, "INSERT INTO accounts(email) VALUES('a@example.com') RETURNING id")).id as string, before = await columns();
    // Up to 062 only: 063 adds a column to a table this test compares.
    const later = files.filter(f => f < '063');
    expect(await migrate(pool, await dirWith(later))).toEqual(later.filter(f => f >= '061'));
    expect(files).toContain('061_feedback_messages.sql');
    expect(await columns()).toEqual(before);
    expect(await one(pool, 'SELECT count(*)::int AS n FROM feedback_messages')).toEqual({ n: 0 });
    const add = (account: string | null) => pool.query("INSERT INTO feedback_messages(id,kind,rating,body,account_id,at) VALUES(gen_random_uuid(),'feedback',3,'',$1,now())", [account]);
    await add(a); await add(null);
    await pool.query('DELETE FROM accounts WHERE id=$1', [a]);
    expect((await pool.query('SELECT account_id FROM feedback_messages')).rows).toEqual([{ account_id: null }]);
    expect(await migrate(pool, await dirWith(later))).toEqual([]);
  });
});

describe('migration 063 (admin read costs, #3171)', () => {
  it('counts the documents of stored and later account saves, and a write without the column still works', async () => {
    const files = await realFiles(), pool = await schemas.fresh();
    await migrate(pool, await dirWith(files.filter(f => f < '063')));
    const account = async (email: string) => (await one(pool, 'INSERT INTO accounts(email) VALUES($1) RETURNING id', [email])).id as string;
    const a = await account('a@example.com'), b = await account('b@example.com');
    // What a previous server writes: no document_count. A null body and a missing body are both not a document.
    const write = (id: string, body: string) => pool.query('INSERT INTO account_collections(account_id,body) VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET body=excluded.body', [id, body]);
    await write(a, '[{"key":"a","body":{"cur":1}},{"key":"b","body":null},{"key":"c"}]');
    expect(await migrate(pool)).toEqual(files.filter(f => f >= '063'));
    const count = async (id: string) => (await one(pool, 'SELECT document_count AS n FROM account_collections WHERE account_id=$1', [id])).n;
    expect(await count(a)).toBe(1);
    await write(a, '[{"key":"a","body":1},{"key":"b","body":2}]');
    await write(b, '[]');
    expect([await count(a), await count(b)]).toEqual([2, 0]);
    expect(await one(pool, "SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname=current_schema() AND indexname='visit_events_match_start'")).toEqual({ n: 1 });
  });
});
