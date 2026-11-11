import type { AccountSaveActions, AccountSaveCandidate, AccountSaveView } from '../contracts/account';
import { parseDocKey } from '../../storage/doc-keys';

export interface SoleProfileSaves {
  readonly view: Pick<AccountSaveView, 'status' | 'candidates'>;
  readonly actions: Pick<AccountSaveActions, 'newDevice' | 'select'>;
}
const hasProfile = (c: AccountSaveCandidate): boolean => c.collection.some(doc => parseDocKey(doc.key)?.kind === 'profile');

/**
 * After a sign-in: registers this browser's device if it has none, then picks the account save when it is the only
 * save that holds a profile. Returns true when the account save is active (the page then reloads with it). With no
 * saved profile, or a second save that also holds one, nothing is chosen and the player keeps the choice.
 */
export async function pickSoleProfileSave(saves: SoleProfileSaves | undefined): Promise<boolean> {
  if (!saves) return false;
  if (saves.view.status === 'device-bound') await saves.actions.newDevice();
  const candidates = saves.view.status === 'choose' ? saves.view.candidates : [];
  const mine = candidates.find(c => c.source === 'account' && !c.localId);
  if (!mine || !hasProfile(mine) || candidates.some(c => c !== mine && hasProfile(c))) return false;
  await saves.actions.select('account');
  return saves.view.status === 'ready';
}
