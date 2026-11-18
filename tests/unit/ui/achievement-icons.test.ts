import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';
import { achievementGlyph } from '../../../src/ui/components/achievement-icons';

describe('achievement glyph coverage', () => {
  it.each(ACH.map(achievement => [achievement.id]))('draws %s without the star fallback', id => {
    const icon = achievementGlyph(id!);
    expect(icon, id).not.toBe(achievementGlyph('unknown-achievement'));
    expect(icon).toContain('viewBox="0 0 32 32"');
    expect(icon).toContain('aria-hidden="true"');
  });
});
