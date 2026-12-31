// No host access: every external command runs against disposable fixtures.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

function fixture(t, overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'wobble-backup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin'); mkdirSync(bin);
  const backups = join(root, 'backups'); mkdirSync(backups, { mode: 0o700 });
  const preDeploy = join(root, 'pre-deploy'); mkdirSync(preDeploy);
  const log = join(root, 'calls'); writeFileSync(log, '');
  const fake = (name, body) => { const path = join(bin, name); writeFileSync(path, `#!/usr/bin/env bash\nset -eu\nprintf '%s\\n' '${name}' >> "$CALL_LOG"\n${body}\n`); chmodSync(path, 0o700); };
  // stat is faked only for config ownership: CI runs unprivileged on macOS too.
  fake('stat', 'case "$*" in *backup.env*) printf "%s\\n" "${CONFIG_METADATA:-0 600}" ;; *) exec /usr/bin/stat "$@" ;; esac');
  fake('docker', `printf '%s\\n' "$*" >> "$CALL_LOG"
case "$*" in
  *'exec -T db pg_dump -Fc'*) printf 'PGDMP-database'; if [ -n "\${INTERRUPT_DUMP:-}" ]; then kill -"$INTERRUPT_DUMP" "$PPID"; exit 137; fi; [ "\${FAIL_DUMP:-0}" = 0 ] || printf 'dump fixture diagnostic\\n' >&2; exit "\${FAIL_DUMP:-0}" ;;
  *'run --rm --no-deps -T api cat /var/lib/wobble-deletions/journal.jsonl') printf '{"deletion":"fixture"}\\n'; exit "\${FAIL_JOURNAL:-0}" ;;
  *) exit 90 ;;
esac`);
  fake('age', `if [ "\${FAIL_AGE:-0}" != 0 ]; then printf 'age fixture diagnostic\\n' >&2; exit "$FAIL_AGE"; fi
[ "$1" = -r ]; [ "$3" = -o ]; printf 'encrypted:' > "$4"; cat "$5" >> "$4"`);
  fake('ssh', 'exit 0');
  fake('flock', '[ "$1" = -n ]; [[ "$2" =~ ^[0-9]+$ ]]; [ -e "/dev/fd/$2" ]; exit "${LOCK_BUSY:-0}"');
  // Never let a regression chmod the real filesystem root during a RED run.
  fake('mkdir', 'for path in "$@"; do case "$path" in -*) ;; "$BACKUP_FIXTURE_ROOT/"*) ;; *) exit 88 ;; esac; done; exec /bin/mkdir "$@"');
  fake('chmod', 'case "$2" in "$BACKUP_FIXTURE_ROOT/"*) exec /bin/chmod "$@" ;; *) exit 88 ;; esac');
  fake('rsync', 'exit 99'); // Guard the old transport during regression runs; never connect.
  fake('sftp', 'exec node "$BACKUP_FIXTURE_ROOT/sftp.mjs" "$@"');
  const remote = join(root, 'remote'); mkdirSync(remote);
  writeFileSync(join(root, 'sftp.mjs'), String.raw`
import { appendFileSync, copyFileSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const args = process.argv.slice(2);
appendFileSync(process.env.CALL_LOG, args.join(' ') + '\n');
assert.deepEqual(args.slice(0, 2), ['-b', '-']);
assert.equal(args.at(-1), 'backup@nas.example');
const remote = join(process.env.BACKUP_FIXTURE_ROOT, 'remote');
const lines = readFileSync(0, 'utf8').trim().split('\n');
assert.equal(lines.shift(), 'cd "/backups/"'); // Chroot: no parent stat or shell command.
for (const line of lines) {
  appendFileSync(process.env.CALL_LOG, line + '\n');
  console.log('sftp> ' + line);
  const fail = code => { console.error('private transfer diagnostic nas.example'); process.exit(Number(code)); };
  if (line.startsWith('put ')) {
    const [, source, target] = line.match(/^put "([^"]+)" "([^"]+)"$/) ?? [];
    assert(source && target && !source.includes('/'));
    assert.match(readFileSync(source, 'utf8'), /^encrypted:/);
    assert.equal(target, source + '.partial');
    if (process.env.FAIL_UPLOAD) {
      writeFileSync(join(remote, target), 'incomplete cipher');
      fail(process.env.FAIL_UPLOAD);
    }
    copyFileSync(source, join(remote, target));
  } else if (line.startsWith('rename ')) {
    const [, source, target] = line.match(/^rename "([^"]+)" "([^"]+)"$/) ?? [];
    assert.equal(source, target + '.partial');
    if (process.env.FAIL_RENAME) fail(process.env.FAIL_RENAME);
    renameSync(join(remote, source), join(remote, target));
  } else if (line === 'ls -1') {
    if (process.env.FAIL_REMOTE_LIST) fail(process.env.FAIL_REMOTE_LIST);
    for (const name of readdirSync(remote)) console.log(name);
  } else if (line.startsWith('rm ')) {
    const [, name] = line.match(/^rm "(backup-[0-9]{8}T[0-9]{6}Z-[0-9]+(?:\.dump|-journal\.jsonl)\.age)"$/) ?? [];
    assert(name, 'no wildcard or foreign removal');
    if (process.env.FAIL_REMOTE_REMOVE) fail(process.env.FAIL_REMOTE_REMOVE);
    unlinkSync(join(remote, name));
  } else {
    assert.fail('unexpected SFTP command');
  }
}
`);
  fake('find', 'if [ "${FAIL_RETENTION:-0}" = 1 ]; then exit 1; fi; exec /usr/bin/find "$@"');
  const pings = join(root, 'pings'); writeFileSync(pings, '');
  fake('curl', 'cat >> "$BACKUP_FIXTURE_ROOT/pings"; exit "${FAIL_PING:-0}"');
  const config = join(root, 'backup.env');
  const values = { BACKUP_DIR: backups, BACKUP_AGE_RECIPIENT: 'age-public-placeholder', BACKUP_TARGET: 'backup@nas.example:/backups/', BACKUP_SSH_KEY: '/etc/backup/key', BACKUP_KNOWN_HOSTS: '/etc/backup/known_hosts', BACKUP_DEADMAN_URL: 'https://ping.example/secret', BACKUP_PRE_DEPLOY_DIR: preDeploy, ...overrides };
  writeFileSync(config, Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n'), { mode: 0o600 });
  return { backups, preDeploy, remote, config, log, run(extra = {}) { return spawnSync('bash', [resolve(process.env.BACKUP_TEST_SCRIPT ?? 'deploy/backup.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, BACKUP_CONFIG_FILE: config, BACKUP_FIXTURE_ROOT: root, CALL_LOG: log, ...extra } }); }, calls() { return readFileSync(log, 'utf8'); }, pings() { return readFileSync(pings, 'utf8').split('\n').filter(Boolean); }, files() { return readdirSync(backups).filter(n => n !== '.backup.lock').sort(); } };
}

const PING = 'url = "https://ping.example/secret"';
// A failed run sends the fail ping and never the success ping.
function reportsFailure(f) { assert.deepEqual(f.pings(), ['url = "https://ping.example/secret/fail"']); }

function privateOutput(result) {
  assert.doesNotMatch(result.stdout + result.stderr, /nas\.example|age-public-placeholder|ping\.example|\/etc\/backup/);
}

test('good run: two SFTP partial uploads and two renames, separate journal and success ping', t => {
  const f = fixture(t); const r = f.run();
  const uploads = (f.calls().match(/^put /gm) ?? []).length;
  const renames = (f.calls().match(/^rename /gm) ?? []).length;
  t.diagnostic(`AC-6: ${uploads} SFTP uploads, ${renames} SFTP renames`);
  assert.equal(uploads, 2); assert.equal(renames, 2);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readdirSync(f.remote).length, 2);
  assert(readdirSync(f.remote).every(n => n.endsWith('.age')));
  const files = f.files();
  assert.equal(files.length, 4);
  assert.equal(files.filter(n => /^backup-\d{8}T\d{6}Z-\d+\.dump$/.test(n)).length, 1);
  assert.equal(files.filter(n => n.endsWith('-journal.jsonl')).length, 1);
  assert.equal(files.filter(n => n.endsWith('.age')).length, 2);
  t.diagnostic('local behavior: 1 dump, 1 journal, 2 encrypted files, 0 partial files');
  assert.match(readFileSync(join(f.backups, files.find(n => n.endsWith('.dump'))), 'utf8'), /^PGDMP/);
  assert.match(f.calls(), /StrictHostKeyChecking=yes/);
  assert.match(f.calls(), /UserKnownHostsFile=\/etc\/backup\/known_hosts/);
  assert.match(f.calls(), /BatchMode=yes/);
  assert.match(f.calls(), /IdentitiesOnly=yes/);
  assert.match(f.calls(), /-F \/dev\/null/);
  assert.match(f.calls(), /-i \/etc\/backup\/key/);
  assert.match(f.calls(), /GlobalKnownHostsFile=\/dev\/null/);
  assert.doesNotMatch(f.calls(), /rsync|^ssh$/m);
  assert.deepEqual(f.pings(), [PING]);
  assert.doesNotMatch(f.calls(), /compose.*config|journal-init/);
  privateOutput(r);
});

test('failed dump removes partial output and never uploads or pings', t => {
  const f = fixture(t); const r = f.run({ FAIL_DUMP: '1' });
  assert.notEqual(r.status, 0); assert.deepEqual(f.files(), []);
  assert.doesNotMatch(f.calls(), /age|sftp/); reportsFailure(f); privateOutput(r);
});

test('unreadable journal: the dump is still transferred, then the run fails and reports it', t => {
  const f = fixture(t); const r = f.run({ FAIL_JOURNAL: '17' });
  assert.equal(r.status, 17);
  assert.match(r.stderr, /journal copy failed \(exit 17\)/);
  const files = f.files();
  assert.equal(files.length, 2, files.join()); // no journal file, no partial
  assert.match(files[0], /\.dump$/); assert.match(files[1], /\.dump\.age$/);
  assert.deepEqual(readdirSync(f.remote), [files[1]]);
  reportsFailure(f); privateOutput(r);
});

test('the journal is read by a one-off container that starts no server and writes nothing', t => {
  const f = fixture(t); assert.equal(f.run().status, 0);
  const journalCalls = f.calls().split('\n').filter(line => line.includes('journal.jsonl') && line.startsWith('compose'));
  assert.deepEqual(journalCalls, ['compose -f deploy/docker-compose.yml run --rm --no-deps -T api cat /var/lib/wobble-deletions/journal.jsonl']);
  assert.doesNotMatch(f.calls(), /exec -T api|compose.* (up|start|restart)\b/);
});

test('without a new journal copy the newest remote one stays past the retention period', t => {
  const f = fixture(t);
  const older = `backup-${stamp(40)}-12-journal.jsonl.age`, newest = `backup-${stamp(20)}-12-journal.jsonl.age`;
  const dump = `backup-${stamp(20)}-12.dump.age`;
  for (const name of [older, newest, dump]) writeFileSync(join(f.remote, name), 'ciphertext');
  assert.equal(f.run({ FAIL_JOURNAL: '1' }).status, 1);
  assert(existsSync(join(f.remote, newest)));
  assert(!existsSync(join(f.remote, older))); assert(!existsSync(join(f.remote, dump)));
});

// Writes a file and sets its age, for the local retention cases.
function aged(dir, name, days) {
  const path = join(dir, name); writeFileSync(path, 'x');
  const time = new Date(Date.now() - days * 86400_000); utimesSync(path, time, time);
  return path;
}

for (const [variable, code] of [['FAIL_JOURNAL', '24'], ['FAIL_AGE', '17'], ['FAIL_UPLOAD', '12'], ['FAIL_REMOTE_LIST', '31']]) {
  test(`${variable}: old local files still go, this run's dump stays`, t => {
    const f = fixture(t);
    const old = aged(f.backups, `backup-${stamp(20)}-12.dump`, 20);
    const oldCipher = aged(f.backups, `backup-${stamp(20)}-12.dump.age`, 20);
    assert.equal(f.run({ [variable]: code }).status, Number(code));
    assert(!existsSync(old)); assert(!existsSync(oldCipher));
    assert(f.files().some(n => n.endsWith('.dump')));
  });
}

test('when the dump fails, the last good local dump and journal copy stay at any age', t => {
  const f = fixture(t);
  const removed = [aged(f.backups, `backup-${stamp(40)}-12.dump`, 40), aged(f.backups, `backup-${stamp(40)}-12-journal.jsonl`, 40)];
  const kept = [`backup-${stamp(30)}-12.dump`, `backup-${stamp(30)}-12.dump.age`,
    `backup-${stamp(30)}-12-journal.jsonl`, `backup-${stamp(30)}-12-journal.jsonl.age`].map(name => aged(f.backups, name, 30));
  assert.equal(f.run({ FAIL_DUMP: '1' }).status, 1);
  for (const path of removed) assert(!existsSync(path), `remove ${path}`);
  for (const path of kept) assert(existsSync(path), `keep ${path}`);
  reportsFailure(f);
});

test('pre-deploy dumps older than 14 days go, by the time in the name, and nothing else in the folder', t => {
  const f = fixture(t);
  const expired = [`pre-deploy-${stamp(15)}.sql.gz`, `pre-deploy-${stamp(200)}.sql.gz`];
  const keep = [`pre-deploy-${stamp(13)}.sql.gz`, `pre-deploy-${stamp(0)}.sql.gz`,
    'pre-deploy-old.sql.gz', 'pre-deploy-20201399T000000Z.sql.gz', 'pre-deploy-20200101T000000Z.sql',
    'pre-deploy-20200101T000000Z.sql.gz.bak', 'pre-deploy-20200101T000000Z-1.sql.gz', 'x-pre-deploy-20200101T000000Z.sql.gz',
    'env-20200101-000000-1', 'cutover-old.dump', 'backup-20200101T000000Z-12.dump'];
  for (const name of [...expired, ...keep]) aged(f.preDeploy, name, 500);
  const directory = join(f.preDeploy, 'pre-deploy-20200102T000000Z.sql.gz'); mkdirSync(directory);
  assert.equal(f.run().status, 0);
  assert.deepEqual(readdirSync(f.preDeploy).sort(), [...keep, 'pre-deploy-20200102T000000Z.sql.gz'].sort());
});

test('pre-deploy dumps in the backup folder itself are cleaned up too, also when the run fails', t => {
  const f = fixture(t);
  writeFileSync(f.config, `\nBACKUP_PRE_DEPLOY_DIR=${f.backups}`, { flag: 'a' });
  const old = aged(f.backups, `pre-deploy-${stamp(15)}.sql.gz`, 0);
  const recent = aged(f.backups, `pre-deploy-${stamp(13)}.sql.gz`, 0);
  assert.equal(f.run({ FAIL_DUMP: '1' }).status, 1);
  assert(!existsSync(old)); assert(existsSync(recent));
});

test('pre-deploy folder: same default as migrate.sh, a missing folder is fine, a relative one is refused', t => {
  const fallback = '/srv/wobble-beach/backups';
  assert.match(readFileSync('deploy/migrate.sh', 'utf8'), new RegExp(`BACKUP_DIR:-${fallback}`));
  assert.match(readFileSync('deploy/backup.sh', 'utf8'), new RegExp(`BACKUP_PRE_DEPLOY_DIR ${fallback}`));
  const f = fixture(t); rmSync(f.preDeploy, { recursive: true });
  assert.equal(f.run().status, 0); assert(!existsSync(f.preDeploy));
  const g = fixture(t, { BACKUP_PRE_DEPLOY_DIR: 'relative' });
  assert.notEqual(g.run().status, 0); assert.doesNotMatch(g.calls(), /docker/);
});

for (const [variable, phase] of [['FAIL_UPLOAD', 'push upload'], ['FAIL_RENAME', 'push rename']]) {
  test(`${phase} failure keeps local copies, exposes no final half file and never pings`, t => {
    const f = fixture(t); const r = f.run({ [variable]: '12' });
    assert.equal(r.status, 12); assert.equal(f.files().length, 4);
    assert.match(r.stderr, new RegExp(`${phase} failed`));
    assert.equal(readdirSync(f.remote).filter(n => n.endsWith('.age')).length, 0);
    assert.equal(readdirSync(f.remote).filter(n => n.endsWith('.partial')).length, 1);
    assert.match(f.calls(), /sftp/); reportsFailure(f); privateOutput(r);
  });
}

const stamp = ageDays => new Date(Date.now() - ageDays * 86400_000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

test('remote retention uses UTC names only and keeps recent, foreign and partial files', t => {
  const f = fixture(t, { BACKUP_REMOTE_KEEP_DAYS: '14' });
  const old = [`backup-${stamp(15)}-12.dump.age`, `backup-${stamp(15)}-12-journal.jsonl.age`];
  const keep = [`backup-${stamp(13)}-12.dump.age`, 'foreign.age', 'backup-20200101T000000Z-12.dump',
    'backup-20200101T000000Z-12.dump.age.partial', 'backup-20200101T000000Z-12.dump.age.extra',
    'backup-20201399T000000Z-12.dump.age', 'prefix-backup-20200101T000000Z-12.dump.age'];
  for (const name of [...old, ...keep]) {
    const path = join(f.remote, name); writeFileSync(path, 'ciphertext');
    utimesSync(path, new Date(0), new Date(0)); // Remote mtime must be irrelevant.
  }
  const r = f.run(); assert.equal(r.status, 0, r.stderr);
  for (const name of old) assert(!existsSync(join(f.remote, name)), `remove ${name}`);
  for (const name of keep) assert(existsSync(join(f.remote, name)), `keep ${name}`);
  assert.equal(readdirSync(f.remote).length, keep.length + 2);
  t.diagnostic('AC-3: 14-day remote retention; 2 expired own files removed, 1 recent own file and 6 foreign/unfinished/invalid names kept');
  assert.equal((f.calls().match(/^ls -1$/gm) ?? []).length, 1);
  assert.equal((f.calls().match(/^rm /gm) ?? []).length, 2);
  assert.match(f.calls(), /curl/); privateOutput(r);
});

test('remote retention off (explicit "0") never lists or removes', t => {
  const f = fixture(t, { BACKUP_REMOTE_KEEP_DAYS: '0' });
  const name = 'backup-20200101T000000Z-12.dump.age'; writeFileSync(join(f.remote, name), 'old');
  const r = f.run(); assert.equal(r.status, 0, r.stderr);
  assert(existsSync(join(f.remote, name))); assert.doesNotMatch(f.calls(), /^ls |^rm /m);
});

// #1867: off-host dumps hold deleted accounts too, so an unset value must not keep them forever (#1378: 14 days).
for (const [label, overrides] of [['empty', { BACKUP_REMOTE_KEEP_DAYS: '' }], ['unset', {}]]) {
  test(`remote retention ${label} defaults to 14 days`, t => {
    const f = fixture(t, overrides);
    const expired = `backup-${stamp(15)}-12.dump.age`, recent = `backup-${stamp(13)}-12.dump.age`;
    for (const name of [expired, recent]) writeFileSync(join(f.remote, name), 'ciphertext');
    const r = f.run(); assert.equal(r.status, 0, r.stderr);
    assert(!existsSync(join(f.remote, expired)), `remove ${expired}`);
    assert(existsSync(join(f.remote, recent)), `keep ${recent}`);
    assert.equal((f.calls().match(/^rm /gm) ?? []).length, 1);
  });
}

for (const variable of ['FAIL_REMOTE_LIST', 'FAIL_REMOTE_REMOVE']) {
  test(`${variable} keeps completed uploads, fails the run and never pings`, t => {
    const f = fixture(t, { BACKUP_REMOTE_KEEP_DAYS: '14' });
    writeFileSync(join(f.remote, 'backup-20200101T000000Z-12.dump.age'), 'old');
    const r = f.run({ [variable]: '31' }); assert.equal(r.status, 31);
    assert.match(r.stderr, /remote retention (list|remove) failed/);
    assert.equal(f.files().length, 4);
    assert.equal(readdirSync(f.remote).filter(n => !n.includes('20200101')).length, 2);
    reportsFailure(f); privateOutput(r);
  });
}

test('missing recipient refuses push but keeps plaintext local copies', t => {
  const f = fixture(t, { BACKUP_AGE_RECIPIENT: '' }); const r = f.run();
  assert.notEqual(r.status, 0); assert.equal(f.files().length, 2);
  assert.doesNotMatch(f.calls(), /age|sftp/); reportsFailure(f); privateOutput(r);
});

test('failed encryption leaves plaintext, no partial cipher or push', t => {
  const f = fixture(t); assert.notEqual(f.run({ FAIL_AGE: '1' }).status, 0);
  assert.equal(f.files().length, 2); assert.doesNotMatch(f.calls(), /sftp/); reportsFailure(f);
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
  reportsFailure(f);
});

test('unit templates schedule a persistent daily root job and example holds key names only', () => {
  const timer = readFileSync('deploy/wobble-backup.timer', 'utf8');
  assert.match(timer, /^OnCalendar=\*-\*-\* \d{2}:\d{2}:\d{2} UTC$/m);
  assert.match(timer, /^Persistent=true$/m);
  const service = readFileSync('deploy/wobble-backup.service', 'utf8');
  assert.match(service, /^User=root$/m); assert.match(service, /^UMask=0077$/m);
  assert.match(service, /^ExecStart=.*deploy\/backup\.sh$/m);
  const keys = readFileSync('deploy/backup.env.example', 'utf8').trim().split('\n').filter(line => !line.startsWith('#'));
  assert.equal(keys.length, 9);
  assert(keys.includes('BACKUP_REMOTE_KEEP_DAYS='));
  for (const key of keys) assert.match(key, /^BACKUP_[A-Z_]+=$/);
});


test('startup removes only stale partial files owned by this script', t => {
  const f = fixture(t);
  const stale = ['backup-20200101T000000Z-12.dump.partial', 'backup-20200101T000000Z-12.dump.age.partial', 'backup-20200101T000000Z-12-journal.jsonl.partial', 'backup-20200101T000000Z-12-journal.jsonl.age.partial', 'backup-20200101T000000Z-12.retention.partial'];
  const keep = ['cutover-old.dump.partial', 'rollback-old.dump.partial', 'pre-deploy-old.sql.partial', 'backup-other.partial'];
  for (const name of [...stale, ...keep]) writeFileSync(join(f.backups, name), 'unfinished');
  const directory = join(f.backups, 'backup-20200101T000000Z-13.dump.partial'); mkdirSync(directory);
  assert.equal(f.run().status, 0);
  for (const name of stale) assert(!existsSync(join(f.backups, name)), `remove stale ${name}`);
  for (const name of keep) assert(existsSync(join(f.backups, name)), `keep unrelated ${name}`);
  assert(existsSync(directory), 'do not remove a directory');
});

test('a hard-killed run leaves partial output that the next run removes without a stale lock', t => {
  const f = fixture(t); const killed = f.run({ INTERRUPT_DUMP: 'KILL' });
  assert.equal(killed.signal, 'SIGKILL');
  const abandoned = f.files().filter(n => n.endsWith('.partial'));
  assert.equal(abandoned.length, 1);
  const next = f.run(); assert.equal(next.status, 0, next.stderr);
  for (const name of abandoned) assert(!existsSync(join(f.backups, name)));
  assert.match(f.calls(), /flock/);
  assert.equal(f.files().length, 4);
});

test('tool failures report the step and original exit code, while transfer diagnostics stay private', t => {
  for (const [variable, code, phase, diagnostic] of [
    ['FAIL_DUMP', '23', 'dump', 'dump fixture diagnostic'],
    ['FAIL_JOURNAL', '24', 'journal copy', ''],
    ['FAIL_AGE', '17', 'encryption', 'age fixture diagnostic'],
    ['FAIL_UPLOAD', '12', 'push upload', ''],
    ['FAIL_RENAME', '13', 'push rename', ''],
    ['FAIL_RETENTION', '1', 'retention', ''],
    ['FAIL_PING', '22', 'success ping', ''],
  ]) {
    const f = fixture(t); const r = f.run({ [variable]: code });
    assert.equal(r.status, Number(code));
    assert(r.stderr.includes(`${phase} failed (exit ${code})`), r.stderr);
    if (diagnostic) assert(r.stderr.includes(diagnostic), r.stderr);
    assert.doesNotMatch(r.stderr, /private transfer diagnostic/); privateOutput(r);
  }
});

test('service and SSH transfer have finite positive time limits', t => {
  const service = readFileSync('deploy/wobble-backup.service', 'utf8');
  const timeout = service.match(/^TimeoutStartSec=(\d+)(s|min|h)?$/m);
  assert(timeout, 'oneshot service needs an explicit finite timeout');
  const seconds = Number(timeout[1]) * ({ s: 1, min: 60, h: 3600 }[timeout[2] ?? 's']);
  assert(Number.isFinite(seconds) && seconds > 0);
  const f = fixture(t); assert.equal(f.run().status, 0);
  for (const option of ['ConnectTimeout', 'ServerAliveInterval', 'ServerAliveCountMax']) {
    const value = f.calls().match(new RegExp(`-o ${option}=(\\d+)`));
    assert(value && Number(value[1]) > 0, `${option} needs a finite positive value`);
  }
});

for (const [key, value] of [
  ['BACKUP_TARGET', '-oProxyCommand=x@nas.example:/backups/'],
  ['BACKUP_TARGET', 'backup@nas.example:/backups/$(command)'],
  ['BACKUP_SSH_KEY', '/etc/backup/key with space'],
  ['BACKUP_KNOWN_HOSTS', '/etc/backup/known_hosts;command'],
  ['BACKUP_REMOTE_KEEP_DAYS', '-1'],
  ['BACKUP_REMOTE_KEEP_DAYS', '1;command'],
]) {
  test(`unsafe transfer config is rejected before sftp: ${key}=${value}`, t => {
    const f = fixture(t, { [key]: value }); const r = f.run();
    assert.notEqual(r.status, 0); assert.doesNotMatch(f.calls(), /sftp/); reportsFailure(f);
    assert.equal(f.files().length, 4, 'completed local copies survive validation failure');
    privateOutput(r);
  });
}

test('existing shared backup directory is refused without changing its mode', t => {
  const f = fixture(t); chmodSync(f.backups, 0o755);
  const r = f.run(); assert.notEqual(r.status, 0);
  assert.equal(statSync(f.backups).mode & 0o777, 0o755);
  assert.doesNotMatch(f.calls(), /chmod|docker|flock/);
});

test('empty, relative and root backup directory settings are refused before filesystem tools run', t => {
  for (const value of ['', 'relative-backups', '/', '//', '/./']) {
    const f = fixture(t, { BACKUP_DIR: value }); const r = f.run();
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /invalid local backup settings/);
    assert.doesNotMatch(f.calls(), /mkdir|chmod|flock|docker/);
  }
});

test('missing backup directory is created privately', t => {
  const f = fixture(t); rmSync(f.backups, { recursive: true });
  assert.equal(f.run().status, 0);
  assert.equal(statSync(f.backups).mode & 0o777, 0o700);
});

test('TERM removes this run partial and reports its interrupted step', t => {
  const f = fixture(t); const interrupted = f.run({ INTERRUPT_DUMP: 'TERM' });
  assert.equal(interrupted.status, 143);
  assert.match(interrupted.stderr, /dump failed \(exit 143\)/);
  assert.deepEqual(f.files(), []);
  assert.doesNotMatch(f.calls(), /age|sftp/); reportsFailure(f);
});

test('busy lock preserves partials belonging to the active run and reports the lock exit code', t => {
  const f = fixture(t); const partial = 'backup-20200101T000000Z-12.dump.partial';
  writeFileSync(join(f.backups, partial), 'active');
  const r = f.run({ LOCK_BUSY: '75' }); assert.equal(r.status, 75);
  assert.match(r.stderr, /lock failed \(exit 75\)/);
  assert.deepEqual(f.files(), [partial]);
  assert.doesNotMatch(f.calls(), /docker|age|sftp/); assert.deepEqual(f.pings(), []); // the other run reports itself
});

test('a failed run without a dead-man URL or with an unsafe one pings nothing', t => {
  for (const BACKUP_DEADMAN_URL of ['', 'http://ping.example/secret']) {
    const f = fixture(t, { BACKUP_DEADMAN_URL });
    assert.notEqual(f.run({ FAIL_DUMP: '1' }).status, 0); assert.doesNotMatch(f.calls(), /curl/);
  }
});

test('a failure ping that does not arrive keeps the exit code of the failed step', t => {
  const f = fixture(t); const r = f.run({ FAIL_JOURNAL: '17', FAIL_PING: '22' });
  assert.equal(r.status, 17); assert.match(r.stderr, /failure ping not sent/); reportsFailure(f); privateOutput(r);
});

test('a run without a dead-man URL says that no alarm exists', t => {
  const r = fixture(t, { BACKUP_DEADMAN_URL: '' }).run();
  assert.equal(r.status, 0); assert.match(r.stderr, /no BACKUP_DEADMAN_URL/);
});
