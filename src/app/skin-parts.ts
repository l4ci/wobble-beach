import { allSkinPartsLoaded, loadAllSkinParts } from '../render/skins/registry';

let attempt: Promise<void> | null = null;

/**
 * For a per-tick check (#2091): true when every skin part is loaded; false starts one load of them all and the caller asks
 * again on a later tick. A failed load is not repeated from here (offline): a screen or a match start tries again.
 */
export function skinPartsReady(): boolean {
  if (allSkinPartsLoaded()) return true;
  attempt ??= loadAllSkinParts().catch(() => {});
  return false;
}
