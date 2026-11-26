// No host access: every external command runs against disposable fixtures.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

function fixture(t, overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'wobble-backup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin'); mkdirSync(bin);
  const backups = join(root, 'backups'); mkdirSync(backups);
  const log = join(root, 'calls'); writeFileSync(log, '');
  const fake = (name, body) => { const path = join(bin, name); writeFileSync(path, `#!/usr/bin/env bash\nset -eu\nprintf '%s\\n' '${name}' >> "$CALL_LOG"\n${body}\n`); chmodSync(path, 0o700); };
  // stat is faked only for config ownership: CI runs unprivileged on macOS too.
  fake('stat', 'printf "%s\\n" "${CONFIG_METADATA:-0 600}"');
  fake('docker', `printf '%s\\n' "$*" >> "$CALL_LOG"
case "$*" in
  *'exec -T db pg_dump -Fc'*) printf 'PGDMP-database'; exit "\${FAIL_DUMP:-0}" ;;
  *'exec -T api cat /var/lib/wobble-deletions/journal.jsonl'*) printf '{"deletion":"fixture"}\\n'; exit "\${FAIL_JOURNAL:-0}" ;;
  *) exit 90 ;;
esac`);
  fake('age', `if [ "\${FAIL_AGE:-0}" = 1 ]; then exit 1; fi
[ "$1" = -r ]; [ "$3" = -o ]; printf 'encrypted:' > "$4"; cat "$5" >> "$4"`);
  fake('ssh', 'exit 0');
  fake('rsync', `printf '%s\\n' "$@" >> "$CALL_LOG"
for arg in "$@"; do
  case "$arg" in *.age) grep -q '^encrypted:' "$arg" ;; *.dump|*.jsonl) exit 91 ;; esac
done
exit "\${FAIL_PUSH:-0}"`);
  fake('find', 'if [ "${FAIL_RETENTION:-0}" = 1 ]; then exit 1; fi; exec /usr/bin/find "$@"');
  fake('curl', 'cat >/dev/null; exit "${FAIL_PING:-0}"');
  const config = join(root, 'backup.env');
  const values = { BACKUP_DIR: backups, BACKUP_AGE_RECIPIENT: 'age-public-placeholder', BACKUP_TARGET: 'backup@nas.example:/backups/', BACKUP_SSH_KEY: '/etc/backup/key', BACKUP_KNOWN_HOSTS: '/etc/backup/known_hosts', BACKUP_DEADMAN_URL: 'https://ping.example/secret', ...overrides };
  writeFileSync(config, Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n'), { mode: 0o600 });
  return { backups, config, log, run(extra = {}) { return spawnSync('bash', [resolve('deploy/backup.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, BACKUP_CONFIG_FILE: config, CALL_LOG: log, ...extra } }); }, calls() { return readFileSync(log, 'utf8'); }, files() { return readdirSync(backups).sort(); } };
}

function privateOutput(result) {
  assert.doesNotMatch(result.stdout + result.stderr, /nas\.example|age-public-placeholder|ping\.example|\/etc\/backup/);
}

test('good run: one atomic dump and separate journal, two encrypted uploads, success ping', t => {
  const f = fixture(t); const r = f.run();
  assert.equal(r.status, 0, r.stderr);
  const files = f.files();
  assert.equal(files.length, 4);
  assert.equal(files.filter(n => /^backup-\d{8}T\d{6}Z-\d+\.dump$/.test(n)).length, 1);
  assert.equal(files.filter(n => n.endsWith('-journal.jsonl')).length, 1);
  assert.equal(files.filter(n => n.endsWith('.age')).length, 2);
  t.diagnostic('AC-1/2: 1 dump, 1 journal, 2 encrypted files, 0 partial files');
  assert.match(readFileSync(join(f.backups, files.find(n => n.endsWith('.dump'))), 'utf8'), /^PGDMP/);
  assert.match(f.calls(), /StrictHostKeyChecking=yes/);
  assert.match(f.calls(), /UserKnownHostsFile=/);
  assert.match(f.calls(), /BatchMode=yes/);
  assert.match(f.calls(), /curl/);
  assert.doesNotMatch(f.calls(), /compose.*config|journal-init/);
  privateOutput(r);
});

test('failed dump removes partial output and never uploads or pings', t => {
  const f = fixture(t); const r = f.run({ FAIL_DUMP: '1' });
  assert.notEqual(r.status, 0); assert.deepEqual(f.files(), []);
  assert.doesNotMatch(f.calls(), /age|rsync|curl/); privateOutput(r);
});

test('failed journal copy keeps the completed dump, removes partial and never uploads', t => {
  const f = fixture(t); assert.notEqual(f.run({ FAIL_JOURNAL: '1' }).status, 0);
  assert.equal(f.files().length, 1); assert.match(f.files()[0], /\.dump$/);
  assert.doesNotMatch(f.calls(), /age|rsync|curl/);
});

test('failed push retains all local copies and never pings', t => {
  const f = fixture(t); const r = f.run({ FAIL_PUSH: '1' });
  assert.notEqual(r.status, 0); assert.equal(f.files().length, 4);
  assert.match(f.calls(), /rsync/); assert.doesNotMatch(f.calls(), /curl/); privateOutput(r);
});

test('missing recipient refuses push but keeps plaintext local copies', t => {
  const f = fixture(t, { BACKUP_AGE_RECIPIENT: '' }); const r = f.run();
  assert.notEqual(r.status, 0); assert.equal(f.files().length, 2);
  assert.doesNotMatch(f.calls(), /age|rsync|curl/); privateOutput(r);
});

test('failed encryption leaves plaintext, no partial cipher or push', t => {
  const f = fixture(t); assert.notEqual(f.run({ FAIL_AGE: '1' }).status, 0);
  assert.equal(f.files().length, 2); assert.doesNotMatch(f.calls(), /rsync|curl/);
});

test('retention defaults to 14 days, only removes owned old names and preserves protected files', t => {
  const f = fixture(t);
  const old = ['backup-20200101T000000Z-12.dump', 'backup-20200101T000000Z-12.dump.age', 'backup-20200101T000000Z-12-journal.jsonl', 'backup-20200101T000000Z-12-journal.jsonl.age'];
  const protectedNames = ['cutover-old.dump', 'rollback-old.dump', 'pre-deploy-old.sql.gz', 'env-old', 'backup-not-ours.dump'];
  for (const name of [...old, ...protectedNames]) { const p = join(f.backups, name); writeFileSync(p, 'old'); utimesSync(p, new Date(0), new Date(0)); }
  const recent = join(f.backups, 'backup-20200102T000000Z-12.dump'); writeFileSync(recent, 'recent');
  utimesSync(recent, new Date(Date.now() - 13 * 86400_000), new Date(Date.now() - 13 * 86400_000));
  assert.equal(f.run().status, 0);
  for (const name of old) assert(!existsSync(join(f.backups, name)), `remove ${name}`);
  for (const name of protectedNames) assert(existsSync(join(f.backups, name)), `keep ${name}`);
  assert(existsSync(recent), 'keep 13-day-old file');
  t.diagnostic('AC-4: default 14 days; 4 expired owned files removed; 5 protected/foreign files and 1 file aged 13 days kept');
});

test('retention respects a configured day count', t => {
  const f = fixture(t, { BACKUP_KEEP_DAYS: '2' });
  const p = join(f.backups, 'backup-20200101T000000Z-12.dump'); writeFileSync(p, 'old');
  utimesSync(p, new Date(Date.now() - 3 * 86400_000), new Date(Date.now() - 3 * 86400_000));
  assert.equal(f.run().status, 0); assert(!existsSync(p));
});

test('config must be root owned and mode 600; values are never sourced', t => {
  const f = fixture(t);
  for (const metadata of ['501 600', '0 644']) { const r = f.run({ CONFIG_METADATA: metadata }); assert.notEqual(r.status, 0); }
  assert.deepEqual(f.files(), []); assert.doesNotMatch(f.calls(), /docker/);
  const sentinel = join(f.backups, 'executed');
  writeFileSync(f.config, `\nUNUSED=$(touch '${sentinel}')\n`, { flag: 'a' });
  assert.equal(f.run().status, 0); assert(!existsSync(sentinel));
  t.diagnostic('AC-3: root/mode 600 accepted; uid 501 and mode 644 rejected');
});

test('dead-man is optional and a failed ping fails the run', t => {
  const f = fixture(t, { BACKUP_DEADMAN_URL: '' }); assert.equal(f.run().status, 0); assert.doesNotMatch(f.calls(), /curl/);
  const g = fixture(t); assert.notEqual(g.run({ FAIL_PING: '1' }).status, 0);
});


test('retention failure must not signal a complete run', t => {
  const f = fixture(t); assert.notEqual(f.run({ FAIL_RETENTION: '1' }).status, 0);
  assert.doesNotMatch(f.calls(), /curl/);
});

test('unit templates schedule a persistent daily root job and example holds key names only', () => {
  const timer = readFileSync('deploy/wobble-backup.timer', 'utf8');
  assert.match(timer, /^OnCalendar=\*-\*-\* \d{2}:\d{2}:\d{2} UTC$/m);
  assert.match(timer, /^Persistent=true$/m);
  const service = readFileSync('deploy/wobble-backup.service', 'utf8');
  assert.match(service, /^User=root$/m); assert.match(service, /^UMask=0077$/m);
  assert.match(service, /^ExecStart=.*deploy\/backup\.sh$/m);
  const keys = readFileSync('deploy/backup.env.example', 'utf8').trim().split('\n');
  assert.equal(keys.length, 7);
  for (const key of keys) assert.match(key, /^BACKUP_[A-Z_]+=$/);
});
