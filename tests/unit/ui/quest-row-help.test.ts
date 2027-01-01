import { afterEach, expect, it, vi } from 'vitest';
import type { QuestInstance } from '../../../src/config/quests';
import { setLang } from '../../../src/i18n';
import { mountQuestList, questLineRow, type QuestPorts } from '../../../src/ui/components/quests';

const quest: QuestInstance = { id: 'q1', typeId: 'D02', slot: 'A', target: 10, progress: 3, gold: 5, distinct: [], params: {} };
const done: QuestInstance = { ...quest, id: 'q2', progress: 10, receipt: 'receipt:q2' };

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('a row has one button that opens its help, closed at first, and no help button (#3179)', () => {
  setLang('en');
  const row = questLineRow(quest, []);
  expect(row).toContain('data-quest-toggle="q1" aria-expanded="false" aria-controls="quest-more-q1"');
  expect(row).toContain('<div class="quest-more" id="quest-more-q1" hidden><p class="hp-what">');
  expect(row).toContain('class="helpbtn quest-info"');
  expect(row).not.toMatch(/<button[^>]*helpbtn/);   // the "?" is a mark, not a second button (#3255)
});

it('a finished, saving or ended row has no bar; a saving one says so in words (#3179)', () => {
  setLang('en');
  expect(questLineRow(quest, [])).toContain('role="progressbar"');
  expect(questLineRow(done, [])).not.toContain('role="progressbar"');
  expect(questLineRow(done, ['receipt:q2'])).toContain('<span class="quest-note quest-status">');
});

it('the claim button carries its word, the coin and the amount and toggles no help (#3179)', () => {
  setLang('en');
  const row = questLineRow({ ...quest, progress: 10 }, []);
  expect(row).toMatch(/data-quest-claim="q1"[^>]*><span class="quest-claim-word" aria-hidden="true">Claim<\/span><svg/);
  expect(row.match(/data-quest-toggle=/g)).toHaveLength(1);
});

it('a press on a row opens its help, a second one closes it, one row at a time (#3179)', () => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { activeElement: null });
  type Button = { dataset: { questToggle: string }; open: string; panel: { hidden: boolean }; setAttribute(name: string, value: string): void; closest(selector: string): unknown };
  let buttons: Button[] = [], click: (event: unknown) => void = () => {}, html = '';
  const button = (id: string): Button => {
    const b: Button = {
      dataset: { questToggle: id }, open: 'false', panel: { hidden: true },
      setAttribute(_name, value) { b.open = value; },
      closest: selector => selector === '[data-quest-row]' ? { querySelector: () => b.panel } : b,
    };
    return b;
  };
  const root = {
    hidden: false, isConnected: true,
    get innerHTML() { return html; },
    set innerHTML(value: string) { html = value; buttons = [...value.matchAll(/data-quest-toggle="([^"]+)"/g)].map(m => button(m[1]!)); },
    querySelectorAll: (selector: string) => selector === '[data-quest-toggle]' ? buttons : [],
    querySelector: () => null, contains: () => true, closest: () => null,
    addEventListener: (_type: string, listener: (event: unknown) => void) => { click = listener; },
  };
  const state = { zone: 'UTC', archived: [], daily: { quests: [quest, { ...quest, id: 'q3' }] }, weekly: { quests: [] } };
  const view = { state, status: 'saved', pendingReceiptIds: [] as string[] };
  const ctx = { session: { profiles: [] }, query: { features: { quests: true } }, quests: { view: () => view } } as unknown as QuestPorts;
  const list = mountQuestList(root as unknown as HTMLElement, ctx, { profileId: () => 'p1' });
  list.render();
  const press = (i: number): void => click({ target: buttons[i] });
  const shown = (): boolean[] => buttons.map(b => b.open === 'true' && !b.panel.hidden);
  press(0);
  expect(shown()).toEqual([true, false]);
  press(1);
  expect(shown()).toEqual([false, true]);
  // Changed data rebuilds the rows: the open help stays open.
  view.state = { ...state, daily: { quests: [{ ...quest, progress: 4 }, { ...quest, id: 'q3' }] } };
  list.render();
  expect(shown()).toEqual([false, true]);
  press(1);
  expect(shown()).toEqual([false, false]);
  press(0);
  list.closeHelp();
  expect(shown()).toEqual([false, false]);
});
