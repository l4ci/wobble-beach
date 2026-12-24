// One Vite port per asset test file, so the files can run side by side (node --test --test-concurrency).
// The slots are consecutive from ROTA_PORT_BASE; the `assets` step of scripts/gate-lib.mjs reserves one port per slot
// (tests/unit/scripts/gate-lib.test.ts fails when a slot is added without widening it).
import { assetPortBase } from '../../scripts/asset-boot.mjs';

export const ASSET_SLOTS = ['eyes', 'item-images', 'logo-ball', 'monocle', 'mouth-parts', 'present-ball', 'santa-beard', 'sheet', 'winter', 'body-parts', 'head-shapes', 'helmet-face'];

export function assetPort(name) {
  const slot = ASSET_SLOTS.indexOf(name);
  if (slot < 0) throw new Error(`asset test "${name}" has no port slot in tests/assets/asset-port.mjs`);
  return assetPortBase() + slot;
}
