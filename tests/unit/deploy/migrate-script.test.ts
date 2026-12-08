import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// deploy/deploy.sh tells a failed dump (exit 3) from a failed migration (any other code). Only
// `docker` is doubled; no daemon or database is used. The fake pg_dump output ends like a real
// plain-format dump (PostgreSQL 16.10+ adds `\unrestrict` after the completion comment).
const DOCKER = `#!/bin/sh
case "$1 $4" in
  'compose ps') [ "$FAIL" = db ] || printf 'cid-db\\n' ;;
  'compose exec')
    [ "$FAIL" != dump ] || exit 1
    [ "$FAIL" != empty ] || exit 0
    printf -- '--\\n-- PostgreSQL database dump\\n--\\n\\nCREATE TABLE t (id int);\\n'
    [ "$FAIL" != truncated ] || exit 0
    printf -- '\\n--\\n-- PostgreSQL database dump complete\\n--\\n\\n\\\\unrestrict abc\\n' ;;
  'compose run') : > "$MIGRATED"; [ "$FAIL" != migrate ] ;;
  inspect*) printf 'healthy\\n' ;;
  *) exit 94 ;;
esac
`;
const DAY = 86_400;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

/** Seeds `backups/` with files, each `[name, ageInDays]`, then runs migrate.sh. */
function run(fail: string, seed: [string, number][] = [], extraEnv: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), `migrate-script${process.env.ROTA_DB_SUFFIX ?? ''}-`));
  dirs.push(dir);
  mkdirSync(join(dir, 'repo/deploy'), { recursive: true });
  mkdirSync(join(dir, 'bin'));
  copyFileSync(join(process.cwd(), 'deploy/migrate.sh'), join(dir, 'repo/deploy/migrate.sh'));
  writeFileSync(join(dir, 'bin/docker'), DOCKER, { mode: 0o755 });
  const backups = join(dir, 'backups');
  mkdirSync(backups);
  const now = Date.now() / 1000;
  for (const [name, age] of seed) {
    writeFileSync(join(backups, name), 'x');
    utimesSync(join(backups, name), now - age * DAY, now - age * DAY);
  }
  const migratedMarker = join(dir, 'migrated');
  const r = spawnSync('bash', [join(dir, 'repo/deploy/migrate.sh')], {
    env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, BACKUP_DIR: backups, FAIL: fail, MIGRATED: migratedMarker, ...extraEnv },
    encoding: 'utf8', timeout: 10_000,
  });
  const files = readdirSync(backups).sort();
  const seeded = new Set(seed.map(([name]) => name));
  return {
    status: r.status,
    dumps: files.filter((f) => !seeded.has(f)).length,
    files,
    kept: files.filter((f) => seeded.has(f)),
    migrated: existsSync(migratedMarker),
  };
}

describe('deploy/migrate.sh exit codes', { timeout: 30_000 }, () => {
  it('exits 0 after dump and migration', () => expect(run('')).toMatchObject({ status: 0, dumps: 1, migrated: true }));
  it('exits 3 when db is not running', () => expect(run('db')).toMatchObject({ status: 3, dumps: 0, migrated: false }));
  it('exits 3 and removes the partial file when the dump fails', () => expect(run('dump')).toMatchObject({ status: 3, dumps: 0, migrated: false }));
  it('exits 1 and keeps the dump when the migration fails', () => expect(run('migrate')).toMatchObject({ status: 1, dumps: 1, migrated: true }));
  it('exits 3 before the migration when pg_dump writes nothing', () =>
    expect(run('empty')).toMatchObject({ status: 3, dumps: 0, migrated: false }));
  it('exits 3 before the migration when the dump lacks its completion line', () =>
    expect(run('truncated')).toMatchObject({ status: 3, dumps: 0, migrated: false }));
});

const dump = (day: number) => `pre-deploy-202501${String(day).padStart(2, '0')}T120000Z.sql.gz`;
const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => dump(from + i));

describe('deploy/migrate.sh dump retention', { timeout: 30_000 }, () => {
  const aged = (names: string[], age: number) => names.map((n): [string, number] => [n, age]);

  it('removes all ten of eleven old dumps that are older than 14 days and keeps the dump of this run', () => {
    const r = run('', [...aged(days(1, 10), 30), ...aged([dump(11)], 13)]);
    expect(r.kept).toEqual([dump(11)]);
    expect(r.dumps).toBe(1);
    expect(r.files).toHaveLength(2);
  });

  it('removes a dump just past 14 days and keeps one just under', () => {
    expect(run('', [...aged([dump(1)], 14.1), ...aged([dump(2)], 13.9)]).kept).toEqual([dump(2)]);
  });

  it('keeps at most three dumps by default, the dump of this run included', () => {
    expect(run('', aged(days(1, 5), 1)).kept).toEqual(days(4, 5));
  });

  it('keeps the newest KEEP_DUMPS dumps when the variable is set', () => {
    expect(run('', aged(days(1, 5), 1), { KEEP_DUMPS: '5' }).kept).toEqual(days(2, 5));
    expect(run('', aged(days(1, 5), 1), { KEEP_DUMPS: '1' }).kept).toEqual([]);
  });

  it('removes a dump older than 14 days even among the newest KEEP_DUMPS (#1378)', () => {
    expect(run('', [...aged([dump(1)], 13), ...aged([dump(2)], 15)]).kept).toEqual([dump(1)]);
  });

  it('never removes files that do not match the dump name', () => {
    const others = ['env-20250101-120000-42', 'pre-deploy-manual.sql.gz', 'pre-deploy-20250101T120000Z.sql', 'notes.txt'];
    expect(run('', [...aged(days(1, 3), 30), ...aged(others, 30)]).kept).toEqual([...others].sort());
  });

  it('refuses KEEP_DUMPS=0 before dumping, so the dump of this run can never be pruned', () => {
    expect(run('', aged(days(1, 3), 30), { KEEP_DUMPS: '0' })).toMatchObject({ status: 3, dumps: 0, migrated: false, kept: days(1, 3) });
  });

  it('removes nothing when this run wrote no dump', () => {
    for (const fail of ['db', 'dump', 'empty']) {
      expect(run(fail, days(1, 13).map((n) => [n, 30])).kept).toEqual(days(1, 13));
    }
  });
});
