import { beforeAll, expect, it } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { loadLang, setLang, t } from '../../../src/i18n';
import { statusModel } from '../../../src/ui/screens/online-status';
import { quickBarModel } from '../../../src/ui/screens/online-quick-bar';
import { endModel } from '../../../src/ui/screens/online-end';
import type { OnlineView } from '../../../src/config/online-view';
import { UNRATED } from '../../../src/config/match-policy';

const event = weeklyEventAt(Date.parse('2026-11-12T12:00:00Z'));
const view = (): OnlineView => ({ playlist: event, side: 0, phase: 'ended', cosmetics: [{ name: 'Ada' }, { name: 'Bo' }], connectionAlive: true, message: '', rules: { mode: 'online', turbo: false, setsMode: 1, custom: event.rules }, conn: { phase: 'waiting', quick: true, background: true, acceptLeft: null, rematch: { mine: false }, policy: UNRATED } } as unknown as OnlineView);
beforeAll(async () => { await loadLang('en'); setLang('en'); });
it('names the captured event in foreground search and background acceptance', () => {
  expect(statusModel(view(), true).title).toContain(t(event.nameKey));
  expect(quickBarModel('bot', view()).text).toContain(t(event.nameKey));
});
it('shows the current full event rules for explicit post-expiry rematch consent', () => {
  const next = weeklyEventAt(event.endsAt);
  const model = endModel('online', view(), event.endsAt);
  expect(model.rematchLabel).toBe('Play new event');
  // Since #1624 the event's name and full rules sit in their own row of the board (rule pills), not in the note line.
  expect(model.event?.name).toBe(t(next.nameKey));
  const rules = model.event?.rules.join(' · ') ?? '';
  expect(rules).toContain('15');
  expect(rules).toContain(String(next.rules.gravity));
});
it('keeps ordinary and running captured-event names stable across rollover', () => {
  expect(endModel('online', view(), event.endsAt - 1).rematchLabel).toBe('Rematch');
  const running = { ...view(), phase: 'playing' as const };
  expect(endModel('online', running, event.endsAt).visible).toBe(false);
  expect(quickBarModel('bot', running).text).toContain(t(event.nameKey));
});

it('offers Standard quick match only after an event quick search has no opponent', () => {
  const searching = view();
  expect(statusModel(searching, true)).toMatchObject({ canStandard: false });
  const empty = { ...searching, conn: { ...searching.conn, alternatives: true } };
  expect(statusModel(empty, true)).toMatchObject({ canStandard: true, canBot: true });
  expect(statusModel({ ...empty, playlist: null }, true)).toMatchObject({ canStandard: false });
  for (const phase of ['idle', 'connecting', 'found', 'failed'] as const) {
    expect(statusModel({ ...empty, conn: { ...empty.conn, phase } }, true)).toMatchObject({ canStandard: false });
  }
  expect(statusModel({ ...empty, conn: { ...empty.conn, quick: false } }, true)).toMatchObject({ canStandard: false });
});
