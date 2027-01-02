import { expect } from 'vitest';
import { DeletionPendingError } from '../src/deletion-store';
import { memoryLedgerStore } from '../src/ledger';
import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { onlinePodiumContract } from './online-podium-contract';

onlinePodiumContract('memory', async ({ live = true, openedAt = 50 } = {}) => {
  const { store, auth } = memoryWorld(undefined, memoryLedgerStore(), {}, { economyLive: live });
  await store.cutover.open(openedAt);
  return accountHarness(store, auth);
}, async (f, proof) => {
  // The real deletion path, halted after its fence.
  await f.auth.issueDeletion('delete-cup', proof, 100_000);
  const halted = f.store.deletions.delete(proof, 'delete-cup', { read: async () => [], append: async () => {} }, { beforePurge: async () => { throw new Error('halt after fence'); } });
  await expect(halted).rejects.toBeInstanceOf(DeletionPendingError);
});
