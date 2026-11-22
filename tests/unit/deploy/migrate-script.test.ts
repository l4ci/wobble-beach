import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// deploy/deploy.sh tells a failed dump (exit 3) from a failed migration (any other code). Only
// `docker` is doubled; no daemon or database is used.
const DOCKER = `#!/bin/sh
case "$1 $4" in
  'compose ps') [ "$FAIL" = db ] || printf 'cid-db\\n' ;;
  'compose exec') [ "$FAIL" != dump ] || exit 1; printf 'dump\\n' ;;
  'compose run') [ "$FAIL" != migrate ] ;;
  inspect*) printf 'healthy\\n' ;;
  *) exit 94 ;;
esac
`;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function run(fail: string) {
  const dir = mkdtempSync(join(tmpdir(), `migrate-script${process.env.ROTA_DB_SUFFIX ?? ''}-`));
  dirs.push(dir);
  mkdirSync(join(dir, 'repo/deploy'), { recursive: true });
  mkdirSync(join(dir, 'bin'));
  copyFileSync(join(process.cwd(), 'deploy/migrate.sh'), join(dir, 'repo/deploy/migrate.sh'));
  writeFileSync(join(dir, 'bin/docker'), DOCKER, { mode: 0o755 });
  const backups = join(dir, 'backups');
  const r = spawnSync('bash', [join(dir, 'repo/deploy/migrate.sh')], {
    env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, BACKUP_DIR: backups, FAIL: fail },
    encoding: 'utf8', timeout: 10_000,
  });
  return { status: r.status, dumps: readdirSync(backups).length };
}

describe('deploy/migrate.sh exit codes', { timeout: 30_000 }, () => {
  it('exits 0 after dump and migration', () => expect(run('')).toEqual({ status: 0, dumps: 1 }));
  it('exits 3 when db is not running', () => expect(run('db')).toEqual({ status: 3, dumps: 0 }));
  it('exits 3 and removes the partial file when the dump fails', () => expect(run('dump')).toEqual({ status: 3, dumps: 0 }));
  it('exits 1 and keeps the dump when the migration fails', () => expect(run('migrate')).toEqual({ status: 1, dumps: 1 }));
});
