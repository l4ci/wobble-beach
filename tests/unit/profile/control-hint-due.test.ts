import { describe, expect, it } from 'vitest';
import { CONTROL_HINT_GAME_LIMIT } from '../../../src/config/constants';
import { controlHintDue } from '../../../src/profile/stats';

describe('controlHintDue (#1358)', () => {
  it('keeps the limit at 10 finished games', () => {
    expect(CONTROL_HINT_GAME_LIMIT).toBe(10);
  });

  it('shows the hint while the profile has fewer than 10 games (AC-1)', () => {
    expect(controlHintDue([0])).toBe(true);
    expect(controlHintDue([9])).toBe(true);
  });

  it('hides the hint once the profile has 10 or more games (AC-2)', () => {
    expect(controlHintDue([10])).toBe(false);
    expect(controlHintDue([250])).toBe(false);
  });

  it('judges each profile by its own count (AC-3)', () => {
    const veteran = 40, newcomer = 2;
    expect(controlHintDue([veteran])).toBe(false);
    expect(controlHintDue([newcomer])).toBe(true);
  });

  it('ignores a guest seat in a local two-player match (AC-4)', () => {
    // Guest seats pass no count: only the playing profile decides.
    expect(controlHintDue([3])).toBe(true);
    expect(controlHintDue([12])).toBe(false);
  });

  it('shows the hint when any seated profile is still below the limit', () => {
    expect(controlHintDue([12, 4])).toBe(true);
    expect(controlHintDue([12, 30])).toBe(false);
  });

  it('shows the hint when no seat holds a profile', () => {
    expect(controlHintDue([])).toBe(true);
  });
});
