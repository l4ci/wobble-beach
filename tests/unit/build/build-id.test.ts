import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const checkout = fileURLToPath(new URL('../../../', import.meta.url));
const configFile = join(checkout, 'vite.config.ts');
let fixture: string;

// Resolve the real config in a fresh process so its module-level BUILD_ID is recomputed.
// Only the hash inputs come from the scratch checkout; no game bundle is needed.
function buildId(): string {
  return execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { loadConfigFromFile } from 'vite';
    process.chdir(process.argv[1]);
    const result = await loadConfigFromFile({ command: 'build', mode: 'production' }, process.argv[2]);
    if (!result?.config.define?.__WB_BUILD__) throw new Error('Missing build id');
    process.stdout.write(JSON.parse(result.config.define.__WB_BUILD__));
  `, fixture, configFile], { cwd: checkout, env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8' });
}

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), 'wb-build-id-'));
  mkdirSync(join(fixture, 'src'), { recursive: true });
  mkdirSync(join(fixture, 'packages/shared/src/nested'), { recursive: true });
  writeFileSync(join(fixture, 'src/main.ts'), 'export const client = 1;\n');
  writeFileSync(join(fixture, 'packages/shared/src/nested/protocol.ts'), 'export const stride = 30;\n');
  writeFileSync(join(fixture, 'package.json'), JSON.stringify({ version: '1.0.0' }));
});
afterEach(() => rmSync(fixture, { recursive: true, force: true }));

describe('build id', () => {
  it('changes when only a nested shared source file changes', () => {
    const before = buildId();
    writeFileSync(join(fixture, 'packages/shared/src/nested/protocol.ts'), 'export const stride = 60;\n');
    expect(buildId()).not.toBe(before);
  });

  it('stays stable across config resolutions with unchanged inputs', () => {
    const first = buildId();
    expect(first).toMatch(/^[a-f0-9]{12}$/);
    expect(buildId()).toBe(first);
  });
});
