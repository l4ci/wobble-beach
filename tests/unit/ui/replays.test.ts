import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import { visibleFeatures } from '../../../src/profile/features';
const menuEntries: PopupMenuEntry[] = [];
const menuState = vi.hoisted(() => ({ open: false }));
vi.mock('../../../src/ui/components/popup-menu', () => ({
  createPopupMenu: () => ({ open: (_opener: unknown, _label: string, entries: PopupMenuEntry[]) => { menuState.open = true; menuEntries.splice(0, menuEntries.length, ...entries); }, place: () => {}, close: () => { menuState.open = false; }, isOpen: () => menuState.open }),
}));
import type { PopupMenuEntry } from '../../../src/ui/components/popup-menu';
function runEntry(id: string): void { const entry = menuEntries.find(e => e.id === id); menuState.open = false; if (entry && 'run' in entry) entry.run(); }
import { mountReplays, replayList, replayLooks, replayOrder, replayResult, replayScore, replayWinner } from '../../../src/ui/screens/replays';
import type { ReplayDoc } from '../../../src/storage/replay-codec';
import { backStep } from '../../../src/ui/menu-nav';
import { toast } from '../../../src/ui/components/toast';
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
import { setLang, t } from '../../../src/i18n';
import { fakeDom } from './fake-dom';
import { dismissStack } from '../../../src/ui/dismiss-stack';
import type { MainMenuPorts } from '../../../src/ui/screens/main-menu';
import { fakePorts } from './fake-ports';
import type { ReplaysPorts } from '../../../src/ui/screens/replays';

function dom() {
  return fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div'), querySelectorAll: () => [], classList: { toggle: () => false } }) });
}
function context(purist = false) {
  const openReplays = vi.fn(), show = vi.fn(), to = vi.fn();
  const ctx = fakePorts<ReplaysPorts & MainMenuPorts>({ router: { show, onShown() {} }, home: { to }, session: { profile: null, stats: {} }, query: { features: visibleFeatures({ purist }) },
    actions: { openReplays }, replays: { list: () => [], verify: () => 'ok', remove: () => true }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }) });
  return { ctx, openReplays, show, to };
}
// #1962: the home mounts the UTC weekend notice on Saturday and Sunday; pin a Thursday so the fake document needs no createElement.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-11-19T12:00:00Z')); });
// An open share panel is a layer whose close reads the document: empty the stack before the document stub goes.
afterEach(() => { while (dismissStack.back()); vi.unstubAllGlobals(); vi.useRealTimers(); setLang('de'); });
describe('local replay list (#377)', () => {
  it('exposes replay visibility alongside the other purist features', () => {
    expect(visibleFeatures({ purist: false })).toHaveProperty('replays', true);
    expect(visibleFeatures({ purist: true })).toHaveProperty('replays', false);
  });
  it('places a working replays icon in the top rail, with the wardrobe beside Spielen', () => {
    const d = dom(), c = context(); mountMainMenu(d.root, c.ctx);
    const at = (id: string) => d.html().indexOf(`id="${id}"`);
    expect(at('m-replays1')).toBeGreaterThanOrEqual(0);
    expect(at('m-replays1')).toBeLessThan(d.html().indexOf('<nav class="home-nav'));
    expect(at('m-inv1')).toBeLessThan(at('m-playbig'));
    expect(d.html()).not.toContain('id="m-shop1"');
    d.get('m-replays1').fire('click'); expect(c.openReplays).toHaveBeenCalledOnce();
  });
  it('updates replay visibility when purist mode changes', () => {
    const d = dom(), c = context(true), screen = mountMainMenu(d.root, c.ctx);
    expect(d.get('m-replays1').style.display).toBe('none');
    c.ctx.query = { ...c.ctx.query, features: visibleFeatures({ purist: false }) }; screen.render();
    expect(d.get('m-replays1').style.display).toBe('');
  });
});

