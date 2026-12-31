import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guard for the defect behind #814: docs/deploy.md told the operator to put SIGNAL_* settings in deploy/.env, but
 * the compose `api` service passes only an explicit list of variables, so those values never reached the container.
 */

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** Server variables compose deliberately does not pass. Each needs a reason. */
const INTERNAL_SERVER_ENV: Readonly<Record<string, string>> = {
  PORT: 'the container always listens on 3000; the host port is API_PORT in the compose port mapping',
  HOST: 'the container binds 0.0.0.0 by default; exposure is controlled by the loopback port mapping',
  APP_VERSION: 'set by the api image (ENV from the VERSION build argument); compose passes it only as a build argument',
  NODE_ENV: 'set to production by the api image (ENV in packages/server/Dockerfile); pg-locks logs a lock order violation there instead of throwing',
};

/** Variables in deploy/.env that docker-compose.yml does not pass but another part of the deployment reads. */
const NON_COMPOSE_ENV: Readonly<Record<string, string>> = {
  SIGNAL_BUILD_GUARD: 'read by deploy/deploy.sh only (switches the quick-match build guard off)',
  ENV_BACKUP_DIR: 'read by deploy/deploy.sh from its own environment (backup directory)',
  KEEP_ENV_BACKUPS: 'read by deploy/deploy.sh from its own environment (env backups kept, default 1)',
  KEEP_DUMPS: 'read by deploy/migrate.sh from its own environment (most dumps kept, the current run included, default 3)',
  KEEP_DUMP_DAYS: 'read by deploy/migrate.sh from its own environment (maximum dump age in days, default 14)',
  SITE_ORIGIN:'set inline when deploy/healthcheck-ping.sh is run by hand (docs/deploy.md, forced-failure test)',
  DEFAULT_POOL_CONFIG: 'a code constant named in prose, not a variable',
  HEALTHCHECK_API_PING_URL: 'read by deploy/healthcheck-ping.sh through the systemd EnvironmentFile',
  HEALTHCHECK_WEB_PING_URL: 'read by deploy/healthcheck-ping.sh through the systemd EnvironmentFile',
  HEALTHCHECK_DISK_PATHS: 'read by deploy/healthcheck-ping.sh through the systemd EnvironmentFile',
  HEALTHCHECK_DISK_MAX_PERCENT: 'read by deploy/healthcheck-ping.sh through the systemd EnvironmentFile',
};

function serverSourceFiles(): string[] {
  const dir = join(ROOT, 'packages/server/src');
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts')).map(f => join(dir, f));
}

/** Names the server reads: env properties, envInt calls and quoted names in the config loaders' env tables. */
function serverEnvNames(): Set<string> {
  const names = new Set<string>();
  for (const file of serverSourceFiles()) {
    const src = readFileSync(file, 'utf8');
    if (!/\benv\b/.test(src)) continue;
    for (const m of src.matchAll(/\benv\.([A-Z][A-Z0-9_]*)\b/g)) names.add(m[1]!);
    for (const m of src.matchAll(/\benv\[\s*'([A-Z][A-Z0-9_]*)'\s*\]/g)) names.add(m[1]!);
    for (const m of src.matchAll(/\benvInt\(\s*env,\s*'([A-Z][A-Z0-9_]*)'/g)) names.add(m[1]!);
    // Loader tables (`ENV_NAMES`, `POOL_ENV_NAMES`, `names`, `bounded('NAME', ...)`, `['A','B']`): quoted ALL_CAPS words with an underscore.
    for (const m of src.matchAll(/'([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)'/g)) names.add(m[1]!);
  }
  return names;
}

/** `NAME` keys of the `api` service `environment:` block in docker-compose.yml. */
function composeApiEnv(): Set<string> {
  const compose = read('deploy/docker-compose.yml');
  const api = /^ {2}api:\n([\s\S]*?)^ {2}\S/m.exec(compose)?.[1] ?? '';
  const env = /^ {4}environment:\n((?: {6}.*\n|\s*\n)*)/m.exec(api)?.[1] ?? '';
  return new Set([...env.matchAll(/^ {6}([A-Z][A-Z0-9_]*):/gm)].map(m => m[1]!));
}

/** Every `${NAME` interpolation in docker-compose.yml, any service. */
function composeInterpolated(): Set<string> {
  return new Set([...read('deploy/docker-compose.yml').matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)].map(m => m[1]!));
}

/** Backticked variable names that docs/deploy.md ties to deploy/.env: bullet keys in a section that mentions the file, and names on a line that mentions it. */
function docsEnvNames(): Set<string> {
  const names = new Set<string>();
  const name = /`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)(?:=[^`]*)?`/g;
  for (const section of read('docs/deploy.md').split(/^#{1,6} /m)) {
    const sectionMentions = section.includes('deploy/.env');
    for (const line of section.split('\n')) {
      if (line.includes('deploy/.env')) for (const m of line.matchAll(name)) names.add(m[1]!);
      else if (sectionMentions) { const lead = /^(?:- |\| )`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)(?:=[^`]*)?`/.exec(line); if (lead) names.add(lead[1]!); }
    }
  }
  return names;
}

describe('deploy env wiring', () => {
  it('finds the names it is meant to guard (sanity)', () => {
    const server = serverEnvNames();
    for (const n of ['SIGNAL_BUILD_IDS', 'SIGNAL_QUICK_PER_IP', 'SIGNAL_SOCKETS_TOTAL', 'PG_POOL_MAX', 'AUTH_IDLE_MS', 'ACCOUNT_MAX_DOCS', 'SMTP_HOST', 'TURN_SECRET', 'DATABASE_URL', 'PORT']) {
      expect(server.has(n), n).toBe(true);
    }
    expect(composeApiEnv().has('DATABASE_URL')).toBe(true);
    expect(docsEnvNames().has('SIGNAL_QUICK_PER_IP')).toBe(true);
  });

  it('compose passes every variable the server reads, except the documented internal ones', () => {
    const passed = composeApiEnv();
    const missing = [...serverEnvNames()].filter(n => !passed.has(n) && !(n in INTERNAL_SERVER_ENV)).sort();
    expect(missing, `server env not passed by the compose api service (add "NAME: \${NAME:-}" or list it in INTERNAL_SERVER_ENV with a reason)`).toEqual([]);
  });

  it('the internal allowlist has no stale entries', () => {
    const read = serverEnvNames();
    const passed = composeApiEnv();
    for (const n of Object.keys(INTERNAL_SERVER_ENV)) {
      expect(read.has(n), `${n} is not read by the server any more`).toBe(true);
      expect(passed.has(n), `${n} is passed by compose; remove it from INTERNAL_SERVER_ENV`).toBe(false);
    }
  });

  it('every deploy/.env variable named in docs/deploy.md reaches compose or is read by another named part', () => {
    const interpolated = composeInterpolated();
    const missing = [...docsEnvNames()].filter(n => !interpolated.has(n) && !(n in NON_COMPOSE_ENV)).sort();
    expect(missing, 'docs/deploy.md names these deploy/.env variables, but docker-compose.yml does not use them').toEqual([]);
  });

  it('deploy/.env.example mentions every variable the compose api service passes', () => {
    const example = read('deploy/.env.example');
    const absent = [...composeApiEnv()].filter(n => !new RegExp(`^#? ?${n}=`, 'm').test(example)
      && !['DATABASE_URL', 'TRUST_PROXY', 'DELETION_JOURNAL_PATH'].includes(n)).sort();
    expect(absent).toEqual([]);
  });
});
