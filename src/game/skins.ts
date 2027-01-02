import { teamMatch } from './team-match';
import { defaultSkinRef } from '../config/skin';
import type { Profile, SkinRef } from '../config/types';
import type { Side } from '../sim/types';
import { withItem } from '../profile/inventory';
import { visibleFeatures } from '../profile/features';
import type { AppState, Session } from './state';

const copy = (s: SkinRef | undefined): SkinRef => s ? { id: s.id, parts: [...s.parts] } : defaultSkinRef();

/**
 * Skin per side from the profile playing there; without a profile the default skin. For a match only: in the menu phase
 * `session.skins` holds the menu figure, which only the functions below write (#3334). The setup screen draws its own figures.
 */
export function assignSkins(app: AppState, profileOf: (side: Side) => Profile | null): void {
  if (app.session.mode === 'online') { assignOnlineSkins(app); return; }
  const looks = visibleFeatures(app.session).skins ? teamMatch(app.session)?.looks : undefined;
  for (const i of [0, 1] as const) app.session.skins[i] = looks ? copy(looks[i].skin) : localSkin(app, i, app.session.botIdentities, profileOf);
}

/** The skin a side wears in a local match between `bots` and the seated profiles; Purist mode: the default skin for everyone. */
export function localSkin(app: AppState, side: Side, bots: Session['botIdentities'], profileOf: (side: Side) => Profile | null): SkinRef {
  const s = app.session, bot = s.mode === 'bots' || (s.mode === 'bot' && side === 1);
  return visibleFeatures(s).skins ? copy(bot ? bots[side]?.skin : profileOf(side)?.skin) : defaultSkinRef();
}

/** Online: skin per side from the handshake cosmetics (`[host, guest]`); Purist mode shows the default skin here too. */
export function assignOnlineSkins(app: AppState): void {
  const skinsOn = visibleFeatures(app.session).skins;
  const looks = teamMatch(app.session)?.looks;
  for (const i of [0, 1] as const) app.session.skins[i] = skinsOn ? copy(looks ? looks[i].skin : app.session.online.cosmetics[i].skin) : defaultSkinRef();
}

/** Only the menu phase shows the menu figure: in a match skins and colours belong to its players, and a late purchase answer must not change them (#2709, #2739). */
export const showsMenuFigure = (app: AppState): boolean => app.session.match.phase === 'menu';

/** Menu figure = active profile (side 0); side 1 wears the default. Does nothing outside the menu phase. */
export function assignMenuSkins(app: AppState, profile: Profile | null): void {
  if (!showsMenuFigure(app)) return;
  app.session.skins[0] = visibleFeatures(app.session).skins ? copy(profile?.skin) : defaultSkinRef();
  app.session.skins[1] = defaultSkinRef();
}

/**
 * Inventory preview: the menu figure wears the items (even if not owned) on the stored skin, in one assignment so a frame never
 * draws half a set; the profile stays untouched. Each item replaces its slot, in order, like `equipSet` wears a set.
 */
export function previewSkin(app: AppState, profile: Profile, itemIds: readonly string[]): void {
  if (!showsMenuFigure(app)) return;
  app.session.skins[0] = copy(itemIds.reduce(withItem, profile.skin));
}

/** Preview of a whole saved outfit (#2687): the menu figure wears exactly this skin, so a place it leaves empty is empty. */
export function previewWholeSkin(app: AppState, skin: SkinRef): void {
  if (showsMenuFigure(app)) app.session.skins[0] = copy(skin);
}

/** Discard the preview: the menu figure wears the stored skin again. */
export function clearPreview(app: AppState, profile: Profile | null): void { assignMenuSkins(app, profile); }

/** Equip: the profile wears the new skin at once, and so does the menu figure in the menu; a running match keeps its skins. The caller saves. */
export function equipSkin(app: AppState, profile: Profile, skin: SkinRef): void {
  profile.skin = copy(skin);
  assignMenuSkins(app, profile);
}
