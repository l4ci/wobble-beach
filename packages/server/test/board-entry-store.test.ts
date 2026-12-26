import { RANKED_RULES } from '@wobble/shared';
import { memoryWorld } from '../src/memory-world';
import type { MemoryRatings, RatingBooker } from '../src/rating';
import type { StoredTicket } from '../src/match-store';
import { accountHarness } from './account-saves-contract';
import { boardEntryStoreContract } from './board-entry-store-contract';
boardEntryStoreContract('memory',() => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); },
 async(f,accountId,at)=>{(f.store.ratings as typeof f.store.ratings&MemoryRatings).seed(accountId,{rating:1000,games:1},at);},
 async(f,accountId,at)=>{(f.store.ratings as typeof f.store.ratings&RatingBooker).hold({id:`held-${accountId}`,accountId,opponentAccountId:accountId,rules:RANKED_RULES} as StoredTicket,at);});
