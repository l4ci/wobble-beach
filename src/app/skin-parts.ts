import type { SkinRef } from '../config/types';
import { allSkinPartsLoaded, DEFAULT_SKIN_REF, loadAllSkinParts, loadSkinParts, resolveSkin, skinPartsLoaded } from '../render/skins/registry';
import type { Skin } from '../render/skins/types';

/** Pause after a failed load before the next one may start (offline, a chunk a deploy removed): no request storm per frame. */
const RETRY_MS = 5_000;
let attempt: Promise<void> | null = null;
let held = false;

/** From here until `releaseSkinPreload` no shared load starts: boot keeps the line free for what the boot screen waits for (#2868). Loads of worn parts never wait. */
export function holdSkinPreload(): void { held = true; }
export function releaseSkinPreload(): void { held = false; }

/** Starts one shared load of every skin part (#2091), unless boot holds it; after a failure, a call a while later tries again. Settles with that load, never rejects. */
export async function preloadSkinParts(): Promise<void> {
  if (held) return;
  await (attempt ??= loadAllSkinParts().catch(() => { setTimeout(() => { attempt = null; }, RETRY_MS); }));
}

/** For a per-tick check: true when every skin part is loaded; false starts their load, and a later tick asks again. */
export function skinPartsReady(): boolean {
  if (allSkinPartsLoaded()) return true;
  void preloadSkinParts();
  return false;
}

/** What a match must wait for before it draws `skins`: null when their parts are there, else the load of just these parts (#2648). */
export function pendingSkinParts(skins: readonly SkinRef[]): Promise<void> | null {
  return skinPartsLoaded(skins) ? null : loadSkinParts(skins);
}

/** The same for every part, for matches whose later looks are not known yet; null when all are loaded. */
export function pendingAllSkinParts(): Promise<void> | null {
  return allSkinPartsLoaded() ? null : loadAllSkinParts();
}

/**
 * The skin a frame draws for `ref`. A skin whose parts are not there yet (a chunk failed at boot) draws as the default look
 * with no parts, never with a part missing, and its parts load meanwhile; the first frame after they arrive shows it.
 */
export function drawableSkin(ref: SkinRef): Skin {
  if (allSkinPartsLoaded() || skinPartsLoaded([ref])) return resolveSkin(ref);
  void preloadSkinParts();
  return resolveSkin(DEFAULT_SKIN_REF);
}
