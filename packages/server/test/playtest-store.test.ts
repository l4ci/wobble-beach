import { memoryPlaytestStore } from '../src/playtest-store';
import { playtestStoreContract } from './playtest-store-contract';
playtestStoreContract('memory', async maxRows => memoryPlaytestStore(maxRows));
