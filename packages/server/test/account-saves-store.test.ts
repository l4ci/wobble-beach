import { memoryWorld } from '../src/memory-world';
import { accountHarness, accountSaveContract } from './account-saves-contract';
accountSaveContract('memory',async() => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });
