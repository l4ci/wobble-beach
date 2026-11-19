import { expect, it } from 'vitest';
import * as achievements from '../../../src/ui/components/achievement-icons';
import { glyphs } from '../../../src/ui/components/mark-glyphs';

it('exports the star explicitly instead of asking for an unknown achievement', () => {
  expect(achievements).toHaveProperty('ACH_STAR');
  expect(glyphs.find(g => g.id === 'star')?.svg).toBe(Reflect.get(achievements, 'ACH_STAR'));
});
