import { afterEach, describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { setLang } from '../../../src/i18n';
import type { OnlineView } from '../../../src/ui/context';
import { endModel } from '../../../src/ui/screens/online-end';
import { statusModel } from '../../../src/ui/screens/online-status';

const view = (custom: boolean, changes: Partial<OnlineView> = {}): OnlineView => ({
  side: 1, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: custom } },
  cosmetics: [{ name: 'Host', color: 'Orange', country: 'XX', level: null }, { name: 'Guest', color: 'Blau', country: 'XX', level: null }], phase: 'ended', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '', afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }],
  conn: { phase: 'found', role: 'guest', code: 'K7QD', error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null },
  ...changes,
});
afterEach(() => setLang('de'));

describe('agreed Custom online reward notice', () => {
  it.each([
    ['de', 'Eigener Modus: derzeit keine XP oder Gold.'],
    ['en', 'Custom mode currently awards no XP or gold.'],
  ] as const)('shows the restriction for the joining player and every result path in %s', (lang, notice) => {
    setLang(lang);
    const custom = view(true);
    expect(statusModel(custom, true)).toMatchObject({ rewardsNotice: notice });
    expect(endModel('online', custom)).toMatchObject({ rewardsNotice: notice });
    expect(endModel('online', { ...custom, connectionAlive: false, message: 'Connection ended' })).toMatchObject({ rewardsNotice: notice, note: 'Connection ended' });
    expect(endModel('online', { ...custom, conn: { ...custom.conn, error: 'closed' } })).toMatchObject({ rewardsNotice: notice });
    expect(endModel('online', { ...custom, conn: { ...custom.conn, rematch: { mine: true } } })).toMatchObject({ rewardsNotice: notice });
    expect(statusModel(view(false), true)).toMatchObject({ rewardsNotice: null });
    expect(endModel('online', view(false))).toMatchObject({ rewardsNotice: null });
    expect(endModel('bot', custom)).toMatchObject({ visible: false, rewardsNotice: null });
  });
});
