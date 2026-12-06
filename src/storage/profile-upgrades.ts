import { BALL_EQUIPMENT_VERSION, DEFAULT_BALL, equippedBall, legacyBall } from '../data/balls';
import { COLORS, FREE_COLORS, type ColorName } from '../data/colors';
import { colorItemId, exclusiveHead, normInventory, ownedFromSkin, validSkinRef } from '../data/items';
import { defaultSkinRef } from '../config/skin';
import { isRecord } from './sync-state-codec';
import type { Profile, SkinRef } from '../config/types';

/** The stored inventory format of a profile document, by its `ballEquipmentVersion` field. Every upgrade decision for profiles lives here. */

/** A stored profile written before the current inventory format (unversioned or version 1): re-projected once on load. */
export const needsInventoryUpgrade = (old: Record<string, unknown>): boolean => old.ballEquipmentVersion === undefined || old.ballEquipmentVersion === 1;

/** A version this build does not know (written by a newer build): unreadable, and never to be overwritten. */
export const isFutureProfileVersion = (version: unknown): boolean =>
  version !== undefined && version !== 1 && version !== BALL_EQUIPMENT_VERSION;

/**
 * The decoded profiles whose stored document is an upgrade source. `raw` holds the stored documents by id; only
 * recognised persisted legacy profiles are upgrade sources, a missing or non-record document never is.
 */
export function profilesToUpgrade(profiles: readonly Profile[], raw: ReadonlyMap<string, unknown>): Profile[] {
  return profiles.filter(p => { const old = raw.get(p.id); return isRecord(old) && needsInventoryUpgrade(old); });
}

function normSkin(s: unknown): SkinRef {
  const o = s as Record<string, unknown> | null;
  if (!o || typeof o.id !== 'string') return defaultSkinRef();
  const parts: string[] = Array.isArray(o.parts) ? o.parts.filter((x: unknown): x is string => typeof x === 'string') : [];
  // the catalogue alone decides validity (unknown head shape, unknown items); hair-or-head-shape (`exclusiveHead`) follows on read
  return validSkinRef({ id: o.id, parts });
}

/** Normalise equipment and apply supported legacy upgrades without mutating the source or writing to a store. */
export function upgradeProfileEquipment(source: Record<string, unknown>): Pick<Profile, 'color' | 'ball' | 'ballEquipmentVersion' | 'skin' | 'inventory'> | null {
  // Unversioned and version-1 profiles are upgrade sources. Future formats must remain unreadable.
  const version = source.ballEquipmentVersion;
  if (isFutureProfileVersion(version)) return null;
  const stored = normSkin(source.skin);
  // without `inventory` (old profile) the equipped set counts as owned, also the head shape under hair; free items are always included
  const owned: string[] = Array.isArray(source.inventory) ? source.inventory.filter((x: unknown): x is string => typeof x === 'string') : ownedFromSkin(stored);
  // hair-or-head-shape applies only on read; it is written only at the next real change (going back to the old version loses nothing)
  const skin = exclusiveHead(stored);
  const historicalBall = version === undefined ? legacyBall(source.ball) : undefined;
  // Retain the codec's property-key coercion for untyped stored colours.
  const validColor = Object.prototype.hasOwnProperty.call(COLORS, source.color as PropertyKey);
  // Upgrade: the five free colours plus the colour the profile wears now. Never charges or refunds gold.
  const upgrading = needsInventoryUpgrade(source);
  const worn = upgrading && validColor ? [colorItemId(source.color as ColorName)] : [];
  const inventory = normInventory([...owned, ...(historicalBall ? [historicalBall] : []), ...(upgrading ? FREE_COLORS.map(colorItemId) : []), ...worn]);
  // Version 2: a colour the profile does not own falls back to Orange without a grant.
  const colorOwned = validColor && (upgrading || inventory.includes(colorItemId(source.color as ColorName)));
  return {
    color: colorOwned ? source.color as ColorName : 'Orange',
    ball: historicalBall ?? equippedBall({ ball: version !== undefined ? source.ball : DEFAULT_BALL, inventory }),
    ballEquipmentVersion: BALL_EQUIPMENT_VERSION,
    skin,
    inventory,
  };
}
