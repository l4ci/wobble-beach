import { memoryAuthStore } from '../src/auth-store';
import { memoryStore } from '../src/memory-store';
import { protocolRoundtrip } from './protocol-roundtrip-contract';

protocolRoundtrip(async () => ({ store: memoryStore(), authStore: memoryAuthStore() }));
