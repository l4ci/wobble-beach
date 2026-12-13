import { memoryWorld } from '../src/memory-world';
import { memoryLedgerStore } from '../src/ledger';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { accountHarness } from './account-saves-contract';
import { friendsContract } from './friends-contract';

// The friends store contract (#2326) on the memory stores.
friendsContract('memory', () => { const { store, auth } = memoryWorld(undefined, memoryLedgerStore()); return accountHarness(store, auth); }, {
  async xp(f, accountId, profileId, xp) {
    (f.store.ledger as ReturnType<typeof memoryLedgerStore>).post(accountId, profileId, () => ({ result: undefined, balance: { gold: 0, xp, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 } }));
  },
  async publicIdOf(f, accountId) { return (f.store.boardEntries as BoardEntryStore & MemoryBoardEntries).publicIdOf(accountId); },
});
