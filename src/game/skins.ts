import { defaultSkinRef } from '../storage/skin';
import type { Profile, SkinRef } from '../storage/types';
import type { Side } from '../sim/types';
import type { AppState } from './state';

const copy = (s: SkinRef | undefined): SkinRef => s ? { id: s.id, parts: [...s.parts] } : defaultSkinRef();

/** Skin je Seite aus dem Profil, das dort spielt; ohne Profil der Standard-Skin. */
export function assignSkins(app: AppState, profileOf: (side: Side) => Profile | null): void {
  for (const i of [0, 1] as const) app.session.skins[i] = copy(profileOf(i)?.skin);
}

/** Menü-Figur = aktives Profil (Seite 0); Seite 1 trägt den Standard. */
export function assignMenuSkins(app: AppState, profile: Profile | null): void {
  app.session.skins[0] = copy(profile?.skin);
  app.session.skins[1] = defaultSkinRef();
}
