import { afterEach, beforeAll, expect, it } from 'vitest';
import type { QuestInstance } from '../../../src/config/quests';
import { loadLang, setLang } from '../../../src/i18n';
import { itemLabel } from '../../../src/ui/item-label';
import { questParamName } from '../../../src/ui/components/quest-help';

const wear = (item: string): QuestInstance => ({ id: 'p:D06:B', typeId: 'D06', slot: 'B', target: 1, gold: 10, progress: 0, distinct: [], params: { item } });

beforeAll(async () => { await loadLang('de'); await loadLang('en'); });
afterEach(() => setLang('en'));

// #2490: any colour of the named item counts, so the wear quest names the item without a colour, also for a target saved as a variant.
it.each(['en', 'de'] as const)('names the base item of a wear quest, never a colour (%s)', lang => {
  setLang(lang);
  expect(questParamName(wear('cap'))).toBe(itemLabel('cap'));
  expect(questParamName(wear('cap:rot'))).toBe(itemLabel('cap'));
  expect(questParamName(wear('divingmask:rot'))).toBe(itemLabel('divingmask'));
  expect(itemLabel('cap:rot')).not.toBe(itemLabel('cap'));
});
