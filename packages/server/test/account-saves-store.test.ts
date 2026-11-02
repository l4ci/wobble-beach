import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { accountHarness, accountSaveContract } from './account-saves-contract';
accountSaveContract('memory',async()=>accountHarness(memoryStore(),memoryAuthStore()));
