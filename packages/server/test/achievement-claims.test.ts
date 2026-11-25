import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { accountHarness } from './account-saves-contract';
import { achievementClaimContract } from './achievement-claims-contract';

// The achievement claim contract (#1409) on the memory store.
achievementClaimContract('memory', () => accountHarness(memoryStore(), memoryAuthStore()));
