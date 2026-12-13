import { memoryWorld } from '../src/memory-world';
import { memoryLedgerStore } from '../src/ledger';
import { accountHarness } from './account-saves-contract';
import { shopContract } from './shop-contract';

// The shop purchase contract (#1344) on the memory store.
shopContract('memory', async () => {
  const ledger = memoryLedgerStore(), { store, auth } = memoryWorld(Date.now, ledger), f = await accountHarness(store, auth);
  let n = 0;
  // Funding books a level-gold entry, as a settled ticket would.
  const fund = async (accountId: string, profileId: string, gold: number, xp = 0) => {
    ledger.post(accountId, profileId, (_entries, before) => {
      const b = before ?? { gold: 0, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 };
      return { result: undefined, entries: [{ ticketId: `fund-${++n}`, accountId, profileId, source: 'level', gold, xp, economyVersion: 0, bookedAt: 1 }], balance: { ...b, gold: b.gold + gold, xp: b.xp + xp } };
    });
  };
  return { f, fund };
});
