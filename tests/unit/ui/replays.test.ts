import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import { visibleFeatures } from '../../../src/profile/features';
import type { UiContext } from '../../../src/ui/context';
import { mountReplays, replayList } from '../../../src/ui/screens/replays';
import type { ReplayDoc } from '../../../src/storage/replay-codec';
import { backStep } from '../../../src/ui/menu-nav';
import { toast } from '../../../src/ui/components/toast';
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
// The replay fixture omits quest content; dedicated browser cases exercise the quest screen.
vi.mock('../../../src/ui/components/quests', () => ({ mountQuestPanel: () => ({ render() {} }), questSummary: () => 'Quests', questOpenCount: () => null, questClaimCount: () => null, questsAllCredited: () => false }));
import { setLang } from '../../../src/i18n';

function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  let markup = '';
  function node() {
    const listeners = new Map<string, (ev?: unknown) => void>();
    return { hidden: true, textContent: '', innerHTML: '', style: {} as Record<string, string>, title: '', dataset: {},
      classList: { toggle() {} }, setAttribute() {}, removeAttribute() {},
      addEventListener: (event: string, handler: () => void) => listeners.set(event, handler), fire: (event: string, ev?: unknown) => listeners.get(event)?.(ev),
      querySelectorAll: () => [], querySelector: () => node(), insertAdjacentHTML: insert };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  function insert(_position: string, html: string) { markup += html; for (const match of html.matchAll(/id="([^"]+)"/g)) get(match[1]); }
  vi.stubGlobal('document', { addEventListener() {}, getElementById: get, querySelector: () => null });
  return { get, markup: () => markup, root: node() as unknown as HTMLElement };
}
function context(purist = false) {
  const openReplays = vi.fn(), show = vi.fn(), to = vi.fn();
  const ctx = { router: { show }, home: { to }, session: { profile: null, stats: {} }, query: { features: visibleFeatures({ purist }) },
    actions: { openReplays }, replays: { list: () => [], verify: () => 'ok', remove: () => true }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) } as unknown as UiContext;
  return { ctx, openReplays, show, to };
}
// #1962: the home mounts the UTC weekend notice on Saturday and Sunday; pin a Thursday so the fake document needs no createElement.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-11-19T12:00:00Z')); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); setLang('de'); });
describe('local replay list (#377)', () => {
  it('exposes replay visibility alongside the other purist features', () => {
    expect(visibleFeatures({ purist: false })).toHaveProperty('replays', true);
    expect(visibleFeatures({ purist: true })).toHaveProperty('replays', false);
  });
  it('places a working replays icon in the top rail, and the shop in the bottom bar between the wardrobe and Spielen', () => {
    const d = dom(), c = context(); mountMainMenu(d.root, c.ctx);
    const at = (id: string) => d.markup().indexOf(`id="${id}"`);
    expect(at('m-replays1')).toBeGreaterThanOrEqual(0);
    expect(at('m-replays1')).toBeLessThan(d.markup().indexOf('<nav class="home-nav'));
    expect(at('m-shop1')).toBeGreaterThan(at('m-inv1'));
    expect(at('m-shop1')).toBeLessThan(at('m-playbig'));
    d.get('m-replays1').fire('click'); expect(c.openReplays).toHaveBeenCalledOnce();
  });
  it('shows the shop entry for a profile and hides it for a guest and in Purist (#1061)', () => {
    const d = dom(), c = context(false), screen = mountMainMenu(d.root, c.ctx);
    screen.render(); expect(d.get('m-shop1').hidden).toBe(true);   // guest
    c.ctx.session = { ...c.ctx.session, profile: { id: 'p1', name: 'Ada' } } as unknown as UiContext['session'];
    screen.render(); expect(d.get('m-shop1').hidden).toBe(false);
    c.ctx.query = { ...c.ctx.query, features: visibleFeatures({ purist: true }) };
    screen.render(); expect(d.get('m-shop1').hidden).toBe(true);
  });
  it('updates replay visibility when purist mode changes', () => {
    const d = dom(), c = context(true), screen = mountMainMenu(d.root, c.ctx);
    expect(d.get('m-replays1').style.display).toBe('none');
    c.ctx.query = { ...c.ctx.query, features: visibleFeatures({ purist: false }) }; screen.render();
    expect(d.get('m-replays1').style.display).toBe('');
  });
});

