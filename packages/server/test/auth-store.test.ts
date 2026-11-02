import { memoryAuthStore } from '../src/auth-store';
import { authStoreContract } from './auth-store-contract';
authStoreContract('memory',async()=>memoryAuthStore());
