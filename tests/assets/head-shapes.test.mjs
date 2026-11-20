import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

// Head-shape raster, radial peaks and sheet geometry. The cap-sheet hash is left out (TODO in the script).
// Port: ROTA_PORT_BASE + 3.
test('head shapes keep their pixels, one outline and the expected peaks; sheet covers every hat and hair', () => {
  const port = Number(process.env.ROTA_PORT_BASE ?? 5199) + 3;
  const r = spawnSync(process.execPath, ['scripts/check-head-shapes.mjs', '--sheet'], {
    encoding: 'utf8',
    env: { ...process.env, ROTA_PORT_BASE: String(port) },
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`.slice(-4000));
});
