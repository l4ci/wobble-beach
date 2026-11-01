import type { Profile, SkinRef } from '../storage/types';
import type { Side } from '../sim/types';
import type { AppState } from './state';

export const DEFAULT_SKIN: SkinRef = { id: 'bumps', parts: [] };

/** Skin je Seite aus dem Profil, das dort spielt; ohne Profil der Standard-Skin. */
export function assignSkins(app: AppState, profileOf: (side: Side) => Profile | null): void {
  for (const i of [0, 1] as const) app.session.skins[i] = profileOf(i)?.skin ?? DEFAULT_SKIN;
}
