import { memoryLedgerStore } from '../src/ledger';
import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { onlinePodiumContract } from './online-podium-contract';

onlinePodiumContract('memory', async ({ live = true, openedAt = 50 } = {}) => {
  const { store, auth } = memoryWorld(undefined, memoryLedgerStore(), {}, { economyLive: live });
  await store.cutover.open(openedAt);
  return accountHarness(store, auth);
});
