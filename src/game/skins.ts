import { defaultSkinRef } from '../config/skin';
import type { Profile, SkinRef } from '../config/types';
import type { Side } from '../sim/types';
import { withItem } from '../profile/inventory';
import { visibleFeatures } from '../profile/features';
import type { AppState } from './state';

const copy = (s: SkinRef | undefined): SkinRef => s ? { id: s.id, parts: [...s.parts] } : defaultSkinRef();

/** Skin je Seite aus dem Profil, das dort spielt; ohne Profil der Standard-Skin. */
export function assignSkins(app: AppState, profileOf: (side: Side) => Profile | null): void {
  if (app.session.mode === 'online') { assignOnlineSkins(app); return; }
  const skinsOn = visibleFeatures(app.session).skins;   // Puristen-Modus: Standard-Skin für alle
  for (const i of [0, 1] as const) {
    const bot = app.session.mode === 'bots' || (app.session.mode === 'bot' && i === 1);
    app.session.skins[i] = skinsOn ? copy(bot ? app.session.botIdentities[i]?.skin : profileOf(i)?.skin) : defaultSkinRef();
  }
}

/** Online: Skin je Seite aus den Handshake-Kosmetika (`[host, guest]`); der Puristen-Modus zeigt auch hier den Standard-Skin. */
export function assignOnlineSkins(app: AppState): void {
  const skinsOn = visibleFeatures(app.session).skins;
  for (const i of [0, 1] as const) app.session.skins[i] = skinsOn ? copy(app.session.online.cosmetics[i].skin) : defaultSkinRef();
}

/** Menü-Figur = aktives Profil (Seite 0); Seite 1 trägt den Standard. */
export function assignMenuSkins(app: AppState, profile: Profile | null): void {
  app.session.skins[0] = visibleFeatures(app.session).skins ? copy(profile?.skin) : defaultSkinRef();
  app.session.skins[1] = defaultSkinRef();
}

/** Vorschau im Inventar: die Menüfigur trägt das Item (auch ohne Besitz) auf dem gespeicherten Skin; das Profil bleibt unberührt. */
export function previewSkin(app: AppState, profile: Profile, itemId: string): void {
  app.session.skins[0] = copy(withItem(profile.skin, itemId));
}

/** Vorschau verwerfen: die Menüfigur trägt wieder den gespeicherten Skin. */
export function clearPreview(app: AppState, profile: Profile | null): void { assignMenuSkins(app, profile); }

/** Ausrüsten im Menü: das Profil trägt den neuen Skin und die Menüfigur wechselt sofort. Speichern ruft der Aufrufer. */
export function equipSkin(app: AppState, profile: Profile, skin: SkinRef): void {
  profile.skin = copy(skin);
  assignMenuSkins(app, profile);
}
