import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { memoryLedgerStore } from '../src/ledger';
import { economyFenceContract } from './economy-fence-contract';

economyFenceContract('memory', async () => {
  const ledger = memoryLedgerStore();
  return { store: memoryStore(Date.now, ledger), auth: memoryAuthStore(),
    fund: async (accountId, profileId, entries, balance) => { ledger.post(accountId, profileId, () => ({ result: undefined, entries, balance })); } };
});
