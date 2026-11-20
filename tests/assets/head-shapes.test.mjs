import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { assetPort } from './asset-port.mjs';

// Head-shape raster, radial peaks and sheet geometry. The cap-sheet hash is left out (TODO in the script).
// Port: its slot in asset-port.mjs.
test('head shapes keep their pixels, one outline and the expected peaks; sheet covers every hat and hair', () => {
  const port = assetPort('head-shapes');
  const r = spawnSync(process.execPath, ['scripts/check-head-shapes.mjs', '--sheet'], {
    encoding: 'utf8',
    env: { ...process.env, ROTA_PORT_BASE: String(port) },
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`.slice(-4000));
});
