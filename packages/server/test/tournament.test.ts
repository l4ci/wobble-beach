import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { accountHarness } from './account-saves-contract';
import { localSidesContract, tournamentContract } from './tournament-contract';

// Local tickets with a profile on side 1 and the tournament podium (#1346 slice 3) on the memory store.
const make = () => accountHarness(memoryStore(), memoryAuthStore());
localSidesContract('memory', make);
tournamentContract('memory', make);
