import { expect, it } from 'vitest';
import type { QuestInstance, QuestTypeId } from '../../../src/config/quests';
import { setLang } from '../../../src/i18n';
import { questHelpHtml } from '../../../src/ui/components/quest-help';

const html = (typeId: QuestTypeId, params: QuestInstance['params'] = {}): string =>
  questHelpHtml({ id: 'q', typeId, slot: 'A', target: 2, gold: 5, progress: 0, distinct: [], params });

it('the quest help says how a Bonus Run counts, and crosses it where it never does (#3099)', () => {
  setLang('en');
  expect(html('D01')).toContain('A Bonus Run counts as one match');
  expect(html('W08')).toContain('A Bonus Run counts as one win');
  for (const text of [html('D08'), html('D13', { rule: 'gravity', value: 1.4 })]) { expect(text).toContain('<li data-mode="run">'); expect(text).not.toContain('hp-run'); }
  expect(html('D02')).not.toContain('Bonus Run');   // counts in each match, like any other
});