function doc(id: string, createdAt: number, name: string): ReplayDoc {
  return { id, createdAt, names: [name, 'Opponent'], rules: { mode: 'bot' }, score: [15, 8], sets: [2, 1] } as unknown as ReplayDoc;
}
it.each(['de', 'en'] as const)('lists newest first with translated date, mode, names, points and sets in %s', lang => {
  setLang(lang);
  const docs = [doc('older', Date.UTC(2026, 10, 1), 'Older'), doc('newer', Date.UTC(2026, 10, 4), '<Newer>')];
  const html = replayList(docs);
  expect(html.indexOf('&lt;Newer&gt;')).toBeLessThan(html.indexOf('Older'));
  expect(html).toContain('2026-11-04T00:00:00.000Z');
  expect(html).toContain(new Date(docs[1].createdAt).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }));
  expect(html).toContain(lang === 'de' ? 'Gegen Bot' : 'Vs Bot');
  expect(html).toContain('Opponent'); expect(html).toContain('15 : 8'); expect(html).toContain('2 : 1');
  expect(html).toContain(lang === 'de' ? 'Punkte:' : 'Points:');
  expect(html).toContain(lang === 'de' ? 'Sätze:' : 'Sets:');
  expect(html).not.toContain('<Newer>');
  expect(docs.map(d => d.id)).toEqual(['older', 'newer']);
});
it('refreshes on open, handles an empty list and returns to the main menu', () => {
  const d = dom(), c = context();
  let docs: readonly ReplayDoc[] = [];
  c.ctx.replays = { list: () => docs, verify: () => 'ok', remove: () => true };
  const screen = mountReplays(d.root, c.ctx);
  expect(d.get('replays-list').innerHTML).toContain('Noch keine Replays');
  docs = [doc('new', Date.UTC(2026, 10, 4), 'Latest')];
  screen.open(); expect(c.show).toHaveBeenCalledWith('m-replays');
  expect(d.get('replays-list').innerHTML).toContain('Latest');
  expect(d.get('m-title').textContent).toBe('Replays');
  d.get('m-replays-back').fire('click'); expect(c.to).toHaveBeenCalledExactlyOnceWith('m-step1');
  expect(screen.def.primary).toBe('m-replays-back');
});

it('routes Escape from the replay list to its Back button', () => {
  expect(backStep('m-replays', false)).toEqual({ click: 'm-replays-back' });
});
it.each(['de', 'en'] as const)('shows a notice on the list only while the latest save was refused (%s)', lang => {
  setLang(lang);
  const d = dom(), c = context();
  let refused = true;
  c.ctx.replays = { list: () => [], verify: () => 'ok', remove: () => true, get refused() { return refused; } };
  const screen = mountReplays(d.root, c.ctx);
  expect(d.markup()).toContain('data-i18n="screens.replays.refused"');
  expect(d.get('replays-notice').hidden).toBe(false);
  refused = false; screen.open();
  expect(d.get('replays-notice').hidden).toBe(true);
});

