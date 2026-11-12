import { memoryVisitStore } from '../src/visit-store';
import { visitStoreContract } from './visit-store-contract';

visitStoreContract('memory', async () => { const store = memoryVisitStore(); return { store, read: async () => store.dump() }; });
