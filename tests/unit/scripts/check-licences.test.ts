import { describe, expect, it } from 'vitest';
import { findViolations, isAllowed } from '../../../scripts/check-licences.mjs';

describe('check-licences', () => {
  it('accepts permissive licences and OR expressions with one allowed branch', () => {
    expect(isAllowed('MIT')).toBe(true);
    expect(isAllowed('(MIT OR GPL-3.0-only)')).toBe(true);
  });

  it('flags a fake copyleft package and keeps MPL-2.0 off the list', () => {
    const bad = findViolations({
      MIT: [{ name: 'fine', versions: ['1.0.0'] }],
      'GPL-3.0-only': [{ name: 'fake-gpl', versions: ['2.0.0'] }],
      'MPL-2.0': [{ name: 'axe-core', versions: ['4.0.0'] }],
    });
    expect(bad).toEqual(['fake-gpl@2.0.0: GPL-3.0-only', 'axe-core@4.0.0: MPL-2.0']);
  });

  it('rejects an AND expression with a disallowed part', () => {
    expect(isAllowed('MIT AND GPL-3.0-only')).toBe(false);
  });
});
