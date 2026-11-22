import type { Profile } from '../config/types';
import type { QuestInventory } from '../config/quests';
import { ownedColors } from './colors';
import { itemById } from '../data/items';
import { ballById, DEFAULT_BALL } from '../data/balls';

/**
 * Only playable owned catalogue IDs enter assignment; unknown future inventory stays in the profile. Shared with the server
 * (#1345), which reads the profile from its stored account collection, so both draw quests from the same inventory.
 */
export function questInventory(profile: Profile | null): QuestInventory {
  const owned = ['bumps', DEFAULT_BALL, ...(profile?.inventory ?? [])];
  return { colors: ownedColors(profile), items: [...new Set(owned.filter(id => itemById(id)))].sort(), balls: [...new Set(owned.filter(id => ballById(id)))].sort() };
}
