import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { UNREADABLE_MARKERS, matchStoreContract } from './match-store-contract';
import type { MemoryMatches, StoredTicket } from '../src/match-store';

matchStoreContract('memory', () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); }, {
  rowLocks: false,
  corrupt: async (f, id) => {
    const m = f.store.matches as MemoryMatches;
    m.seed({ ...(await m.read(f.proof, f.device, id))!, received: UNREADABLE_MARKERS as unknown as StoredTicket['received'] });
  },
});
