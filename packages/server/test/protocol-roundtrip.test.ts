import { memoryWorld } from '../src/memory-world';
import type { MemoryRatings } from '../src/rating';
import { protocolRoundtrip } from './protocol-roundtrip-contract';

protocolRoundtrip(async () => {
  const { store, auth } = memoryWorld();
  return { store, authStore: auth, seedRating: async (id, rating, games) => { (store.ratings as typeof store.ratings & MemoryRatings).seed(id, { rating, games }, Date.now()); } };
});
