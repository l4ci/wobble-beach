import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { fakeCommands } from './fake-commands';

const SCRIPT = process.env.DEPLOY_SCRIPT_UNDER_TEST ?? join(process.cwd(), 'deploy/deploy.sh');
// One child is a deploy run with its fake commands. Under `pnpm test` beside `pnpm test:ui-library`
// a 10 s limit killed children (status null); 30 s keeps a hung script bounded and fails it loudly.
const SPAWN_TIMEOUT_MS = 30_000;
const BUILD_ID = '0123456789ab';
const BASE_ENV = 'POSTGRES_PASSWORD=test-secret\nSIGNAL_BUILD_IDS=aaaaaaaaaaaa\n';
const dirs: string[] = [];

// Only external commands are doubled. The deploy runs in a real temporary Git repository
// and writes its real .env/backup files; no Docker daemon, listener or shared lock is used.
// CONTAINERD_STORE=1 models Docker's containerd image store (checked on Docker 29.10, #1392):
// a build that moves :latest deletes the running image unless it carries another tag, so
// `image inspect` and `tag` by the id the container reports fail after the build.
const DOCKER = `local svc="" line="" kept="" state="\${DOCKER_LOG%/*}"
has_line() { # <file> <line>
  [ -f "$1" ] || return 1
  while IFS= read -r line; do [ "$line" != "$2" ] || return 0; done < "$1"
  return 1
}
missing() {
  case "$1" in sha256:old-*) ;; *) return 1 ;; esac
  case " $MISSING_IMAGES " in *" \${1#sha256:old-} "*) return 0 ;; esac
  [ -n "$CONTAINERD_STORE" ] && [ -f "$state/built" ] && ! has_line "$state/tagged" "$1"
}
printf '%s\n' "$*" >> "$DOCKER_LOG"
case "$1" in
  compose)
    shift 3
    case "$1" in
      ps) for svc do :; done; printf 'cid-%s\n' "$svc" ;;
      build) [ "$DEPLOY_TEST_FAIL_BUILD" != 1 ] || return 1; : > "$state/built" ;;
      config) printf 'wobble-beach-api\nwobble-beach-web\n' ;;
      up)
        has_line "$ENV_FILE" 'SIGNAL_BUILD_IDS=${BUILD_ID}' || return 91
        for svc do :; done
        if [ "$svc" = "$DEPLOY_TEST_FAIL_UP" ]; then
          case " $* " in *" --force-recreate "*) ;; *) return 1 ;; esac
        fi ;;
      *) return 92 ;;
    esac ;;
  inspect)
    case "$3" in
      '{{.Config.Image}}') printf 'wobble-beach-%s\n' "\${4#cid-}" ;;
      '{{.Image}}') printf 'sha256:old-%s\n' "\${4#cid-}" ;;
      *)
        if [ "\${4#cid-}" = "$DEPLOY_TEST_UNHEALTHY" ]; then printf 'unhealthy\n'; else printf 'healthy\n'; fi ;;
    esac ;;
  image)
    if [ "$2" = prune ]; then [ "$DEPLOY_TEST_FAIL_PRUNE" != image ]; return $?; fi
    [ "$2" = inspect ] || return 93
    if missing "$3"; then printf 'No such image: %s\n' "$3" >&2; return 1; fi ;;
  tag)
    if missing "$2"; then printf 'No such image: %s\n' "$2" >&2; return 1; fi
    printf '%s\n' "$2" >> "$state/tagged"
    printf '%s\n' "\${3##*:}" >> "$ROLLBACK_TAGS" ;;
  images) while IFS= read -r line; do printf '%s\n' "$line"; done < "$ROLLBACK_TAGS" ;;
  builder) [ "$2" = prune ] && [ "$DEPLOY_TEST_FAIL_PRUNE" != builder ] ;;
  rmi)
    while IFS= read -r line; do
      [ "$line" = "\${2##*:}" ] || kept="$kept$line
"
    done < "$ROLLBACK_TAGS"
    printf '%s' "$kept" > "$ROLLBACK_TAGS" ;;
  run) printf '${BUILD_ID}\n' ;;
  *) return 94 ;;
esac`;
const FAKES = fakeCommands({ docker: DOCKER, curl: 'printf 200', flock: ':' });

// Stands in for deploy/migrate.sh (dump + migrate), which has its own checks in runtime-image-commands.test.ts.
const MIGRATE = `#!/bin/sh
printf 'migrate.sh\n' >> "$DOCKER_LOG"
exit "\${DEPLOY_TEST_FAIL_MIGRATE:-0}"
`;

