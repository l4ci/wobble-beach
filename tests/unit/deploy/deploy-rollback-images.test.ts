import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = process.env.DEPLOY_SCRIPT_UNDER_TEST ?? join(process.cwd(), 'deploy/deploy.sh');
const BUILD_ID = '0123456789ab';
const BASE_ENV = 'POSTGRES_PASSWORD=test-secret\nSIGNAL_BUILD_IDS=aaaaaaaaaaaa\n';
const dirs: string[] = [];

// Only external commands are doubled. The deploy runs in a real temporary Git repository
// and writes its real .env/backup files; no Docker daemon, listener or shared lock is used.
const DOCKER = `#!/bin/sh
printf '%s\n' "$*" >> "$DOCKER_LOG"
missing() {
  case " $MISSING_IMAGES " in *" \${1#sha256:old-} "*) return 0 ;; *) return 1 ;; esac
}
case "$1" in
  compose)
    shift 3
    case "$1" in
      ps) for svc do :; done; printf 'cid-%s\n' "$svc" ;;
      build) exit 0 ;;
      config) printf 'wobble-beach-api\nwobble-beach-web\n' ;;
      up)
        grep -q '^SIGNAL_BUILD_IDS=${BUILD_ID}$' "$ENV_FILE" || exit 91
        exit 0 ;;
      *) exit 92 ;;
    esac ;;
  inspect)
    case "$3" in
      '{{.Config.Image}}') printf 'wobble-beach-%s\n' "\${4#cid-}" ;;
      '{{.Image}}') printf 'sha256:old-%s\n' "\${4#cid-}" ;;
      *) printf 'healthy\n' ;;
    esac ;;
  image)
    [ "$2" = inspect ] || exit 93
    if missing "$3"; then printf 'No such image: %s\n' "$3" >&2; exit 1; fi ;;
  tag)
    if missing "$2"; then printf 'No such image: %s\n' "$2" >&2; exit 1; fi
    printf '%s\n' "\${3##*:}" >> "$ROLLBACK_TAGS" ;;
  images) cat "$ROLLBACK_TAGS" ;;
  run) printf '${BUILD_ID}\n' ;;
  *) exit 94 ;;
esac
`;

function setup(missingImages: string) {
  const dir = mkdtempSync(join(tmpdir(), `deploy-rollback${process.env.ROTA_DB_SUFFIX ?? ''}-`));
  dirs.push(dir);
  const repo = join(dir, 'repo');
  const bin = join(dir, 'bin');
  mkdirSync(join(repo, 'deploy'), { recursive: true });
  mkdirSync(bin);
  copyFileSync(SCRIPT, join(repo, 'deploy/deploy.sh'));
  writeFileSync(join(repo, 'VERSION'), '0.14.0\n');
  const git = (...args: string[]) => {
    const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  };
  git('init', '-b', 'main');
  git('add', 'VERSION', 'deploy/deploy.sh');
  git('-c', 'user.name=Deploy Test', '-c', 'user.email=deploy@example.invalid', 'commit', '-m', 'Initial deploy fixture');
  const envFile = join(repo, 'deploy/.env');
  writeFileSync(envFile, BASE_ENV, { mode: 0o600 });
  const dockerLog = join(dir, 'docker.log');
  const rollbackTags = join(dir, 'rollback-tags');
  writeFileSync(dockerLog, '');
  writeFileSync(rollbackTags, '');
  for (const [name, text] of Object.entries({ docker: DOCKER, curl: '#!/bin/sh\nprintf 200\n', flock: '#!/bin/sh\nexit 0\n' })) {
    writeFileSync(join(bin, name), text, { mode: 0o755 });
    chmodSync(join(bin, name), 0o755);
  }
  const run = (...args: string[]) => {
    const r = spawnSync('bash', [join(repo, 'deploy/deploy.sh'), ...args], {
      env: {
        ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: dir, ENV_FILE: envFile,
        ENV_BACKUP_DIR: join(dir, 'backups'), MISSING_IMAGES: missingImages,
        DOCKER_LOG: dockerLog, ROLLBACK_TAGS: rollbackTags, HEALTH_TIMEOUT: '0',
      },
      encoding: 'utf8', timeout: 10_000,
    });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  return { run, git, env: () => readFileSync(envFile, 'utf8'), calls: () => readFileSync(dockerLog, 'utf8') };
}

afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe('deploy with unresolvable running images', () => {
  it('logs once per service and completes build, build-id write and recreate with --no-rollback', () => {
    const t = setup('api web');
    const r = t.run('--no-pull', '--no-rollback');
    const missingLines = Object.fromEntries(['api', 'web'].map(svc => [
      svc, (r.out.match(new RegExp(`\\[deploy\\] ${svc}: kein Rollback-Image[^\\n]*`, 'g')) ?? []).length,
    ]));
    expect(missingLines).toEqual({ api: 1, web: 1 });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('Deployment fertig');
    expect(t.calls()).toMatch(/compose .* build api web/);
    expect(t.env()).toBe(`POSTGRES_PASSWORD=test-secret\nSIGNAL_BUILD_IDS=${BUILD_ID}\n`);
    expect(t.calls()).toMatch(/compose .* up -d --no-deps --no-build api/);
    expect(t.calls()).toMatch(/compose .* up -d --no-deps --no-build web/);
    expect(t.calls()).not.toMatch(/^tag /m);
  });

  it.each(['api', 'web'])('refuses missing %s before any Git, image or deployment mutation by default', (svc) => {
    const t = setup(svc);
    const head = t.git('rev-parse', 'HEAD');
    const r = t.run();
    expect(r.status).toBe(1);
    expect(r.out).toContain(`${svc}: Deployment ohne Rollback-Image abgebrochen`);
    expect(t.git('tag', '--list')).toBe('');
    expect(t.git('rev-parse', 'HEAD')).toBe(head);
    expect(t.env()).toBe(BASE_ENV);
    expect(t.calls()).not.toMatch(/^(tag |run |rmi )|compose .* (build|up) /m);
  });

  it.each(['api', 'web'])('keeps an available rollback image when only %s is missing with --no-rollback', (svc) => {
    const t = setup(svc);
    const r = t.run('--no-pull', '--no-rollback');
    const available = svc === 'api' ? 'web' : 'api';
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(`${svc}: kein Rollback-Image`);
    expect(t.calls()).toMatch(new RegExp(`^tag sha256:old-${available} wobble-beach-${available}:rollback-`, 'm'));
    expect(t.calls()).not.toMatch(new RegExp(`^tag sha256:old-${svc} `, 'm'));
    expect(t.env()).toContain(`SIGNAL_BUILD_IDS=${BUILD_ID}\n`);
    expect(t.calls()).toMatch(/compose .* up -d --no-deps --no-build web/);
  });

  it.each([[], ['--no-rollback']])('still tags both resolvable running images with flags %j', (...flags) => {
    const t = setup('');
    const r = t.run('--no-pull', ...flags);
    expect(r.status, r.out).toBe(0);
    for (const svc of ['api', 'web']) {
      expect(t.calls()).toMatch(new RegExp(`^tag sha256:old-${svc} wobble-beach-${svc}:rollback-`, 'm'));
    }
    expect(r.out).not.toContain('kein Rollback-Image');
    expect(r.out).toContain('Deployment fertig');
  });
});
