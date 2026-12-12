import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { achievementClaimContract } from './achievement-claims-contract';

// The achievement claim contract (#1409) on the memory store.
achievementClaimContract('memory', () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });
