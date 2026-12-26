import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountProfileMenu, profileMenuHtml, type ProfileMenuPorts } from '../../../src/ui/components/profile-menu';
import type { AccountLine } from '../../../src/ui/components/account-line';
import { toast } from '../../../src/ui/components/toast';
import { dismissStack } from '../../../src/ui/dismiss-stack';
import { thresholdFor } from '../../../src/profile/level';
import { newProfileStats } from '../../../src/profile/model';
import { t } from '../../../src/i18n';
import type { Profile } from '../../../src/config/types';
import type { AccountSaveView } from '../../../src/ui/contracts/account';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const profile = (id: string, name: string): Profile => ({ id, name, color: 'Orange', country: 'DE', inventory: [], device: 'mouse', ball: 'ball:logo', ballEquipmentVersion: 2, skin: { id: 'bumps', parts: [] } });
/** The rows in document order: `#id` or the picked profile. */
const rowsOf = (html: string): string[] => [...html.matchAll(/<button type="button" class="[^"]*" (?:id|data-pick)="([^"]+)"/g)].map(m => m[1]);

describe('profile menu rows (#2888)', () => {
  const own = profile('a', 'Ada');
  const line = (over: Partial<AccountLine>): AccountLine => ({ tone: 'ok', text: 'account.status.synced', go: 'account.title', hot: false, ...over });

  it('the own profile comes first, the others follow with their level, then New profile', () => {
    const html = profileMenuHtml({ own, others: [{ ...profile('b', 'Bo <i>'), level: 7 }, { ...profile('c', 'Cy'), level: 1 }], line: null });
    expect(rowsOf(html)).toEqual(['pm-me', 'b', 'c', 'pm-new']);
    expect(html).toContain('Bo &lt;i&gt;');
    expect(html).toContain(`<small>${t('screens.profile.level', { level: 7 })}</small>`);
    expect(html).toContain(`<small>${t('screens.profile.level', { level: 1 })}</small>`);
    expect(html).toContain(t('screens.profile.new'));
  });
  it('Purist shows no level', () => {
    const html = profileMenuHtml({ own, others: [{ ...profile('b', 'Bo'), level: null }], line: null });
    expect(html.slice(html.indexOf('data-pick="b"'), html.indexOf('id="pm-new"'))).not.toContain('<small>');
  });
  it.each([
    ['ok', '✓', line({ detail: 'p@example.com' }), 'p@example.com'],
    ['warn', '!', line({ tone: 'warn', text: 'account.status.conflict', hint: 'account.line.unsaved', hot: true }), t('account.line.unsaved')],
    ['off', '<svg', line({ tone: 'off', text: 'account.line.offline', hint: 'account.line.offlineHint' }), t('account.line.offlineHint')],
    ['local', '<svg', line({ tone: 'local', text: 'account.line.local', hint: 'account.line.localHint', go: 'account.line.signin', hot: true }), t('account.line.localHint')],
  ] as const)('the account line in tone %s has its mark, words and button label', (tone, mark, model, small) => {
    const html = profileMenuHtml({ own, others: [], line: model });
    expect(html).toContain(`<span class="pm-mark ${tone}" aria-hidden="true">${mark}`);
    expect(html).toContain(`<b>${t(model.text)}</b><small>${small}</small>`);
    expect(html).toContain(`<span class="btn${model.hot ? ' primary' : ''}">${t(model.go)}</span></button>`);
  });
  it('has no account line without the account service', () => {
    expect(profileMenuHtml({ own, others: [], line: null })).not.toContain('pm-account');
  });
});

/** The mounted menu; the rows live as long as the markup of the board, as in a browser. */
function mount(opts: { phase?: 'menu' | 'paused'; progression?: boolean; accounts?: boolean; save?: AccountSaveView['status'] } = {}) {
  interface Row { id: string; dataset: { pick?: string }; focus(): void }
  let markup = '', rows = new Map<string, Row>();
  const focusOn = (el: unknown) => { (document as unknown as { activeElement: unknown }).activeElement = el; };
  const row = (selector: string): Row | null => {
    const html = d.get('pm-board').innerHTML;
    if (html !== markup) { markup = html; rows = new Map(); }
    const id = /^#(.+)$/.exec(selector)?.[1], pick = /^\[data-pick="(.+)"\]$/.exec(selector)?.[1];
    if (!html.includes(id ? `id="${id}"` : `data-pick="${pick}"`)) return null;
    if (!rows.has(selector)) { const node: Row = { id: id ?? '', dataset: pick ? { pick } : {}, focus: () => focusOn(node) }; rows.set(selector, node); }
    return rows.get(selector)!;
  };
  const d: ReturnType<typeof fakeDom> = fakeDom({ hidden: true, listenerList: true, extend: id => ({
    focus() { focusOn(d.get(id!)); },
    getClientRects: () => [{}],
    ...(id === 'pm-board' ? { querySelector: (selector: string) => row(selector), contains: (el: unknown) => [...rows.values()].includes(el as Row) } : {}),
  }) });
  const ada = profile('a', 'Ada'), bo = profile('b', 'Bo');
  const session = { profile: ada, profiles: [bo, ada], stats: { a: newProfileStats(), b: { ...newProfileStats(), xp: thresholdFor(7) } } };
  const actions = { openNewProfile: vi.fn(), saveSettings: vi.fn(), showOwnProfile: vi.fn() }, open = vi.fn(), changed = vi.fn();
  const switchTo = vi.fn((id: string) => { session.profile = session.profiles.find(p => p.id === id)!; });
  const ctx = fakePorts<ProfileMenuPorts>({
    session, query: { phase: opts.phase ?? 'menu', features: { progression: opts.progression ?? true, skins: true } }, actions, profileActions: { switchTo },
    cloud: opts.accounts === false ? null : { account: { ready: true, open, view: { enabled: true, session: opts.save ? { accountId: 'a' } : null, status: 'idle', pendingConfirmation: false }, ...(opts.save ? { saves: { view: { scope: 'a', status: opts.save } } } : {}) } },
  });
  const host = d.get('m-step1'), opener = d.get('m-profile1');
  const menu = mountProfileMenu(host as unknown as HTMLElement, opener as unknown as HTMLElement, ctx, changed);
  const tap = (selector: string) => {
    const target = row(selector);
    if (!target) throw new Error(`no row ${selector}`);
    d.get('pm-board').fire('click', { target: { closest: () => target } });
  };
  return { d, menu, session, ctx, actions, open, changed, switchTo, host, opener, row, tap, pop: d.get('m-profiles'), html: () => d.get('pm-board').innerHTML, active: () => document.activeElement as unknown };
}

describe('profile menu (#2888)', () => {
  it('a tap on the profile button opens it with the focus on the own profile and opens nothing else', () => {
    const s = mount();
    expect(s.opener.getAttribute('aria-expanded')).toBe('false');
    s.opener.click();
    expect(s.pop.hidden).toBe(false);
    expect(s.opener.getAttribute('aria-expanded')).toBe('true');
    expect(rowsOf(s.html())).toEqual(['pm-me', 'b', 'pm-new', 'pm-account']);
    expect(s.html()).toContain(t('screens.profile.level', { level: 7 }));
    expect(s.active()).toBe(s.row('#pm-me'));
    expect(s.actions.showOwnProfile).not.toHaveBeenCalled();
  });
  it('Purist shows no level, a build without accounts no account line', () => {
    const s = mount({ progression: false, accounts: false });
    s.opener.click();
    expect(rowsOf(s.html())).toEqual(['pm-me', 'b', 'pm-new']);
    expect(s.html()).not.toContain(t('screens.profile.level', { level: 7 }));
  });
  it('a tap on another profile switches and saves once, closes the menu, redraws home and says so', () => {
    const s = mount();
    s.opener.click(); s.tap('[data-pick="b"]');
    expect(s.switchTo).toHaveBeenCalledExactlyOnceWith('b');
    expect(s.actions.saveSettings).toHaveBeenCalledOnce();
    expect(s.switchTo.mock.invocationCallOrder[0]).toBeLessThan(s.actions.saveSettings.mock.invocationCallOrder[0]);
    expect(s.changed).toHaveBeenCalledOnce();
    expect(s.pop.hidden).toBe(true);
    expect(s.active()).toBe(s.opener);
    expect(toast).toHaveBeenCalledExactlyOnceWith(t('screens.profile.toastSwitched', { name: 'Bo' }));
    s.opener.click();
    expect(rowsOf(s.html()).slice(0, 2)).toEqual(['pm-me', 'a']);
  });
  it('switches nothing while a game is paused', () => {
    const s = mount({ phase: 'paused' });
    s.opener.click(); s.tap('[data-pick="b"]');
    expect(s.switchTo).not.toHaveBeenCalled();
    expect(s.actions.saveSettings).not.toHaveBeenCalled();
    expect(s.changed).not.toHaveBeenCalled();
    expect(s.session.profile.id).toBe('a');
  });
  it.each(['#pm-me', '#pm-new', '#pm-account'])('%s runs its action once and closes the menu; the way back lands on the profile button', id => {
    const s = mount();
    s.opener.click(); s.tap(id);
    const calls = { '#pm-me': s.actions.showOwnProfile, '#pm-new': s.actions.openNewProfile, '#pm-account': s.open };
    for (const [key, action] of Object.entries(calls)) expect(action, key).toHaveBeenCalledTimes(key === id ? 1 : 0);
    expect(s.pop.hidden).toBe(true);
    expect(s.host.dataset.returnFocus).toBe('m-profile1');
    expect(s.active(), 'the window that opens takes the focus').not.toBe(s.opener);
    expect(s.switchTo).not.toHaveBeenCalled();
  });
  it('Escape closes it and returns the focus to the button', () => {
    const s = mount(), preventDefault = vi.fn(), stopPropagation = vi.fn();
    s.opener.click();
    s.pop.fire('keydown', { key: 'Escape', preventDefault, stopPropagation });
    expect(s.pop.hidden).toBe(true);
    expect(s.active()).toBe(s.opener);
    expect(stopPropagation).toHaveBeenCalledOnce();
  });
  it('the closed menu leaves Escape to the window that opened from it, even while its row still has the focus', () => {
    const s = mount(), preventDefault = vi.fn(), stopPropagation = vi.fn();
    s.opener.click(); s.tap('#pm-me');
    s.pop.fire('keydown', { key: 'Escape', preventDefault, stopPropagation });
    expect(stopPropagation).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });
  it('Back and a tap beside the menu close it the same way', () => {
    const s = mount();
    s.opener.click();
    expect(dismissStack.back()).toBe(true);
    expect(s.pop.hidden).toBe(true);
    expect(s.active()).toBe(s.opener);
    s.opener.click();
    s.pop.fire('click', { target: s.pop });
    expect(s.pop.hidden).toBe(true);
    expect(s.active()).toBe(s.opener);
  });
  it.each(['#pm-new', '[data-pick="b"]'])('a render with new content keeps the focus on %s', selector => {
    const s = mount();
    s.opener.click();
    const before = s.row(selector)!; before.focus();
    s.session.stats.b.xp = thresholdFor(8); s.menu.render();
    const after = s.row(selector)!;
    expect(s.html()).toContain(t('screens.profile.level', { level: 8 }));
    expect(after).not.toBe(before);
    expect(s.active()).toBe(after);
  });
  it('a focused row that is gone hands the focus to the own profile', () => {
    const s = mount();
    s.opener.click(); s.row('[data-pick="b"]')!.focus();
    s.session.profiles = [s.session.profile]; s.menu.render();
    expect(s.active()).toBe(s.row('#pm-me'));
  });
  it('the account line follows the save while the menu is open', () => {
    const s = mount({ save: 'pending' });
    s.opener.click();
    expect(s.html()).toContain(t('account.line.saving'));
    Object.assign(s.ctx.cloud!.account.saves!.view, { status: 'ready' }); s.menu.render();
    expect(s.html()).toContain(t('account.status.synced'));
  });
});
