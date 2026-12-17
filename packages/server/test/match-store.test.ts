import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { matchStoreContract } from './match-store-contract';

matchStoreContract('memory', () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); }, { rowLocks: false });
