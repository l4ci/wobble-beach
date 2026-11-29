import { describe, expect, it } from 'vitest';
import { DEFAULT_TILT_SENSITIVITY } from '../../../src/config/constants';
import { normalizeRangeNumber } from '../../../src/ui/components/range-number';

describe('tilt sensitivity UI values', () => {
  it.each([['3.6', 4], ['3.4', 3], ['-2', 1], ['0', 1], ['11', 10], ['99.9', 10], ['', 5], [' ', 5], ['NaN', 5], ['Infinity', 5]])('normalizes %j to %s', (raw, value) => {
    expect(normalizeRangeNumber(raw, 1, 10, DEFAULT_TILT_SENSITIVITY)).toBe(value);
  });
});
