import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { accountHarness } from './account-saves-contract';
import { boardEntryStoreContract } from './board-entry-store-contract';
boardEntryStoreContract('memory',()=>accountHarness(memoryStore(),memoryAuthStore()));
