import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// Exact-pixel controls (fixed part list) + body containment; belt overhang is the named KNOWN_OVERHANG in the script.
// Port: ROTA_PORT_BASE + 2 (+1 is mouth-parts.test.mjs).
test('body-bound parts stay inside the body fill, control parts keep their pixels', () => {
  const port = Number(process.env.ROTA_PORT_BASE ?? 5199) + 2;
  const r = spawnSync(process.execPath, ['scripts/check-body-parts.mjs'], {
    encoding: 'utf8',
    env: { ...process.env, ROTA_PORT_BASE: String(port), BODY_PARTS_REPORT: join(tmpdir(), `body-parts-${port}.json`) },
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`.slice(-4000));
});