describe('delete and unplayable entries (#381)', () => {
  const verdicts: Record<string, 'ok' | 'checksum' | 'invalid'> = { good: 'ok', bad: 'checksum', broken: 'invalid' };
  it.each(['de', 'en'] as const)('marks unplayable entries and offers Delete on every entry (%s)', lang => {
    setLang(lang);
    const docs = [doc('good', 3, 'Good'), doc('bad', 2, 'Bad'), doc('broken', 1, 'Broken')];
    const html = replayList(docs, d => verdicts[d.id]!);
    expect(html.match(/data-unplayable/g)).toHaveLength(2);
    expect(html.match(/id="rp-del-\d"/g)).toHaveLength(3);
    expect(html).toContain(lang === 'de' ? 'Nicht abspielbar' : 'Cannot play');
    expect(html).toContain(lang === 'de' ? 'Löschen' : 'Delete');
  });
  it('deletes a confirmed entry through the service and refreshes the list', () => {
    vi.useFakeTimers();
    try {
      const d = dom(), c = context();
      let docs: ReplayDoc[] = [doc('a', 2, 'Alpha'), doc('b', 1, 'Beta')];
      const remove = vi.fn((id: string) => { docs = docs.filter(x => x.id !== id); return true; });
      c.ctx.replays = { list: () => docs, verify: () => 'ok', remove };
      const screen = mountReplays(d.root, c.ctx);
      screen.open();
      d.get('rp-del-0').fire('click');
      d.get('rp-del-0-go').fire('click');
      expect(remove).not.toHaveBeenCalled();
      vi.advanceTimersByTime(5000);
      d.get('rp-del-0-go').fire('click');
      expect(remove).toHaveBeenCalledWith('a');
      expect(d.get('replays-list').innerHTML).not.toContain('Alpha');
      expect(d.get('replays-list').innerHTML).toContain('Beta');
    } finally { vi.useRealTimers(); }
  });
  it('does not re-simulate unchanged docs on a second render or after a delete', () => {
    vi.useFakeTimers();
    try {
      const d = dom(), c = context();
      let docs: ReplayDoc[] = [doc('a', 2, 'Alpha'), doc('b', 1, 'Beta')];
      const verify = vi.fn(() => 'ok' as const);
      c.ctx.replays = { list: () => docs, verify, remove: id => { docs = docs.filter(x => x.id !== id); return true; } };
      const screen = mountReplays(d.root, c.ctx);
      screen.open(); screen.render();
      expect(verify).toHaveBeenCalledTimes(2);
      d.get('rp-del-0').fire('click'); vi.advanceTimersByTime(5000); d.get('rp-del-0-go').fire('click');
      expect(verify).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
  it('disables Play for a checksum-mismatch entry and refuses to open it', () => {
    const d = dom(), c = context();
    const open = vi.fn();
    const good = doc('good', 2, 'Good'), bad = doc('bad', 1, 'Bad');
    c.ctx.replays = { list: () => [good, bad], verify: x => x.id === 'bad' ? 'checksum' : 'ok', remove: () => true, open };
    mountReplays(d.root, c.ctx).open();
    const html = d.get('replays-list').innerHTML;
    expect(html.match(/data-replay-open="[a-z]+"( disabled)?/g)).toEqual(['data-replay-open="good"', 'data-replay-open="bad" disabled']);
    const click = (id: string) => (d.get('replays-list') as unknown as { fire(e: string, ev?: unknown): void }).fire('click', { target: { closest: () => ({ dataset: { replayOpen: id } }) } });
    click('bad'); expect(open).not.toHaveBeenCalled();
    click('good'); expect(open).toHaveBeenCalledWith(good);
  });
  it('opens a list holding an unplayable entry without throwing', () => {
    const d = dom(), c = context();
    c.ctx.replays = { list: () => [doc('bad', 1, 'Bad')], verify: () => 'checksum', remove: () => true };
    expect(() => mountReplays(d.root, c.ctx).open()).not.toThrow();
    expect(d.get('replays-list').innerHTML).toContain('data-unplayable');
  });
});

it.each(['de', 'en'] as const)('shows an escaped tournament round and match number (%s)', lang => {
  setLang(lang);
  const match = { ...doc('tour', 100, 'A'), tournament: { round: '<Semifinal>', matchIndex: 1 } };
  const html = replayList([match]);
  expect(html).toContain('&lt;Semifinal&gt;');
  expect(html).toContain('Match 2');
});

it.each(['de', 'en'] as const)('refreshes the account list on open and shows the local fallback hint only while signed in (%s)', async lang => {
  setLang(lang);
  const d = dom(), c = context(); let source: 'local' | 'account' = 'local', signedIn = true;
  const refresh = vi.fn(async () => { source = 'account'; });
  c.ctx.replays = { list: () => [], verify: () => 'ok', remove: () => true, refresh, source: () => source, signedIn: () => signedIn };
  const screen = mountReplays(d.root, c.ctx);
  expect(d.get('replays-offline').hidden).toBe(false);
  screen.open(); await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(d.get('replays-offline').hidden).toBe(true));
  source = 'local'; screen.render(); expect(d.get('replays-offline').hidden).toBe(false);
  signedIn = false; screen.render(); expect(d.get('replays-offline').hidden).toBe(true);
});

it('waits for a confirmed account deletion before rendering the updated list', async () => {
  vi.useFakeTimers();
  try {
    const d = dom(), c = context(); let docs = [doc('a', 1, 'Account replay')];
    let finish!: (removed: boolean) => void;
    const remove = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    c.ctx.replays = { list: () => docs, verify: () => 'ok', remove };
    const screen = mountReplays(d.root, c.ctx); screen.open();
    d.get('rp-del-0').fire('click'); vi.advanceTimersByTime(5000); d.get('rp-del-0-go').fire('click');
    expect(remove).toHaveBeenCalledWith('a'); expect(d.get('replays-list').innerHTML).toContain('Account replay');
    docs = []; finish(true); await Promise.resolve();
    expect(d.get('replays-list').innerHTML).not.toContain('Account replay');
  } finally { vi.useRealTimers(); }
});


describe('share a replay (#383)', () => {
  it('offers Share for playable entries', () => {
    expect(replayList([doc('good', 1, 'Good')], () => 'ok', true, true)).toContain('data-replay-share="good"');
    expect(replayList([doc('bad', 1, 'Bad')], () => 'checksum', true, true)).toMatch(/data-replay-share="bad" disabled/);
  });
  it('issues one share on repeated clicks, copies the returned link and toasts', async () => {
    const d = dom(), c = context();
    let finish!: (url: string) => void;
    const share = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    c.ctx.replays = { list: () => [doc('good', 1, 'Good')], verify: () => 'ok', remove: () => true, share };
    mountReplays(d.root, c.ctx);
    const event = { target: { closest: (selector: string) => selector === '[data-replay-share]' ? { dataset: { replayShare: 'good' } } : null } };
    d.get('replays-list').fire('click', event); d.get('replays-list').fire('click', event);
    expect(share).toHaveBeenCalledExactlyOnceWith('good');
    finish('https://wobble-beach.gg/#replay=secret');
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith('https://wobble-beach.gg/#replay=secret'));
    expect(toast).toHaveBeenLastCalledWith('Link kopiert. Er ist 30 Tage gültig.');
  });
  it.each([[413, 'Zu groß zum Teilen.'], [429, 'Bitte versuche es später erneut.']])('maps HTTP %s to its toast without copying', async (status, message) => {
    const d = dom(), c = context(), writeText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    c.ctx.replays = { list: () => [doc('good', 1, 'Good')], verify: () => 'ok', remove: () => true, share: vi.fn().mockRejectedValue({ status }) };
    mountReplays(d.root, c.ctx);
    d.get('replays-list').fire('click', { target: { closest: (s: string) => s === '[data-replay-share]' ? { dataset: { replayShare: 'good' } } : null } });
    await vi.waitFor(() => expect(toast).toHaveBeenLastCalledWith(message));
    expect(writeText).not.toHaveBeenCalled();
  });
});
