import { memoryAuthStore } from '../src/auth-store';
import { memoryStore } from '../src/memory-store';
import { authStoreContract } from './auth-store-contract';
authStoreContract('memory',async draw=>memoryAuthStore(undefined,draw),auth=>{
 const store=memoryStore();store.deletions.bindAuth!(auth.memoryDeletion!);
 return store.deletions;
});
