import { memoryAuthStore } from '../src/auth-store';
import { memoryStore } from '../src/memory-store';
import type { MemoryRatings } from '../src/rating';
import { protocolRoundtrip } from './protocol-roundtrip-contract';

protocolRoundtrip(async () => {
  const store = memoryStore();
  return { store, authStore: memoryAuthStore(), seedRating: async (id, rating, games) => { (store.ratings as typeof store.ratings & MemoryRatings).seed(id, { rating, games }, Date.now()); } };
});
