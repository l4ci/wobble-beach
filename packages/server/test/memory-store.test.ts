import { memoryStore } from '../src/memory-store';
import { docStoreContract } from './doc-store-contract';

docStoreContract('memory', async () => memoryStore());
