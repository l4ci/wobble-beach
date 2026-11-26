import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { accountHarness } from './account-saves-contract';
import { storeAuthorizationContract } from './store-authorization-contract';
storeAuthorizationContract('memory',async()=>accountHarness(memoryStore(),memoryAuthStore()));
