import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { achievementClaimContract } from './achievement-claims-contract';

// The achievement claim contract (#1409) on the memory store.
achievementClaimContract('memory', startMarkSince => { const { store, auth } = memoryWorld(undefined, undefined, { startMarkSince }); return accountHarness(store, auth); });
