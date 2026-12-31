import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { offlineBudgetContract } from './offline-budget-contract';

offlineBudgetContract('memory', async () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });
