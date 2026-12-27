import { describe } from 'vitest';
import { movesStrengthTest } from './support/strength-moves';

describe('bot strength with the playtest moves', () => {
  movesStrengthTest(2);
});
