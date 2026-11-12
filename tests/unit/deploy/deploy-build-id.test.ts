import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SCRIPT = join(ROOT, 'deploy/deploy.sh');
const ID = '0123456789ab';
const SECRET = 'hunter2-never-print-me';

// Fake docker: `docker run ... cat /etc/wobble-build-id` answers FAKE_DOCKER_OUT with exit FAKE_DOCKER_EXIT.
const FAKE_DOCKER = `#!/bin/sh
case "$1" in run) printf '%s' "$FAKE_DOCKER_OUT"; exit "\${FAKE_DOCKER_EXIT:-0}" ;; esac
exit 0
`;

function setup(envText: string) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-'));
  const bin = join(dir, 'bin');
  spawnSync('mkdir', [bin]);
  writeFileSync(join(bin, 'docker'), FAKE_DOCKER);
  chmodSync(join(bin, 'docker'), 0o755);
  const envFile = join(dir, '.env');
  writeFileSync(envFile, envText, { mode: 0o600 });
  chmodSync(envFile, 0o600);
  const backups = join(dir, 'backups');
  const run = (snippet: string, extra: Record<string, string> = {}) => {
    const r = spawnSync('bash', ['-c', `source "${SCRIPT}"; ${snippet}`], {
      env: { PATH: `${bin}:/usr/bin:/bin`, ENV_FILE: envFile, ENV_BACKUP_DIR: backups, HOME: dir, ...extra },
      encoding: 'utf8',
    });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const text = () => readFileSync(envFile, 'utf8');
  const mode = (p: string) => (statSync(p).mode & 0o777).toString(8);
  return { run, text, envFile, backups, mode };
}

const BASE = `POSTGRES_PASSWORD=${SECRET}\nAPI_PORT=8093\nSIGNAL_BUILD_IDS=aaaaaaaaaaaa\nSMTP_FROM="Wobble Beach <login@wobble-beach.gg>"\n`;

