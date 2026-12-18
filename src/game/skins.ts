import { defaultSkinRef } from '../config/skin';
import type { Profile, SkinRef } from '../config/types';
import type { Side } from '../sim/types';
import { withItem } from '../profile/inventory';
import { visibleFeatures } from '../profile/features';
import type { AppState } from './state';

const copy = (s: SkinRef | undefined): SkinRef => s ? { id: s.id, parts: [...s.parts] } : defaultSkinRef();

/** Skin per side from the profile playing there; without a profile the default skin. */
export function assignSkins(app: AppState, profileOf: (side: Side) => Profile | null): void {
  if (app.session.mode === 'online') { assignOnlineSkins(app); return; }
  const skinsOn = visibleFeatures(app.session).skins;   // Purist mode: default skin for everyone
  for (const i of [0, 1] as const) {
    const bot = app.session.mode === 'bots' || (app.session.mode === 'bot' && i === 1);
    app.session.skins[i] = skinsOn ? copy(bot ? app.session.botIdentities[i]?.skin : profileOf(i)?.skin) : defaultSkinRef();
  }
}

/** Online: skin per side from the handshake cosmetics (`[host, guest]`); Purist mode shows the default skin here too. */
export function assignOnlineSkins(app: AppState): void {
  const skinsOn = visibleFeatures(app.session).skins;
  for (const i of [0, 1] as const) app.session.skins[i] = skinsOn ? copy(app.session.online.cosmetics[i].skin) : defaultSkinRef();
}

/** Menu figure = active profile (side 0); side 1 wears the default. */
export function assignMenuSkins(app: AppState, profile: Profile | null): void {
  app.session.skins[0] = visibleFeatures(app.session).skins ? copy(profile?.skin) : defaultSkinRef();
  app.session.skins[1] = defaultSkinRef();
}

/**
 * Inventory preview: the menu figure wears the items (even if not owned) on the stored skin, in one assignment so a frame never
 * draws half a set; the profile stays untouched. Each item replaces its slot, in order, like `equipSet` wears a set.
 */
export function previewSkin(app: AppState, profile: Profile, itemIds: readonly string[]): void {
  app.session.skins[0] = copy(itemIds.reduce(withItem, profile.skin));
}

/** Discard the preview: the menu figure wears the stored skin again. */
export function clearPreview(app: AppState, profile: Profile | null): void { assignMenuSkins(app, profile); }

/** Equip in the menu: the profile wears the new skin and the menu figure changes at once. The caller saves. */
export function equipSkin(app: AppState, profile: Profile, skin: SkinRef): void {
  profile.skin = copy(skin);
  assignMenuSkins(app, profile);
}
