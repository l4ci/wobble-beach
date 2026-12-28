import { describe } from 'vitest';
import { styleOrderTest } from './support/strength-run';

describe('Bonus Run styles: 1 to 5', () => {
  styleOrderTest(1, 5);
});
