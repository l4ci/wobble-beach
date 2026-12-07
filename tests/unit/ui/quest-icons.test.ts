import { describe, expect, it } from 'vitest';
import { QUEST_CATALOGUE } from '../../../src/profile/quest-catalogue';
import { QUEST_ICONS, questIcon, questIconName } from '../../../src/ui/components/quest-icons';

describe('quest icons', () => {
  it('maps every catalogue quest type to a drawn icon of its goal unit', () => {
    for (const def of QUEST_CATALOGUE) {
      expect(questIconName(def.id), def.id).toBe(def.metric);
      expect(QUEST_ICONS[def.metric], def.id).toBeTruthy();
    }
  });
  it('gives an unknown quest type the fallback', () => {
    expect(questIconName('X99' as never)).toBe('fallback');
  });
  it('hides the icon from screen readers', () => {
    expect(questIcon('D01')).toContain('aria-hidden="true"');
  });
});

describe('icon name lists', () => {
  it('keeps the declared states of the library case equal to QUEST_ICONS', async () => {
    const { decl } = await import('../../../tools/ui-library/cases/quests.decl');
    expect([...decl('quests-icons').states].sort()).toEqual(Object.keys(QUEST_ICONS).sort());
  });
});
