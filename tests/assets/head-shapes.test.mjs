import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { assetPort } from './asset-port.mjs';

// Head-shape raster, radial peaks and sheet geometry. The cap-alone pixel hash is included.
// Port: its slot in asset-port.mjs.
test('head shapes keep their pixels, one outline and the expected peaks; sheet covers every hat and hair', () => {
  const port = assetPort('head-shapes');
  const r = spawnSync(process.execPath, ['scripts/check-head-shapes.mjs', '--sheet'], {
    encoding: 'utf8',
    env: { ...process.env, ROTA_PORT_BASE: String(port) },
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`.slice(-4000));
});

// Reuse the head-shape listener slot after the silhouette check above has closed.
test('five head items meet the head and clear default and large eyes', () => {
  const r = spawnSync(process.execPath, ['--test', 'tests/assets/head-fit.mjs'], {
    encoding: 'utf8',
    env: { ...process.env, ROTA_PORT_BASE: String(assetPort('head-shapes')) },
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`.slice(-6000));
});
