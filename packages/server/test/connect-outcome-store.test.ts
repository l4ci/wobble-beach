import { memoryConnectOutcomeStore } from '../src/connect-outcome-store';
import { connectOutcomeStoreContract } from './connect-outcome-store-contract';
connectOutcomeStoreContract('memory', async () => { const store = memoryConnectOutcomeStore(); return { store, rowCount: async () => store.size() }; });
