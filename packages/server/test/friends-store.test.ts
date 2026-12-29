import { memoryWorld } from '../src/memory-world';
import { memoryLedgerStore } from '../src/ledger';
import { describe, expect, it } from 'vitest';
import { storedVisibility, visibilityFields, type BoardEntryStore, type MemoryBoardEntries } from '../src/board-entry-store';
import { accountHarness } from './account-saves-contract';
import { friendsContract, seedTicket } from './friends-contract';
import { friendSearchContract } from './friend-search-contract';
import type { MemoryMatches } from '../src/match-store';

// The friends store contract (#2326) on the memory stores.
friendsContract('memory', () => { const { store, auth } = memoryWorld(undefined, memoryLedgerStore()); return accountHarness(store, auth); }, {
  async xp(f, accountId, profileId, xp) {
    (f.store.ledger as ReturnType<typeof memoryLedgerStore>).post(accountId, profileId, () => ({ result: undefined, balance: { gold: 0, xp, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 } }));
  },
  async publicIdOf(f, accountId) { return (f.store.boardEntries as BoardEntryStore & MemoryBoardEntries).publicIdOf(accountId); },
  async match(f, m) { (f.store.matches as MemoryMatches).seed(seedTicket(m, f.proof.now())); },
});

friendSearchContract('memory', () => { const { store, auth } = memoryWorld(undefined, memoryLedgerStore()); return accountHarness(store, auth); },
  async (f, accountId) => (f.store.boardEntries as BoardEntryStore & MemoryBoardEntries).publicIdOf(accountId));

describe('2326 stored visibility', () => {
  it('reads `hidden` as at least private: an older server that hid a public row only through `hidden` wins', () => {
    expect(storedVisibility('public', false)).toBe('public');
    expect(storedVisibility('public', true)).toBe('private');
    expect(storedVisibility('friends', true)).toBe('friends');
    expect(storedVisibility('private', true)).toBe('private');
    expect(storedVisibility('private', false)).toBe('private');
    expect(visibilityFields(storedVisibility('public', true))).toEqual({ hidden: true, visibility: 'private' });
  });
});
