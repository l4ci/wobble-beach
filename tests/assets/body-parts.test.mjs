import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { assetPort } from './asset-port.mjs';

// Exact-pixel controls (fixed part list) + body containment; belt overhang is the named KNOWN_OVERHANG in the script.
// Port: its slot in asset-port.mjs.
test('body-bound parts stay inside the body fill, control parts keep their pixels', () => {
  const port = assetPort('body-parts');
  const r = spawnSync(process.execPath, ['scripts/check-body-parts.mjs'], {
    encoding: 'utf8',
    env: { ...process.env, ROTA_PORT_BASE: String(port), BODY_PARTS_REPORT: join(tmpdir(), `body-parts-${port}.json`) },
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`.slice(-4000));
});

test('freckles stay inside the body in thumbnails and deformed match frames', () => {
  // Reuse this file's port after the preceding synchronous probe has closed it.
  const r = spawnSync(process.execPath, ['--test', 'tests/assets/freckles.mjs'], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`.slice(-4000));
});
