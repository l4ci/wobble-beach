import type { AccountSaveActions, AccountSaveView } from '../contracts/account';

export interface SoleProfileSaves {
  readonly view: Pick<AccountSaveView, 'status' | 'scope'>;
  readonly actions: Pick<AccountSaveActions, 'newDevice'>;
}

/**
 * After a sign-in: registers this browser's device if it has none. The sync adopts the account save on its own when
 * one side is empty or both are equal; a real difference opens the conflict popup instead. Returns true when the
 * account save is active (the page then reloads with it).
 */
export async function pickSoleProfileSave(saves: SoleProfileSaves | undefined): Promise<boolean> {
  if (!saves) return false;
  if (saves.view.status === 'device-bound') await saves.actions.newDevice();
  // A change made since the save became active is still on its way (`pending`).
  return saves.view.status === 'ready' || (saves.view.status === 'pending' && saves.view.scope !== null);
}
