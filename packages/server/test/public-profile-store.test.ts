import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { memoryLedgerStore } from '../src/ledger';
import type { MemoryRatings } from '../src/rating';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { accountHarness } from './account-saves-contract';
import { publicProfileContract } from './public-profile-contract';

// The public profile contract (#2325) on the memory stores.
publicProfileContract('memory', () => accountHarness(memoryStore(undefined, memoryLedgerStore()), memoryAuthStore()), {
  async rating(f, accountId, rating, games) { (f.store.ratings as typeof f.store.ratings & MemoryRatings).seed(accountId, { rating, games }, f.proof.now()); },
  async xp(f, accountId, profileId, xp) {
    // A balance as a settlement leaves it; entries alone move gold only.
    (f.store.ledger as ReturnType<typeof memoryLedgerStore>).post(accountId, profileId, () => ({ result: undefined, balance: { gold: 0, xp, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 } }));
  },
  async publicIdOf(f, accountId) { return (f.store.boardEntries as BoardEntryStore & MemoryBoardEntries).publicIdOf(accountId); },
});
