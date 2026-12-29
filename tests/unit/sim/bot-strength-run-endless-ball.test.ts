import { describe } from 'vitest';
import { endlessRivalTest } from './support/strength-run';

describe('Bonus Run rivals: after 18, all bonuses with the biggest ball', () => {
  endlessRivalTest('ball', [18, 25, 30, 40, 60]);
});
