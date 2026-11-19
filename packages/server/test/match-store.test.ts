import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { accountHarness } from './account-saves-contract';
import { matchStoreContract } from './match-store-contract';

matchStoreContract('memory', () => accountHarness(memoryStore(), memoryAuthStore()));
