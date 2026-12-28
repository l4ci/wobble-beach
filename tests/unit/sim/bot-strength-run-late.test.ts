import { describe } from 'vitest';
import { lateRivalTest } from './support/strength-run';

describe('Bonus Run rivals: after 10', () => {
  lateRivalTest([10, 11, 13, 15, 17]);
});
