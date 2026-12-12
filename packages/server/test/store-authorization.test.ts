import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { storeAuthorizationContract } from './store-authorization-contract';
storeAuthorizationContract('memory',async() => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });
