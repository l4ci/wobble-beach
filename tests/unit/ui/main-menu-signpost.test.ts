import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu, type MainMenuPorts } from '../../../src/ui/screens/main-menu';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import type { Daytime } from '../../../src/config/sky';
import { CAREER_LENGTH, CAREER_OPPONENTS } from '../../../src/data/career';
import { newProfileStats } from '../../../src/profile/model';
import { visibleFeatures } from '../../../src/profile/features';
import { signTint } from '../../../src/render/menu-signpost';
import { toast } from '../../../src/ui/components/toast';
import { t } from '../../../src/i18n';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
beforeEach(() => { vi.mocked(toast).mockClear(); });
afterEach(() => vi.unstubAllGlobals());

// The real dialog needs a browser DOM; the time texts stay the real ones.
vi.mock('../../../src/ui/components/weekly-event-entry', async original => ({
  ...await original<typeof import('../../../src/ui/components/weekly-event-entry')>(), mountWeeklyEventDialog: () => ({ open() {}, render() {}, close() {}, dispose() {} }),
}));

const NOW = Date.parse('2026-11-19T12:00:00Z');
const quest = (progress: number, receipt?: string): QuestInstance => ({ id: `q${progress}`, typeId: 'D01', slot: 'A', target: 3, gold: 5, progress, distinct: [], params: {}, ...(receipt && { receipt }) });
const board = (...daily: QuestInstance[]): QuestState => ({ daily: { quests: daily }, weekly: { quests: [quest(3)] } }) as unknown as QuestState;

function menu(o: { profile?: object | null; games?: number; step?: number; purist?: boolean; quests?: QuestState | null; event?: boolean; daytime?: Daytime; openMatch?: MainMenuPorts['openMatch'] } = {}) {
  const tints = new Map<string, string>();
  const d = fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div'), toggleAttribute: () => true, style: { setProperty: (name: string, value: string) => { tints.set(name, value); } } }) });
  const showQuests = vi.fn(), open = vi.fn(), session = {
    profile: o.profile === undefined ? { id: 'p', inventory: [] } : o.profile, purist: !!o.purist, daytime: o.daytime ?? 'noon',
    stats: { p: { ...newProfileStats(), games: o.games ?? 4, careerStep: o.step ?? 0 } },
  };
  let state = o.quests === undefined ? board(quest(3, 'r'), quest(1), quest(3)) : o.quests, changed = (): void => {};
  const handle = mountMainMenu(d.root, fakePorts<MainMenuPorts>({
    session, router: { show() {}, onShown() {} }, screens: { modeSelect: { render: vi.fn() } }, actions: { showQuests }, career: { open, start: vi.fn() },
    query: { features: visibleFeatures(session), itemSeasons: () => [] }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
    quests: { view: () => ({ state, status: 'saved', pendingReceiptIds: [] }), subscribe: listener => { changed = () => { listener(); }; return () => {}; } },
    ...(o.event !== false && { weeklyEvent: { now: () => NOW } }), openMatch: o.openMatch,
  }));
  const boards = () => ['event', 'career', 'quests'].filter(id => !d.get(`m-sign-${id}`).hidden);
  return { d, handle, boards, showQuests, open, tints, setQuests: (next: QuestState) => { state = next; changed(); } };
}

describe('signpost of the home screen (#3083)', () => {
  it('names the weekly event with its time left, the next opponent and the finished quests of today', () => {
    const { d, boards } = menu({ step: 2 });
    expect(boards()).toEqual(['event', 'career', 'quests']);
    expect(d.get('m-sign').hidden).toBe(false);
    const event = weeklyEventAt(NOW);
    expect(d.get('m-sign-event-name').textContent).toBe(t(event.nameKey));
    expect(d.get('m-sign-event-time').textContent).toBe(d.get('m-event-time').textContent);
    expect(d.get('m-sign-event').attrs.get('aria-label')).toBe(d.get('m-event').attrs.get('aria-label'));
    expect(d.get('m-sign-career-next').textContent).toBe(t('screens.career.entryNext', { name: t(CAREER_OPPONENTS[2]!.nameKey) }));
    expect(d.get('m-sign-quests-done').textContent).toBe(t('menu.sign.questsDone', { n: 2, total: 3 }));   // collected and not collected both count
    expect(d.get('m-sign-dots').innerHTML).toBe('<i class="on"></i><i class="on"></i><i></i>');
  });
  it('follows a quest that finishes while the menu is open', () => {
    const { d, setQuests } = menu();
    setQuests(board(quest(3), quest(3), quest(3)));
    expect(d.get('m-sign-quests-done').textContent).toBe(t('menu.sign.questsDone', { n: 3, total: 3 }));
  });
  it('shows the quest board without a count while the quests load', () => {
    const { d, boards } = menu({ quests: null });
    expect(boards()).toContain('quests');
    expect([d.get('m-sign-quests-done').textContent, d.get('m-sign-dots').innerHTML]).toEqual(['', '']);
  });
  it.each([
    ['a new player: quests only', { games: 0 }, ['quests']],
    ['a career step from another device: not a new player', { games: 0, step: 1 }, ['event', 'career', 'quests']],
    ['the career is complete', { step: CAREER_LENGTH }, ['event', 'quests']],
    ['Purist: event only', { purist: true }, ['event']],
    ['Purist and no match yet: event only', { purist: true, games: 0 }, ['event']],
    ['no profile: event only', { profile: null }, ['event']],
    ['nothing to show: no signpost', { profile: null, event: false }, []],
  ])('%s', (_name, options, shown) => {
    const { d, boards } = menu(options);
    expect(boards()).toEqual(shown);
    expect(d.get('m-sign').hidden).toBe(shown.length === 0);
  });
  // Its event board: main-menu-event.test.ts.
  it('opens the career and the quests of today', () => {
    const { d, showQuests, open } = menu();
    d.get('m-sign-career').fire('click');
    expect(open).toHaveBeenCalledWith('menu'); expect(d.get('m-step1').dataset.returnFocus).toBe('m-sign-career');
    d.get('m-sign-quests').fire('click');
    expect(showQuests).toHaveBeenCalledWith('menu', d.get('m-sign-quests'), 'daily');
  });
  it('says why the career is closed during another match', () => {
    const { d, open } = menu({ openMatch: { view: () => ({ state: 'open', opponent: 'Mia', sets: [0, 0], score: [0, 0], expiresAt: NOW + 1000 }), now: () => NOW, continue() {}, giveUp() {} } });
    expect(d.get('m-sign-career').attrs.get('aria-disabled')).toBe('true');
    d.get('m-sign-career').fire('click');
    expect(open).not.toHaveBeenCalled(); expect(toast).toHaveBeenCalledTimes(1);
  });
  it('takes the light of the hour, and noon in Purist', () => {
    expect(menu({ daytime: 'night' }).tints.get('--sign-tint')).toBe(signTint('night'));
    expect(menu({ daytime: 'night', purist: true }).tints.get('--sign-tint')).toBe(signTint('noon'));
  });
});