// The real git program. On macOS /usr/bin/git is a launcher that keeps its lookup in TMPDIR; each run has
// its own TMPDIR, so the first git call of each run searched Xcode again (1.8 to 2.6 s, measured in #2999).
const GIT_DIR = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim();
const GIT = join(GIT_DIR, 'git');

// One committed repository and one migrate.sh for all tests; each test copies the repository.
const base = mkdtempSync(join(tmpdir(), `deploy-rollback-base${process.env.ROTA_DB_SUFFIX ?? ''}-`));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const gitIn = (repo: string) => (...args: string[]) => {
  const r = spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};
const BASE_REPO = join(base, 'repo');
const BASE_MIGRATE = join(base, 'migrate.sh');
mkdirSync(join(BASE_REPO, 'deploy'), { recursive: true });
copyFileSync(SCRIPT, join(BASE_REPO, 'deploy/deploy.sh'));
writeFileSync(join(BASE_REPO, 'VERSION'), '0.14.0\n');
writeFileSync(BASE_MIGRATE, MIGRATE, { mode: 0o755 });
{
  const git = gitIn(BASE_REPO);
  git('init', '--template=', '-b', 'main');
  git('add', 'VERSION', 'deploy/deploy.sh');
  git('-c', 'user.name=Deploy Test', '-c', 'user.email=deploy@example.invalid', 'commit', '-m', 'Initial deploy fixture');
}

