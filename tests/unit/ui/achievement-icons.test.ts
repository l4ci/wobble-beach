import { ACH_STAR } from '../../../src/ui/components/achievement-icons';
import { glyphs as markGlyphs } from '../../../src/render/icons/mark-registry';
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

it('exports the approved star explicitly without an unknown-id lookup', () => {
  expect(markGlyphs.find(g => g.id === 'star')?.svg).toBe(ACH_STAR);
});
