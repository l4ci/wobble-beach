import { memoryWorld } from '../src/memory-world';
import { memoryLedgerStore } from '../src/ledger';
import { economyFenceContract } from './economy-fence-contract';

economyFenceContract('memory', async () => {
  const ledger = memoryLedgerStore();
  return { ...memoryWorld(Date.now, ledger),
    fund: async (accountId, profileId, entries, balance) => { ledger.post(accountId, profileId, () => ({ result: undefined, entries, balance })); } };
});
