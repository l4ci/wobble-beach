import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = join(process.cwd(), 'deploy/deploy.sh');

// Fake docker answers every call with nothing; a fake flock always grants the lock. The first step after the
// password check that needs Docker (`db` must run) then stops the deploy, so nothing outside the fixture changes.
function deploy(envText: string) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-pw-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  for (const tool of ['docker', 'flock']) {
    writeFileSync(join(bin, tool), '#!/bin/sh\nexit 0\n');
    chmodSync(join(bin, tool), 0o755);
  }
  const envFile = join(dir, '.env');
  writeFileSync(envFile, envText, { mode: 0o600 });
  const r = spawnSync('bash', ['-c', `source "${SCRIPT}"; cmd_deploy --no-pull`], {
    env: { PATH: `${bin}:/usr/bin:/bin`, ENV_FILE: envFile, TMPDIR: dir, HOME: dir },
    encoding: 'utf8',
  });
  return { status: r.status, out: r.stdout + r.stderr };
}

describe('deploy/deploy.sh database password (#1867)', () => {
  for (const [label, env] of [
    ['the .env.example placeholder', 'POSTGRES_PASSWORD=change-me\n'],
    ['the quoted placeholder', 'POSTGRES_PASSWORD="change-me"\n'],
    ['an empty value', 'POSTGRES_PASSWORD=\n'],
    ['a missing key', 'API_PORT=8093\n'],
  ] as const) {
    it(`refuses ${label} before touching Docker`, () => {
      const r = deploy(env);
      expect(r.status).toBe(1);
      expect(r.out).toContain('POSTGRES_PASSWORD');
      expect(r.out).not.toContain('container db is not running');
    });
  }

  it('accepts a real password and never prints it', () => {
    const r = deploy('POSTGRES_PASSWORD=hunter2-never-print-me\n');
    expect(r.out).toContain('container db is not running');
    expect(r.out).not.toContain('hunter2');
  });
});