interface DeployScenario {
  failBuild?: boolean; failUp?: string; unhealthy?: string; failPrune?: string; tags?: string[];
  containerdStore?: boolean; failMigrate?: number; timeoutMs?: number;
}
function setup(missingImages: string, scenario: DeployScenario = {}) {
  const dir = mkdtempSync(join(tmpdir(), `deploy-rollback${process.env.ROTA_DB_SUFFIX ?? ''}-`));
  dirs.push(dir);
  const repo = join(dir, 'repo');
  cpSync(BASE_REPO, repo, { recursive: true });
  // A link, not a copy: macOS scans each new program file at its first start.
  linkSync(BASE_MIGRATE, join(repo, 'deploy/migrate.sh'));
  const git = gitIn(repo);
  const envFile = join(repo, 'deploy/.env');
  writeFileSync(envFile, BASE_ENV, { mode: 0o600 });
  const dockerLog = join(dir, 'docker.log');
  const rollbackTags = join(dir, 'rollback-tags');
  writeFileSync(dockerLog, '');
  writeFileSync(rollbackTags, (scenario.tags ?? []).map(tag => `${tag}\n`).join(''));
  const timeoutMs = scenario.timeoutMs ?? SPAWN_TIMEOUT_MS;
  const bash = (args: string[]) => {
    const r = spawnSync('bash', args, {
      env: {
        ...process.env, PATH: `${FAKES.bin}:${GIT_DIR}:${process.env.PATH}`, BASH_ENV: FAKES.bashEnv, TMPDIR: dir, ENV_FILE: envFile,
        ENV_BACKUP_DIR: join(dir, 'backups'), MISSING_IMAGES: missingImages,
        DOCKER_LOG: dockerLog, ROLLBACK_TAGS: rollbackTags, HEALTH_TIMEOUT: '0',
        KEEP_ROLLBACK: '5', DEPLOY_TEST_FAIL_BUILD: scenario.failBuild ? '1' : '',
        DEPLOY_TEST_FAIL_UP: scenario.failUp ?? '', DEPLOY_TEST_UNHEALTHY: scenario.unhealthy ?? '',
        DEPLOY_TEST_FAIL_PRUNE: scenario.failPrune ?? '', CONTAINERD_STORE: scenario.containerdStore ? '1' : '',
        DEPLOY_TEST_FAIL_MIGRATE: String(scenario.failMigrate ?? 0),
      },
      encoding: 'utf8', timeout: timeoutMs,
    });
    // A killed child has status null; name the limit and the signal instead of a bare null.
    if (r.status === null) {
      throw new Error(`deploy script timed out or was killed: signal ${r.signal}, limit ${timeoutMs} ms, ${r.error?.message ?? 'no spawn error'}\n${r.stdout}${r.stderr}`);
    }
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const run = (...args: string[]) => bash([join(repo, 'deploy/deploy.sh'), ...args]);
  // The old documented migration order: build by hand before deploy.sh runs.
  const buildByHand = () => bash(['-c', 'cd "$1" && docker compose -f deploy/docker-compose.yml build api web', 'build', repo]);
  const pruneTags = () => bash(['-c', 'source "$1"; prune_rollback_tags wobble-beach-web', 'prune-tags', join(repo, 'deploy/deploy.sh')]);
  return { run, buildByHand, pruneTags, git, rollbackTags: () => readFileSync(rollbackTags, 'utf8'), env: () => readFileSync(envFile, 'utf8'), calls: () => readFileSync(dockerLog, 'utf8') };
}

afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

// One start of the script for all tests that read the result of exactly the same run.
const sharedRuns = new Map<string, { status: number; out: string; calls: string }>();
function deployOnce(scenario: DeployScenario = {}, ...flags: string[]) {
  const key = JSON.stringify([scenario, flags]);
  let result = sharedRuns.get(key);
  if (!result) {
    const t = setup('', scenario);
    result = { ...t.run('--no-pull', ...flags), calls: t.calls() };
    sharedRuns.set(key, result);
  }
  return result;
}

// Each test runs the script and several real git and text commands; under a loaded
// `pnpm check` that took over 5 s. The limit matches two spawnSync calls of SPAWN_TIMEOUT_MS each.
const SPAWN_TESTS = { timeout: 2 * SPAWN_TIMEOUT_MS };

describe('deploy with unresolvable running images', SPAWN_TESTS, () => {
  it('prunes old build cache and only Wobble dangling images after both health checks', () => {
    const r = deployOnce();
    expect(r.status, r.out).toBe(0);
    const calls = r.calls.trim().split('\n');
    const prunes = calls.filter(call => call.includes(' prune '));
    console.log('cleanup measurements:', JSON.stringify({ cachePrunes: prunes.filter(call => call.startsWith('builder ')).length,
      cacheAgeHours: prunes.find(call => call.startsWith('builder '))?.match(/until=(\d+)h/)?.[1] ?? null,
      imagePrunes: prunes.filter(call => call.startsWith('image ')).length }));
    expect(prunes).toEqual([
      'builder prune -f --keep-storage 4GB',
      'image prune -f --filter label=com.docker.compose.project=wobble-beach',
    ]);
    for (const svc of ['api', 'web']) {
      const health = calls.findIndex(call => call.includes('{{if .State.Health}}') && call.endsWith(`cid-${svc}`));
      expect(health).toBeGreaterThanOrEqual(0);
      expect(calls.indexOf('builder prune -f --keep-storage 4GB')).toBeGreaterThan(health);
    }
  });

  it.each<DeployScenario>([{ failBuild: true }, { failUp: 'api' }, { failUp: 'web' }, { unhealthy: 'api' }, { unhealthy: 'web' }])(
    'never prunes on a failed deploy or its automatic rollback: %j', scenario => {
      const r = deployOnce(scenario);
      expect(r.status, r.out).toBe(1);
      expect(r.calls).not.toMatch(/^(builder prune|image prune|rmi) /m);
      expect(r.out).not.toContain('deployment done');
      if (!scenario.failBuild) expect(r.calls).toContain('--force-recreate');
    },
  );

  it('never prunes when a failed deploy skips rollback', () => {
    const t = setup('', { failUp: 'web' });
    const r = t.run('--no-pull', '--no-rollback');
    expect(r.status, r.out).toBe(1);
    expect(r.out).toContain('rollback skipped');
    expect(t.calls()).not.toMatch(/^(builder prune|image prune|rmi) /m);
  });

  it('never prunes during an explicit rollback', () => {
    const t = setup('', { tags: ['rollback-20261101-000000'] });
    const r = t.run('rollback');
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('Rollback done');
    expect(t.calls()).not.toMatch(/^(builder prune|image prune|rmi) /m);
  });

  it.each(['builder', 'image'])('reports %s cleanup failure without rolling back a healthy deploy', failPrune => {
    const t = setup('', { failPrune });
    const r = t.run('--no-pull');
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('WARNING:');
    expect(r.out).toContain('deployment done');
    expect(t.calls().match(/^(builder|image) prune /gm)).toHaveLength(2);
    expect(t.calls()).not.toContain('--force-recreate');
  });

  it('keeps five rollback tags and every manually set tag without deleting current images', () => {
    const tags = ['latest', 'release-manual', ...Array.from({ length: 7 }, (_, i) => `rollback-2026110${i + 1}-000000`)];
    const t = setup('', { tags });
    const r = t.pruneTags();
    expect(r.status, r.out).toBe(0);
    const removed = t.calls().trim().split('\n').filter(call => call.startsWith('rmi '));
    console.log('rollback tags retained:', 7 - removed.length);
    expect(removed).toEqual(['rmi wobble-beach-web:rollback-20261102-000000', 'rmi wobble-beach-web:rollback-20261101-000000']);
    expect(7 - removed.length).toBe(5);
  });
  it('logs once per service and completes build, build-id write and recreate with --no-rollback', () => {
    const t = setup('api web');
    const r = t.run('--no-pull', '--no-rollback');
    const missingLines = Object.fromEntries(['api', 'web'].map(svc => [
      svc, (r.out.match(new RegExp(`\\[deploy\\] ${svc}: no rollback image[^\\n]*`, 'g')) ?? []).length,
    ]));
    expect(missingLines).toEqual({ api: 1, web: 1 });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('deployment done');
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
    expect(r.out).toContain(`${svc}: deployment without rollback image aborted`);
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
    expect(r.out).toContain(`${svc}: no rollback image`);
    expect(t.calls()).toMatch(new RegExp(`^tag sha256:old-${available} wobble-beach-${available}:rollback-`, 'm'));
    expect(t.calls()).not.toMatch(new RegExp(`^tag sha256:old-${svc} `, 'm'));
    expect(t.env()).toContain(`SIGNAL_BUILD_IDS=${BUILD_ID}\n`);
    expect(t.calls()).toMatch(/compose .* up -d --no-deps --no-build web/);
  });

  it.each([[], ['--no-rollback']])('still tags both resolvable running images with flags %j', (...flags) => {
    const r = deployOnce({}, ...flags);
    expect(r.status, r.out).toBe(0);
    for (const svc of ['api', 'web']) {
      expect(r.calls).toMatch(new RegExp(`^tag sha256:old-${svc} wobble-beach-${svc}:rollback-`, 'm'));
    }
    expect(r.out).not.toContain('no rollback image');
    expect(r.out).toContain('deployment done');
  });

  it('names the timeout and the signal when the deploy script is killed', () => {
    const t = setup('', { timeoutMs: 1 });
    expect(() => t.run('--no-pull')).toThrow(/timed out.*SIGTERM/);
  });
});

describe('deploy with a migration (#1392)', SPAWN_TESTS, () => {
  const containerdStore = true;
  const order = (calls: string[], pattern: RegExp) => calls.findIndex(call => pattern.test(call));

  it('loses the rollback images when the build runs by hand before deploy.sh (containerd store)', () => {
    const t = setup('', { containerdStore });
    expect(t.buildByHand().status).toBe(0);
    const r = t.run('--no-pull');
    expect(r.status).toBe(1);
    expect(r.out).toContain('api: deployment without rollback image aborted');
  });

  it('tags, builds, migrates, then recreates, and keeps a rollback tag the build cannot drop', () => {
    const t = setup('', { containerdStore });
    const r = t.run('--no-pull');
    expect(r.status, r.out).toBe(0);
    const calls = t.calls().trim().split('\n');
    const steps = [/^tag sha256:old-api /, /^tag sha256:old-web /, /compose .* build api web$/, /^migrate\.sh$/,
      /compose .* up -d --no-deps --no-build api$/, /compose .* up -d --no-deps --no-build web$/].map(p => order(calls, p));
    expect(steps.every(i => i >= 0), calls.join('\n')).toBe(true);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    expect(t.rollbackTags().match(/^rollback-/gm)).toHaveLength(2);
    expect(r.out).toContain('deployment done');
  });

  it.each([[1, 'migration failed'], [3, 'dump failed']] as const)(
    'leaves the old containers and deploy/.env untouched when migrate.sh exits %i', (failMigrate, message) => {
      const t = setup('', { containerdStore, failMigrate, tags: ['rollback-20261101-000000'] });
      const r = t.run('--no-pull');
      expect(r.status).toBe(1);
      expect(r.out).toContain(message);
      expect(t.calls()).not.toMatch(/compose .* up |^(run|builder prune|image prune) /m);
      expect(t.env()).toBe(BASE_ENV);
      // :latest points at the running image again, and only this run's rollback tags are gone, so
      // `deploy.sh rollback` still reaches the release before and the next deploy can tag again.
      for (const svc of ['api', 'web']) {
        expect(t.calls()).toMatch(new RegExp(`^tag wobble-beach-${svc}:rollback-\\d{8}-\\d{6} wobble-beach-${svc}:latest$`, 'm'));
      }
      expect(t.rollbackTags().match(/^rollback-.*/gm)).toEqual(['rollback-20261101-000000']);
    },
  );

  it('says that applied migrations stay in the database after a health-check rollback', () => {
    const r = deployOnce({ unhealthy: 'api' });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/rolled back.*migrations stay in the database/);
  });

  it('skips the migration step with --no-migrate', () => {
    const t = setup('', { containerdStore });
    const r = t.run('--no-pull', '--no-migrate');
    expect(r.status, r.out).toBe(0);
    expect(t.calls()).not.toMatch(/^migrate\.sh$/m);
    expect(r.out).toContain('deployment done');
  });
});