describe('deploy/deploy.sh build id handling', () => {
  it('set_env_value replaces one key, keeps the rest, keeps mode 600, backs up, prints nothing', () => {
    const t = setup(BASE);
    const r = t.run(`set_env_value SIGNAL_BUILD_IDS ${ID}`);
    expect(r).toEqual({ status: 0, out: '' });
    expect(t.text()).toBe(`POSTGRES_PASSWORD=${SECRET}\nAPI_PORT=8093\nSMTP_FROM="Wobble Beach <login@wobble-beach.gg>"\nSIGNAL_BUILD_IDS=${ID}\n`);
    expect(t.mode(t.envFile)).toBe('600');
    const backups = readdirSync(t.backups);
    expect(backups).toHaveLength(1);
    expect(readFileSync(join(t.backups, backups[0]!), 'utf8')).toBe(BASE);
    expect(t.mode(join(t.backups, backups[0]!))).toBe('600');
    expect(t.mode(t.backups)).toBe('700');
    expect(readdirSync(join(t.envFile, '..')).filter(f => f.startsWith('.env.tmp'))).toEqual([]);
  });

  it('set_env_value adds a missing key and does nothing when the value is unchanged', () => {
    const t = setup('POSTGRES_PASSWORD=x\n');
    t.run(`set_env_value SIGNAL_BUILD_IDS ${ID}`);
    expect(t.text()).toBe(`POSTGRES_PASSWORD=x\nSIGNAL_BUILD_IDS=${ID}\n`);
    t.run(`set_env_value SIGNAL_BUILD_IDS ${ID}`);
    expect(readdirSync(t.backups)).toHaveLength(1);
  });

  it('apply_build_ids sets the id the image reports and logs it without the secret', () => {
    const t = setup(BASE);
    const r = t.run('apply_build_ids some/web:latest', { FAKE_DOCKER_OUT: `${ID}\n` });
    expect(r.status).toBe(0);
    expect(r.out).toContain(`Build-ID ${ID}`);
    expect(r.out).not.toContain(SECRET);
    expect(t.text()).toContain(`SIGNAL_BUILD_IDS=${ID}\n`);
    expect(t.text().match(/^SIGNAL_BUILD_IDS=/gm)).toHaveLength(1);
  });

  it('apply_build_ids clears the list for an image without a build id (old rollback image)', () => {
    const t = setup(BASE);
    const r = t.run('apply_build_ids some/web:rollback-1', { FAKE_DOCKER_EXIT: '1' });
    expect(r.out).toContain('altes Image');
    expect(t.text()).toContain('SIGNAL_BUILD_IDS=\n');
    expect(t.text()).not.toContain('aaaaaaaaaaaa');
  });

  it('apply_build_ids clears the list when the image prints garbage', () => {
    const t = setup(BASE);
    t.run('apply_build_ids some/web:latest', { FAKE_DOCKER_OUT: 'not-an-id' });
    expect(t.text()).toContain('SIGNAL_BUILD_IDS=\n');
  });

  it('SIGNAL_BUILD_GUARD=off clears the list and never reads the image', () => {
    const t = setup(`${BASE}SIGNAL_BUILD_GUARD=off\n`);
    const r = t.run('apply_build_ids some/web:latest', { FAKE_DOCKER_OUT: `${ID}\n` });
    expect(r.out).toContain('SIGNAL_BUILD_GUARD=off');
    expect(t.text()).toContain('SIGNAL_BUILD_IDS=\n');
    expect(existsSync(t.backups)).toBe(true);
  });

  it('deploy and rollback both call apply_build_ids before api is recreated', () => {
    const src = readFileSync(SCRIPT, 'utf8');
    const deploy = src.slice(src.indexOf('cmd_deploy() {'));
    expect(deploy.indexOf('apply_build_ids "$web_image"')).toBeGreaterThan(deploy.indexOf('dc build'));
    expect(deploy.indexOf('apply_build_ids "$web_image"')).toBeLessThan(deploy.indexOf('dc up -d --no-deps --no-build "$svc"'));
    const rollback = src.slice(src.indexOf('cmd_rollback() {'), src.indexOf('cmd_deploy() {'));
    expect(rollback.indexOf('apply_build_ids')).toBeLessThan(rollback.indexOf('restore_service'));
  });
});

describe('web image carries the client build id', () => {
  it('Dockerfile.web has the build write the id and copies it outside the served root', () => {
    const docker = readFileSync(join(ROOT, 'deploy/Dockerfile.web'), 'utf8');
    expect(docker).toMatch(/^ENV BUILD_ID_FILE=\/app\/build-id$/m);
    expect(docker).toMatch(/^COPY --from=build \/app\/build-id \/etc\/wobble-build-id$/m);
  });

  it('vite.config.ts writes the id from the same buildId() that defines __WB_BUILD__', () => {
    const vite = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8');
    expect(vite).toContain('const BUILD_ID = buildId();');
    expect(vite).toContain('__WB_BUILD__: JSON.stringify(BUILD_ID)');
    expect(vite).toContain('buildIdFilePlugin(BUILD_ID)');
    expect(vite).toContain('process.env.BUILD_ID_FILE');
  });
});

describe('782 release labels', () => {
  it('deploy.sh builds with APP_VERSION from VERSION and GIT_SHA from HEAD', () => {
    const deploy = readFileSync(SCRIPT, 'utf8');
    expect(deploy).toMatch(/APP_VERSION="\$\(tr -d '\[:space:\]' < "\$REPO\/VERSION"\)" GIT_SHA="\$\(git rev-parse HEAD\)" dc build /);
  });

  it('both Dockerfiles label version and revision; the api image exports the version for /healthz', () => {
    for (const f of ['deploy/Dockerfile.web', 'packages/server/Dockerfile']) {
      expect(readFileSync(join(ROOT, f), 'utf8')).toContain('LABEL org.opencontainers.image.version=$VERSION org.opencontainers.image.revision=$GIT_SHA');
    }
    expect(readFileSync(join(ROOT, 'packages/server/Dockerfile'), 'utf8')).toMatch(/^ENV APP_VERSION=\$VERSION$/m);
  });
});
