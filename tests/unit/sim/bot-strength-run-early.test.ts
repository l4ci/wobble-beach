import { describe } from 'vitest';
import { rivalOrderTest } from './support/strength-run';

describe('Bonus Run rivals: 2 to 5', () => {
  rivalOrderTest([2, 3, 4, 5]);
});
