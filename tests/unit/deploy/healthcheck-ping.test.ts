import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = join(process.cwd(), 'deploy/healthcheck-ping.sh');

// Fake curl. The probe (has -o <file>) answers per FAKE_API_* / FAKE_WEB_* depending on its URL;
// the ping (-K -) logs the config it reads from stdin.
const FAKE = `#!/bin/sh
out=""; cfg=0; url=""
while [ $# -gt 0 ]; do
  case "$1" in -o) out="$2"; shift ;; -K) cfg=1 ;; http*) url="$1" ;; esac
  shift
done
if [ "$cfg" = 1 ]; then cat >> "$FAKE_LOG"; exit "\${FAKE_PING_EXIT:-0}"; fi
case "$url" in
  */api/healthz) printf '%s' "$FAKE_API_BODY" > "$out"; exit "\${FAKE_API_EXIT:-0}" ;;
  *) printf '%s' "$FAKE_WEB_BODY" > "$out"; exit "\${FAKE_WEB_EXIT:-0}" ;;
esac
`;

// Fake df: the host's real disk must not decide these tests.
const FAKE_DF = `#!/bin/sh
[ "$2" != /missing ] || exit 1
use="\${FAKE_DF_USE:-10}"
[ "$2" != /data ] || use="\${FAKE_DATA_USE:-10}"
printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/x 100 1 99 %s%% %s\\n' "$use" "$2"
`;

function run(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'hc-'));
  const curl = join(dir, 'curl');
  writeFileSync(curl, FAKE);
  chmodSync(curl, 0o755);
  writeFileSync(join(dir, 'df'), FAKE_DF, { mode: 0o755 });
  const log = join(dir, 'log');
  writeFileSync(log, '');
  const r = spawnSync('/bin/sh', [SCRIPT], {
    env: { PATH: `${dir}:/usr/bin:/bin`, FAKE_LOG: log, ...env },
    encoding: 'utf8',
  });
  return { status: r.status, lines: r.stdout.trim().split('\n').filter(Boolean), stderr: r.stderr, pings: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) };
}

const API = 'https://hc.example.invalid/api-check';
const WEB = 'https://hc.example.invalid/web-check';
const OK_API = '{"status":"ok","database":true,"cloud":true}';
const OK_WEB = '<!doctype html><div id="wrap"><canvas id="c"></canvas></div>';

describe('deploy/healthcheck-ping.sh', () => {
  it('does nothing and exits 0 when both ping URLs are empty', () => {
    expect(run({})).toMatchObject({ status: 0, pings: [], lines: [] });
  });

  it('pings success for both checks when both probes are healthy', () => {
    const r = run({ HEALTHCHECK_API_PING_URL: API, HEALTHCHECK_WEB_PING_URL: WEB, FAKE_API_BODY: OK_API, FAKE_WEB_BODY: OK_WEB });
    expect(r).toMatchObject({ status: 0, pings: [`url = "${API}"`, `url = "${WEB}"`], lines: ['api ok', 'web ok'] });
  });

  it('skips a probe whose variable is empty', () => {
    const r = run({ HEALTHCHECK_WEB_PING_URL: `${WEB}/`, FAKE_WEB_BODY: OK_WEB });
    expect(r.pings).toEqual([`url = "${WEB}"`]);
  });

  it('sends /fail for the API only when the health route is not 200', () => {
    const r = run({ HEALTHCHECK_API_PING_URL: API, HEALTHCHECK_WEB_PING_URL: WEB, FAKE_API_EXIT: '22', FAKE_WEB_BODY: OK_WEB });
    expect(r).toMatchObject({ status: 0, pings: [`url = "${API}/fail"`, `url = "${WEB}"`], lines: ['api FAIL', 'web ok'] });
  });

  it('sends /fail for the API when cloud is locked', () => {
    const r = run({ HEALTHCHECK_API_PING_URL: API, FAKE_API_BODY: '{"status":"ok","database":true,"cloud":false}' });
    expect(r.pings).toEqual([`url = "${API}/fail"`]);
  });

  it.each([
    ['a disk at the limit', { FAKE_DF_USE: '90' }, 'disk FAIL /'],
    ['a full disk among several paths', { HEALTHCHECK_DISK_PATHS: '/ /data', FAKE_DATA_USE: '100' }, 'disk FAIL /data'],
    ['a path df cannot read', { HEALTHCHECK_DISK_PATHS: '/missing' }, 'disk FAIL /missing'],
    ['a limit that is no number', { HEALTHCHECK_DISK_MAX_PERCENT: '90%' }, 'disk FAIL /'],
    ['a database that takes no writes', { FAKE_API_BODY: '{"status":"ok","database":true,"cloud":true,"dbWrite":false}' }, 'database-write FAIL'],
  ])('sends /fail for the API only, for %s', (_name, env: Record<string, string>, line) => {
    const r = run({ HEALTHCHECK_API_PING_URL: API, HEALTHCHECK_WEB_PING_URL: WEB, FAKE_API_BODY: OK_API, FAKE_WEB_BODY: OK_WEB, ...env });
    expect(r).toMatchObject({ status: 0, pings: [`url = "${API}/fail"`, `url = "${WEB}"`], lines: [line, 'api FAIL', 'web ok'] });
  });

  it('takes the disk limit from the environment', () => {
    const r = run({ HEALTHCHECK_API_PING_URL: API, FAKE_API_BODY: OK_API, FAKE_DF_USE: '93', HEALTHCHECK_DISK_MAX_PERCENT: '95' });
    expect(r.lines).toEqual(['api ok']);
  });

  it('sends /fail for the web check when the body is not the game page', () => {
    const r = run({ HEALTHCHECK_WEB_PING_URL: WEB, FAKE_WEB_BODY: '<html>Bad Gateway</html>' });
    expect(r.pings).toEqual([`url = "${WEB}/fail"`]);
  });

  it('exits non-zero when a ping itself fails', () => {
    const r = run({ HEALTHCHECK_API_PING_URL: API, FAKE_API_BODY: OK_API, FAKE_PING_EXIT: '7' });
    expect(r.status).toBe(1);
    expect(r.lines).toEqual(['api ok', 'api ping-error']);
  });

  it('prints one line per probe and never a ping URL', () => {
    const r = run({ HEALTHCHECK_API_PING_URL: API, HEALTHCHECK_WEB_PING_URL: WEB, FAKE_API_BODY: OK_API, FAKE_WEB_BODY: '<html>Bad Gateway</html>', FAKE_PING_EXIT: '7' });
    expect(r.lines).toEqual(['api ok', 'api ping-error', 'web FAIL', 'web ping-error']);
    expect(r.lines.join('\n') + r.stderr).not.toContain('hc.example.invalid');
  });
});
