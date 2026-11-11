import { BALL_EQUIPMENT_VERSION } from '../data/balls';
import { isRecord } from './sync-state-codec';
import type { Profile } from '../config/types';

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
