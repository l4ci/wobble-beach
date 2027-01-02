import { afterEach, expect, it, vi } from 'vitest';
import type { QuestInstance } from '../../../src/config/quests';
import { setLang } from '../../../src/i18n';
import { mountQuestList, questLineRow, type QuestPorts } from '../../../src/ui/components/quests';
import { questWear } from '../../../src/ui/components/quest-help';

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

it('a claim that ends without a booking frees its button; one claim at a time until then (#3256)', async () => {
  vi.stubGlobal('document', { activeElement: null });
  let click: (event: unknown) => void = () => {}, settle: (gold: number) => void = () => {};
  const claim = vi.fn(() => new Promise<number>(resolve => { settle = resolve; }));
  const root = { hidden: false, isConnected: true, innerHTML: '', querySelectorAll: () => [], querySelector: () => null, contains: () => true, closest: () => null,
    addEventListener: (_type: string, listener: (event: unknown) => void) => { click = listener; } };
  const state = { daily: { kind: 'daily', key: '2026-11-09', quests: [done] }, weekly: { kind: 'weekly', key: '2026-11-09', quests: [] }, archived: [] };
  const ports = { session: { profiles: [] }, query: { features: { quests: true } }, quests: { activeProfile: () => 'p', subscribe: () => () => {}, view: () => ({ state, endsAt: {}, archived: [], status: 'ready', pendingReceiptIds: [] }), claim } } as unknown as QuestPorts;
  mountQuestList(root as unknown as HTMLElement, ports, { profileId: () => 'p', period: 'daily' }).render();
  const button = { dataset: { questClaim: 'p:daily:2026-11-09:Z' } as Record<string, string>, closest: () => button };
  click({ target: button });
  click({ target: button });
  expect(claim).toHaveBeenCalledTimes(1);
  settle(0);   // a refusal, an old server's unknown-quest, busy or a lost answer: nothing was paid
  await vi.waitFor(() => expect(button.dataset.claiming).toBeUndefined());
  click({ target: button });
  expect(claim).toHaveBeenCalledTimes(2);
});

const wear: QuestInstance = { ...quest, id: 'q3', typeId: 'D06', target: 1, progress: 0, params: { item: 'cap' } };

it('an unfinished wear quest is a link to the wardrobe with its own help button; every other row is not (#3313)', () => {
  setLang('en');
  const row = questLineRow(wear, [], 'clock', false, undefined, true);
  expect(row).toMatch(/class="quest-hit" data-quest-wear="q3" aria-label="[^"]+ · Wardrobe"/);
  expect(row).toMatch(/<button type="button" class="helpbtn quest-info" data-quest-toggle="q3" aria-expanded="false" aria-controls="quest-more-q3" aria-label="[^"]+">\?<\/button>/);
  expect(row).toContain('<span class="quest-wear" aria-hidden="true"><span class="quest-wear-word">Wardrobe </span>›</span>');
  // Not linked (paused match, no wardrobe), finished, or not about wearing: the card opens the help as before.
  for (const other of [questLineRow(wear, []), questLineRow({ ...wear, progress: 1 }, [], 'clock', false, undefined, true), questLineRow(quest, [], 'clock', false, undefined, true)]) {
    expect(other).not.toContain('data-quest-wear');
    expect(other).not.toContain('quest-wear');
  }
});

it('a wear quest names the item its search and selection go by (#3313)', () => {
  setLang('en');
  expect(questWear(wear)).toEqual({ search: 'Cap', pick: 'cap' });
  expect(questWear({ ...wear, params: { item: 'cap:rot' } })?.pick).toBe('cap');
  expect(questWear({ ...wear, typeId: 'D05', params: { color: 'Blau' } })?.pick).toBe('color:Blau');
  expect(questWear({ ...wear, typeId: 'D07', params: { ball: 'ball:marble' } })?.pick).toBe('ball:marble');
  expect(questWear(quest)).toBeNull();
});