function doc(id: string, createdAt: number, name: string): ReplayDoc {
  const skin = { id: 'bumps', parts: [] };
  return { id, createdAt, names: ['Me', name], rules: { mode: 'bot', setsMode: 3 }, score: [15, 8], sets: [2, 1], length: 3600,
    skins: [skin, skin], colors: [['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']] } as unknown as ReplayDoc;
}
const NOW = Date.parse('2026-11-19T12:00:00Z');
it.each(['de', 'en'] as const)('lists newest first with the date, mode, names and the set score in %s', lang => {
  setLang(lang);
  const docs = [doc('older', Date.UTC(2026, 10, 1), 'Older'), doc('newer', Date.UTC(2026, 10, 4), '<Newer>')];
  const html = replayList(docs, () => 'ok', false, NOW);
  expect(html.indexOf('&lt;Newer&gt;')).toBeLessThan(html.indexOf('Older'));
  expect(html).toContain(`<time datetime="2026-11-04T00:00:00.000Z">${new Date(docs[1].createdAt).toLocaleDateString(lang, { dateStyle: 'medium' })}</time>`);
  expect(html).toContain(lang === 'de' ? 'Gegen Bot' : 'Vs Bot');
  expect(html, 'no match length').not.toContain('1:00'); expect(html).not.toContain('>Me<');
  expect(html).toContain('<span class="rp-score">2:1</span>');
  expect(html).not.toContain('15:8');
  expect(html).not.toContain('<Newer>');
  expect(docs.map(d => d.id)).toEqual(['older', 'newer']);
});
it('refreshes on open, handles an empty list and returns to the main menu', () => {
  const d = dom(), c = context();
  let docs: readonly ReplayDoc[] = [];
  c.ctx.replays = { list: () => docs, verify: () => 'ok', remove: () => true };
  const screen = mountReplays(d.root, c.ctx);
  expect(d.get('replays-list').innerHTML).toContain('Noch keine Replays'); expect(d.get('replays-keeps').hidden, 'no limit line without a replay').toBe(true);
  docs = [doc('new', Date.UTC(2026, 10, 4), 'Latest')];
  screen.open(); expect(c.show).toHaveBeenCalledWith('m-replays');
  expect(d.get('replays-list').innerHTML).toContain('Latest'); expect(d.get('replays-keeps').hidden).toBe(false);
  expect(d.get('m-title').textContent).toBe('Zuschauen');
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
  expect(d.html()).toContain('data-i18n="screens.replays.refused"');
  for (const id of ['replays-notice', 'replays-offline']) expect(d.html(), 'both notices use one box').toContain(`<p id="${id}" class="rp-note"`);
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
    expect(html).toContain(lang === 'de' ? 'Passt nicht mehr zum Spiel' : 'No longer fits the game');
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
  it('offers no Play for a checksum-mismatch entry and refuses to open it', () => {
    const d = dom(), c = context();
    const open = vi.fn();
    const good = doc('good', 2, 'Good'), bad = doc('bad', 1, 'Bad');
    c.ctx.replays = { list: () => [good, bad], verify: x => x.id === 'bad' ? 'checksum' : 'ok', remove: () => true, open };
    mountReplays(d.root, c.ctx).open();
    const html = d.get('replays-list').innerHTML;
    expect(html.match(/data-replay-open="[a-z]+"/g)).toEqual(['data-replay-open="good"']);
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

it.each(['de', 'en'] as const)('shows an escaped tournament round (%s)', lang => {
  setLang(lang);
  const html = replayList([{ ...doc('tour', 100, 'A'), tournament: { round: '<Semifinal>', matchIndex: 1 } }]);
  expect(html).toContain('&lt;Semifinal&gt;'); expect(html).not.toContain('<Semifinal>');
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
    const d = dom(), c = context();
    c.ctx.replays = { list: () => [doc('good', 2, 'Good')], verify: () => 'ok', remove: () => true, share: async () => '' };
    mountReplays(d.root, c.ctx);
    d.get('replays-list').fire('click', moreClick);
    expect(menuEntries.map(e => e.id)).toEqual(['share', 'delete']);
    expect(replayList([doc('bad', 1, 'Bad')], () => 'checksum', true)).not.toContain('data-replay-more');
  });
  const LINK = 'https://wobble-beach.gg/#replay=secret';
  beforeEach(() => { vi.mocked(toast).mockClear(); });
  const moreClick = { target: { closest: (selector: string) => selector === '[data-replay-more]' ? { dataset: { replayMore: '0' } } : null } };
  function sharing(share: (id: string) => Promise<string>, writeText: (text: string) => Promise<void>) {
    const d = dom(), c = context();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    c.ctx.replays = { list: () => [doc('good', 1, 'Good')], verify: () => 'ok', remove: () => true, share };
    const screen = mountReplays(d.root, c.ctx);
    const ask = (): void => { d.get('replays-list').fire('click', moreClick); runEntry('share'); };
    return { d, c, screen, ask };
  }
  it('2644 asks first: Share opens the panel in place of the list and publishes nothing, Cancel closes it', () => {
    const share = vi.fn(async () => LINK), writeText = vi.fn().mockResolvedValue(undefined);
    const { d, ask } = sharing(share, writeText);
    expect(d.get('rp-share').hidden).toBe(true); expect(d.get('replays-list').hidden).toBe(false);
    ask();
    expect(d.get('rp-share').hidden).toBe(false); expect(d.get('replays-list').hidden).toBe(true);
    expect(d.get('rp-share-card').innerHTML).toContain('</span> Good'); expect(d.get('rp-share-card').innerHTML).not.toContain('<button');
    expect(d.get('rp-share-title').hidden).toBe(false); expect(d.get('rp-share-text').hidden).toBe(false);
    expect(d.get('rp-share-go').hidden).toBe(false); expect(d.get('rp-share-cancel').hidden).toBe(false);
    expect(d.get('rp-share-made').hidden).toBe(true); expect(d.get('rp-share-copy').hidden).toBe(true);
    d.get('rp-share-cancel').fire('click');
    expect(d.get('rp-share').hidden).toBe(true); expect(d.get('replays-list').hidden).toBe(false);
    expect(share).not.toHaveBeenCalled(); expect(writeText).not.toHaveBeenCalled();
  });
  it('2644 explains in the panel what becomes public', () => {
    const d = dom(); mountReplays(d.root, context().ctx);
    expect(d.html()).toMatch(/id="rp-share-text"[^>]*data-i18n="screens\.replays\.shareExplain"/);
    for (const lang of ['de', 'en'] as const) { setLang(lang); expect(t('screens.replays.shareExplain')).toContain('30'); }
    setLang('en');
    expect(t('screens.replays.shareExplain')).toBe('Anyone with the link can watch it for 30 days, including the names and looks. The link still works after you delete the replay or your account.');
  });
  it('2644 publishes once on the yes, shows the link and copies it', async () => {
    let finish!: (url: string) => void;
    const share = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    const writeText = vi.fn().mockResolvedValue(undefined);
    const { d, ask } = sharing(share, writeText);
    ask(); d.get('rp-share-go').fire('click'); d.get('rp-share-go').fire('click');
    expect(share).toHaveBeenCalledExactlyOnceWith('good');
    expect(d.get('rp-share-go').disabled).toBe(true); expect(d.get('rp-share-cancel').disabled).toBe(true);
    finish(LINK);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(LINK));
    await vi.waitFor(() => expect(d.get('rp-share-status').textContent).toBe('Link kopiert. Er ist 30 Tage gültig.'));
    expect(d.get('rp-share-link').textContent).toBe(LINK);
    expect(d.get('rp-share-made').hidden).toBe(false); expect(d.get('rp-share-copy').hidden).toBe(false); expect(d.get('rp-share-done').hidden).toBe(false);
    expect(d.get('rp-share-go').hidden).toBe(true); expect(d.get('rp-share-cancel').hidden).toBe(true);
    expect(d.get('rp-share-title').hidden, 'the question is answered').toBe(true); expect(d.get('rp-share-text').hidden).toBe(true);
    expect(toast).not.toHaveBeenCalled();
    d.get('rp-share-done').fire('click');
    expect(d.get('rp-share').hidden).toBe(true); expect(d.get('replays-list').hidden).toBe(false);
  });
  it('2644 a refused clipboard says the link exists; each further copy reuses the link and publishes nothing', async () => {
    const share = vi.fn(async () => LINK);
    const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
    const { d, ask } = sharing(share, writeText);
    ask(); d.get('rp-share-go').fire('click');
    await vi.waitFor(() => expect(d.get('rp-share-status').textContent).toBe('Der Link existiert, wurde aber nicht kopiert. Markiere ihn oder versuche es erneut.'));
    expect(d.get('rp-share-status').hidden).toBe(false);
    expect(d.get('rp-share-link').textContent).toBe(LINK);
    d.get('rp-share-copy').fire('click');
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(d.get('rp-share-link').textContent).toBe(LINK);
    d.get('rp-share-copy').fire('click');
    await vi.waitFor(() => expect(d.get('rp-share-status').textContent).toBe('Link kopiert. Er ist 30 Tage gültig.'));
    expect(writeText.mock.calls).toEqual([[LINK], [LINK], [LINK]]);
    // Closed and asked again: the same link is there to copy, with no second share.
    d.get('rp-share-done').fire('click'); ask();
    expect(d.get('rp-share-link').textContent).toBe(LINK);
    expect(d.get('rp-share-go').hidden).toBe(true); expect(d.get('rp-share-copy').hidden).toBe(false);
    expect(share).toHaveBeenCalledExactlyOnceWith('good');
    expect(toast).not.toHaveBeenCalled();
  });
  it('2644 a missing clipboard counts as a failed copy, not as a failed share', async () => {
    const d = dom(), c = context(), share = vi.fn(async () => LINK);
    vi.stubGlobal('navigator', {});
    c.ctx.replays = { list: () => [doc('good', 1, 'Good')], verify: () => 'ok', remove: () => true, share };
    mountReplays(d.root, c.ctx);
    d.get('replays-list').fire('click', moreClick); runEntry('share'); d.get('rp-share-go').fire('click');
    await vi.waitFor(() => expect(d.get('rp-share-status').textContent).toBe('Der Link existiert, wurde aber nicht kopiert. Markiere ihn oder versuche es erneut.'));
    expect(d.get('rp-share-link').textContent).toBe(LINK); expect(toast).not.toHaveBeenCalled();
  });
  it.each([[413, 'Zu groß zum Teilen.'], [429, 'Bitte versuche es später erneut.'], [500, 'Der Replay-Link konnte nicht erstellt werden.']])('maps HTTP %s to its toast, closes the panel and copies nothing', async (status, message) => {
    const writeText = vi.fn();
    const { d, ask } = sharing(vi.fn().mockRejectedValue({ status }), writeText);
    ask(); d.get('rp-share-go').fire('click');
    await vi.waitFor(() => expect(toast).toHaveBeenLastCalledWith(message));
    expect(writeText).not.toHaveBeenCalled();
    expect(d.get('rp-share').hidden).toBe(true); expect(d.get('replays-list').hidden).toBe(false);
  });
  it('2644 Back closes the share panel through the dismiss stack first; the next Back goes to the screen', () => {
    const { d, c, ask } = sharing(vi.fn(async () => LINK), vi.fn().mockResolvedValue(undefined));
    d.get('m-replays').hidden = false;
    expect(dismissStack.back(), 'no panel, no layer').toBe(false);
    ask();
    expect(dismissStack.back()).toBe(true);
    expect(d.get('rp-share').hidden).toBe(true); expect(d.get('replays-list').hidden).toBe(false);
    expect(dismissStack.back(), 'the panel left the stack').toBe(false);
    // Cancel takes the layer off too.
    ask(); d.get('rp-share-cancel').fire('click'); expect(dismissStack.back()).toBe(false);
    // The close button is the screen's own Back (the app routes it through history): it never closes only the panel.
    d.get('m-replays-back').fire('click'); expect(c.to).toHaveBeenCalledWith('m-step1');
  });
  it('2644 a panel left open by a closed screen uses up no Back', () => {
    const { d, ask } = sharing(vi.fn(async () => LINK), vi.fn().mockResolvedValue(undefined));
    d.get('m-replays').hidden = false; ask();
    d.get('m-replays').hidden = true;
    expect(dismissStack.back()).toBe(false);
    expect(d.get('rp-share').hidden).toBe(true);
  });
});

describe('a card tells the result at a glance (#2612, #2883)', () => {
  const match = (mode: ReplayDoc['rules']['mode'], sets: [number, number], score: [number, number] = [15, 8], extra: Partial<ReplayDoc> = {}): ReplayDoc =>
    ({ ...doc('m', 1, 'Sunny'), rules: { mode, setsMode: 3 } as ReplayDoc['rules'], sets, score, ...extra });
  it('names the winner by sets, then by points, and none for a level result', () => {
    expect(replayWinner(match('bot', [2, 1]))).toBe(0);
    expect(replayWinner(match('online', [0, 2]))).toBe(1);
    expect(replayWinner(match('2p', [1, 1], [9, 15]))).toBe(1);
    expect(replayWinner(match('2p', [0, 0], [0, 0]))).toBeNull();
  });
  it('gives no result for a replay without an own side outside a bot match, where the player is on the left', () => {
    expect(replayResult(match('bot', [2, 0]))).toBe('win');
    expect(replayResult(match('bot', [0, 2]))).toBe('loss');
    for (const mode of ['online', '2p', 'bots', 'tournament'] as const) expect(replayResult(match(mode, [2, 0]))).toBeNull();
  });
  it('2641 gives win or loss from a stored own side in any mode, and nothing without one', () => {
    for (const mode of ['online', 'tournament'] as const) {
      expect(replayResult(match(mode, [2, 0], [0, 0], { ownSide: 0 }))).toBe('win');
      expect(replayResult(match(mode, [2, 0], [0, 0], { ownSide: 1 }))).toBe('loss');
      expect(replayResult(match(mode, [0, 2], [0, 0], { ownSide: 1 }))).toBe('win');
      expect(replayResult(match(mode, [1, 1], [9, 9], { ownSide: 1 })), 'a level result').toBeNull();
    }
    expect(replayResult(match('2p', [2, 0]))).toBeNull();
    expect(replayResult(match('bot', [0, 2], [0, 0], { ownSide: 1 }))).toBe('win');
    setLang('en');
    const tag = (d: ReplayDoc) => /class="rp-tag[^>]*>[^<]*/.exec(replayList([d]))?.[0];
    expect(tag(match('online', [2, 0], [0, 0], { ownSide: 1 }))).toBe('class="rp-tag loss">Loss');
    expect(tag(match('online', [0, 2], [0, 0], { ownSide: 1 }))).toBe('class="rp-tag win">Win');
    expect(tag(match('tournament', [2, 1], [0, 0], { ownSide: 0 }))).toBe('class="rp-tag win">Win');
    expect(tag(match('tournament', [2, 1], [0, 0])), 'no side stored: no label').toBeUndefined();
  });
  it('2883 marks the winning side of the picture, and none for a level result', () => {
    const won = (d: ReplayDoc) => /class="beach rp-pic([^"]*)"/.exec(replayList([d]))?.[1];
    expect(won(match('online', [2, 0]))).toBe(' won-0');
    expect(won(match('2p', [0, 2]))).toBe(' won-1');
    expect(won(match('2p', [1, 1], [9, 9]))).toBe('');
  });
  it('2883 gives the winner a happy and the loser a sad face in the outfits of the match', () => {
    const hat = { id: 'bumps', parts: ['cowboyhat'] }, plain = { id: 'bumps', parts: [] };
    const looks = (sets: [number, number], score: [number, number] = [0, 0]) => replayLooks(match('bot', sets, score, { skins: [hat, plain] }), true);
    expect(looks([0, 2]).map(l => [l.face, l.side, l.fill, l.skin.parts])).toEqual([['lost', 0, '#ff7a1a', ['cowboyhat']], ['cheer', 1, '#2f8cff', []]]);
    expect(looks([2, 0]).map(l => l.face)).toEqual(['cheer', 'lost']);
    expect(looks([1, 1]).map(l => l.face)).toEqual(['neutral', 'neutral']);
  });
  it('2883 shows the kind of match as the sky of the Play menu', () => {
    const sky = (mode: ReplayDoc['rules']['mode']) => /data-sky="(\w+)"/.exec(replayList([match(mode, [2, 0])]))?.[1];
    expect((['online', 'bot', 'bots', '2p', 'tournament'] as const).map(sky)).toEqual(['online', 'solo', 'solo', 'local', 'local']);
  });
  it('shows the points when the match was one set, the sets otherwise', () => {
    expect(replayScore(match('bot', [1, 0], [21, 17], { rules: { mode: 'bot', setsMode: 1 } as ReplayDoc['rules'] }))).toEqual([21, 17]);
    expect(replayScore(match('bot', [2, 1]))).toEqual([2, 1]);
  });
  it('shows the bot level, the flag of a side and the round of a tournament match', () => {
    setLang('en');
    const level = replayList([match('bot', [2, 0], [15, 8], { rules: { mode: 'bot', setsMode: 3, level: 2 } as ReplayDoc['rules'] })]);
    expect(level).toContain('<span>Vs Bot</span> <span>Hard</span>');
    const flag = replayList([match('online', [2, 0], [15, 8], { countries: ['DE', null] })]);
    expect(flag).toContain('data-icon="flag:DE"');
    expect(replayList([match('tournament', [2, 0], [15, 8], { tournament: { round: 'Final', matchIndex: 0 } })])).toContain('<span>Tournament</span> <span>Final</span>');
    expect(replayList([match('2p', [1, 0], [15, 8], {})])).toContain('<span>1v1</span></span>');
    const mate = { color: ['#fff', '#fff'], skin: { id: 'bumps', parts: [] } }, mates = { mates: [mate, mate] } as never;   // two against two (#3000)
    for (const mode of ['bot', '2p'] as const) expect(replayList([match(mode, [1, 0], [15, 8], mates)])).toContain('<span>2v2</span></span>');
    expect(replayList([match('online', [1, 0], [15, 8], mates)])).toContain('<span>Online</span> <span>2v2</span>');
  });
  it('2883 says today and yesterday with the time, else the date, without headings, and puts replays that cannot play last', () => {
    setLang('en');
    const day = (id: string, daysAgo: number) => doc(id, NOW - daysAgo * 86_400_000, id);
    const docs = [day('today', 0), day('yesterday', 1), day('last-week', 6), day('old', 0)];
    const html = replayList(docs, d => d.id === 'old' ? 'checksum' : 'ok', true, NOW);
    const clock = new Date(NOW).toLocaleTimeString('en', { timeStyle: 'short' });
    expect([...html.matchAll(/<time [^>]*>([^<]*)</g)].map(m => m[1])).toEqual([`Today ${clock}`, `Yesterday ${clock}`, 'Nov 13, 2026']);
    expect(html).not.toContain('<h3');
    expect(html.indexOf('No longer fits the game')).toBeGreaterThan(html.indexOf('last-week'));
    expect(replayOrder(docs, d => d.id === 'old' ? 'checksum' : 'ok').map(d => d.id)).toEqual(['today', 'yesterday', 'last-week', 'old']);
  });
  it('says how many replays the device or the account keeps, and when the list is full', () => {
    setLang('en');
    const d = dom(), c = context(); let source: 'local' | 'account' = 'local', n = 5;
    c.ctx.replays = { list: () => Array.from({ length: n }, (_, i) => doc(`r${i}`, i, `R${i}`)), verify: () => 'ok', remove: () => true, source: () => source, signedIn: () => true };
    const screen = mountReplays(d.root, c.ctx);
    expect(d.get('replays-keeps').textContent).toBe('This device keeps the latest 5 replays.');
    source = 'account'; n = 6; screen.render();
    expect(d.get('replays-keeps').textContent).toBe('Your account keeps the latest 20 replays.');
  });
});

