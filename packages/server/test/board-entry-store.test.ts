import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import type { MemoryRatings, RatingBooker } from '../src/rating';
import type { StoredTicket } from '../src/match-store';
import { accountHarness } from './account-saves-contract';
import { boardEntryStoreContract } from './board-entry-store-contract';
boardEntryStoreContract('memory',()=>accountHarness(memoryStore(),memoryAuthStore()),
 async(f,accountId,at)=>{(f.store.ratings as typeof f.store.ratings&MemoryRatings).seed(accountId,{rating:1000,games:1},at);},
 async(f,accountId,at)=>{(f.store.ratings as typeof f.store.ratings&RatingBooker).hold({id:`held-${accountId}`,accountId,opponentAccountId:accountId} as StoredTicket,at);});
