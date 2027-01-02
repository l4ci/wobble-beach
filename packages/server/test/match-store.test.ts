import { expectTypeOf, it } from 'vitest';
import type { LedgerBooker } from '../src/ledger';
import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { UNREADABLE_MARKERS, matchStoreContract } from './match-store-contract';
import type { MemoryClosingEffects, MemoryMatches, StoredTicket, memoryMatchStore } from '../src/match-store';

matchStoreContract('memory', () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); }, {
  rowLocks: false,
  corrupt: async (f, id) => {
    const m = f.store.matches as MemoryMatches;
    m.seed({ ...(await m.read(f.proof, f.device, id))!, received: UNREADABLE_MARKERS as unknown as StoredTicket['received'] });
  },
});

// Checked by the server typecheck, not at run time.
it('3289 AC-1 the memory match store cannot be built without a closing effect, the brackets or the deletion fence', () => {
  expectTypeOf<Parameters<typeof memoryMatchStore>['length']>().toEqualTypeOf<5>();
  expectTypeOf<MemoryClosingEffects>().toEqualTypeOf<Required<MemoryClosingEffects>>();
  expectTypeOf<LedgerBooker>().toEqualTypeOf<Required<LedgerBooker>>();
});
