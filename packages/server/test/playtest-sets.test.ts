import { memoryPlaytestSetStore } from '../src/playtest-sets';
import { playtestSetContract, STANDARD } from './playtest-set-contract';
playtestSetContract('memory', () => Promise.resolve(memoryPlaytestSetStore(STANDARD)), () => Promise.resolve('00000000-0000-4000-8000-000000000001'));
