import type { SkinRef } from '../config/types';
import { allSkinPartsLoaded, DEFAULT_SKIN_REF, loadAllSkinParts, resolveSkin, skinPartsLoaded } from '../render/skins/registry';
import type { Skin } from '../render/skins/types';

/** Pause after a failed load before the next one may start (offline, a chunk a deploy removed): no request storm per frame. */
const RETRY_MS = 5_000;
let attempt: Promise<void> | null = null;

/** Starts one shared load of every skin part (#2091); after a failure, a call a while later tries again. */
export function preloadSkinParts(): void {
  attempt ??= loadAllSkinParts().catch(() => { setTimeout(() => { attempt = null; }, RETRY_MS); });
}

/** For a per-tick check: true when every skin part is loaded; false starts their load, and a later tick asks again. */
export function skinPartsReady(): boolean {
  if (allSkinPartsLoaded()) return true;
  preloadSkinParts();
  return false;
}

/**
 * The skin a frame draws for `ref`. A skin whose parts are not there yet (a chunk failed at boot) draws as the default look
 * with no parts, never with a part missing, and its parts load meanwhile; the first frame after they arrive shows it.
 */
export function drawableSkin(ref: SkinRef): Skin {
  if (allSkinPartsLoaded() || skinPartsLoaded([ref])) return resolveSkin(ref);
  preloadSkinParts();
  return resolveSkin(DEFAULT_SKIN_REF);
}
