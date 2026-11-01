import type { FaceKind } from '../render/skins/types';
import type { SkinRef } from '../storage/types';

export interface DebugApi {
  setFaces(k: [FaceKind, FaceKind]): void;
  setSkins(r: [SkinRef, SkinRef]): void;
}

declare global {
  interface Window { __wbDebug?: DebugApi }
}

/** Test-Hook für die visuellen Szenarien; nur mit `?wbdebug=1` aktiv. */
export function installDebugHook(search: string, api: DebugApi, target: Window): void {
  if (new URLSearchParams(search).get('wbdebug') === '1') target.__wbDebug = api;
}
