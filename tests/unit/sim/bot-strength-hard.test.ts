import { describe } from 'vitest';
import { strengthTest } from './support/strength-check';

describe('bot strength against the previous bot', () => {
  strengthTest(2);
});