describe('Share and Delete behind the "…" button (#2883)', () => {
  const at = (key: string, value: string) => ({ target: { closest: (selector: string) => selector === `[data-replay-${key}]` ? { dataset: { [`replay${key[0]!.toUpperCase()}${key.slice(1)}`]: value } } : null } });
  function open() {
    const d = dom(), c = context();
    c.ctx.replays = { list: () => [doc('a', 2, 'Alpha'), doc('b', 1, 'Beta')], verify: () => 'ok', remove: () => true, open: () => {}, share: async () => '' };
    mountReplays(d.root, c.ctx).open();
    d.get('m-replays').hidden = false;
    // The markup of the list is a string here: give the nodes the state it starts with.
    for (const i of [0, 1]) { d.get(`rp-foot-${i}`).hidden = false; d.get(`rp-acts-${i}`).hidden = true; }
    const press = (key: string, value: string) => d.get('replays-list').fire('click', at(key, value));
    /** "…" of card `i`, then the entry of its menu. */
    const pick = (i: number, entry: 'share' | 'delete'): void => { press('more', String(i)); runEntry(entry); };
    const shown = () => [0, 1].map(i => d.get(`rp-acts-${i}`).hidden ? (d.get(`rp-foot-${i}`).hidden ? 'none' : 'foot') : 'acts');
    return { d, press, pick, shown };
  }
  it('starts closed and names both actions in words', () => {
    const { d, press } = open(), html = d.get('replays-list').innerHTML;
    expect(html.match(/id="rp-acts-\d" hidden/g)).toHaveLength(2);
    press('more', '0');
    expect(menuEntries.map(e => [e.id, e.label, !!e.danger])).toEqual([['share', 'Teilen', false], ['delete', 'Löschen', true]]);
    expect(html).toMatch(/id="rp-del-0" class="btn danger replay-delete">Löschen<\/button>/);
  });
  it('asks in place of one match at a time; Back and the cancelled question close it', () => {
    const { d, press, pick, shown } = open();
    press('more', '0'); expect(shown(), 'the menu alone changes no card').toEqual(['foot', 'foot']);
    pick(0, 'delete'); expect(shown()).toEqual(['acts', 'foot']);
    expect(d.get('rp-del-0-go').hidden, 'delete asks first').toBe(false);
    pick(1, 'delete'); expect(shown()).toEqual(['foot', 'acts']);
    expect(dismissStack.back()).toBe(true); expect(shown()).toEqual(['foot', 'foot']);
    expect(dismissStack.back(), 'nothing left to close').toBe(false);
    pick(0, 'delete'); d.get('rp-del-0-cancel').fire('click');
    expect(shown()).toEqual(['foot', 'foot']); expect(dismissStack.back()).toBe(false);
  });
  it('a click on the picture or on a row plays, but not while Delete asks', () => {
    const { d, pick } = open(), play = vi.fn();
    const card = { querySelector: (selector: string) => selector === '.replay-delete[hidden]' ? (d.get('rp-del-0').hidden ? {} : null) : { click: play } };
    const picture = { target: { closest: (selector: string) => selector === '.rp-pic,.rp-two,.rp-row .rp-info' ? { closest: () => card } : null } };
    d.get('rp-del-0').hidden = false;
    d.get('replays-list').fire('click', picture); expect(play).toHaveBeenCalledTimes(1);
    pick(0, 'delete');
    d.get('replays-list').fire('click', picture); expect(play, 'the question is open').toHaveBeenCalledTimes(1);
    d.get('rp-del-0-cancel').fire('click');
    d.get('replays-list').fire('click', picture); expect(play).toHaveBeenCalledTimes(2);
  });
  it('Share closes the actions, so the list is as before when the question closes', () => {
    const { d, pick, shown } = open();
    pick(0, 'share');
    expect(d.get('rp-share').hidden).toBe(false); expect(shown()).toEqual(['foot', 'foot']);
    expect(dismissStack.back()).toBe(true); expect(d.get('rp-share').hidden).toBe(true); expect(dismissStack.back()).toBe(false);
  });
});

