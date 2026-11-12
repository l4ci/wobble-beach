import { memoryAuthStore } from '../src/auth-store';
import { memoryStore } from '../src/memory-store';
import { authStoreContract } from './auth-store-contract';
authStoreContract('memory',async()=>memoryAuthStore(),auth=>{
 const store=memoryStore();store.deletions.bindAuth!(auth.memoryDeletion!);
 return store.deletions;
});
