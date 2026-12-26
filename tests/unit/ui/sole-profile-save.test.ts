import { expect, it, vi } from 'vitest';
import { pickSoleProfileSave } from '../../../src/ui/components/sole-profile-save';
import type { AccountSaveView } from '../../../src/ui/contracts/account';

const pick = (status: AccountSaveView['status'], scope: string | null) => pickSoleProfileSave({ view: { status, scope }, actions: { newDevice: vi.fn(async () => {}) } });

it('the account save is active once it is synced, or while a change of it is on its way (#2888)', async () => {
  expect(await pick('ready', 'a')).toBe(true);
  expect(await pick('pending', 'a')).toBe(true);
  expect(await pick('pending', null)).toBe(false);
  expect(await pick('conflict', 'a')).toBe(false);
});