describe('the large card and a redraw (#3261)', () => {
  const classes = (html: string): string[] => [...html.matchAll(/<article class="([^"]+)"/g)].map(m => m[1]!);
  it('gives the newest playable replay the picture and every other one a row', () => {
    const docs = [doc('old', 3, 'Old'), doc('mid', 2, 'Mid'), doc('new', 1, 'New')];
    const html = replayList(docs, d => d.id === 'old' ? 'checksum' : 'ok', true);
    expect(classes(html)).toEqual(['rp-card', 'rp-card rp-row', 'rp-card rp-row']);
    expect(html.match(/class="beach /g)).toHaveLength(1);
    expect(html.indexOf('data-replay-open="mid"')).toBeLessThan(html.indexOf('rp-row'));
  });
  it('has rows only when no replay can play any more', () => {
    const html = replayList([doc('a', 2, 'A'), doc('b', 1, 'B')], () => 'checksum');
    expect(classes(html)).toEqual(['rp-card rp-row', 'rp-card rp-row']);
    expect(html).not.toContain('class="beach ');
  });
  it('keeps a flag with the last word of its name', () => {
    const html = replayList([{ ...doc('a', 1, 'Big Sunny'), countries: ['DE', 'PL'] }]);
    expect(html).toMatch(/Big <span class="rp-keep">Sunny\u00a0</);
  });
  function open() {
    const d = dom(), c = context(); let docs = [doc('a', 2, 'Alpha'), doc('b', 1, 'Beta')];
    c.ctx.replays = { list: () => docs, verify: () => 'ok', remove: () => true, share: async () => '' };
    const screen = mountReplays(d.root, c.ctx);
    screen.open(); d.get('m-replays').hidden = false;
    for (const i of [0, 1]) { d.get(`rp-foot-${i}`).hidden = false; d.get(`rp-acts-${i}`).hidden = true; }
    const dots = (i: number) => { const focus = vi.fn(); d.get(`rp-more-${i}`).focus = focus; return focus; };
    const more = (i: number) => d.get('replays-list').fire('click', { target: { closest: (selector: string) => selector === '[data-replay-more]' ? { dataset: { replayMore: String(i) } } : null } });
    /** A newer replay arrives: the markup changes and the known ones move down. */
    const arrives = () => { docs = [doc('n', 3, 'New'), ...docs]; screen.render(); };
    return { d, screen, more, dots, arrives };
  }
  it('keeps an open Delete question while the list is not drawn again', () => {
    const { d, screen, more } = open();
    more(0); runEntry('delete');
    screen.render();
    expect(d.get('rp-acts-0').hidden).toBe(false); expect(d.get('rp-foot-0').hidden).toBe(true);
    expect(d.get('rp-del-0-cancel').hidden).toBe(false); expect(d.get('rp-del-0').hidden).toBe(true);
    expect(dismissStack.back(), 'the question is still a layer').toBe(true);
  });
  it('gives the focus to the dots of the same replay when a redraw closes its question', () => {
    const { d, more, dots, arrives } = open(), focus = dots(1);
    more(0); runEntry('delete');
    arrives();
    expect(focus).toHaveBeenCalledOnce();
    expect(d.get('rp-del-0').hidden).toBe(false);
    expect(dismissStack.back()).toBe(false);
  });
  it('gives the focus to the dots of the same replay when a redraw closes its menu', () => {
    const { more, dots, arrives } = open(), focus = dots(2);
    more(1);
    arrives();
    expect(menuState.open).toBe(false);
    expect(focus).toHaveBeenCalledOnce();
  });
});
