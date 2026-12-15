import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { UiContext } from '../../../src/ui/context';
import { newProfileStats } from '../../../src/profile/model';
import { t } from '../../../src/i18n';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  let html = '';
  function node() {
    const attrs = new Map<string, string>(), listeners = new Map<string, () => void>();
    return { hidden: true, textContent: '', innerHTML: '', style: { display: '' }, title: '', dataset: {} as Record<string, string>,
      attrs, classList: { toggle() {} }, setAttribute: (k: string, v: string) => { attrs.set(k, v); }, getAttribute: (k: string) => attrs.get(k) ?? null,
      removeAttribute: (k: string) => { attrs.delete(k); }, appendChild() {}, remove() {}, addEventListener: (e: string, fn: () => void) => { listeners.set(e, fn); },
      click: () => listeners.get('click')?.(), focus() {}, contains: () => false, closest: () => null,
      querySelectorAll: () => [], querySelector: () => node(), insertAdjacentHTML: (_p: string, h: string) => { html += h; for (const m of h.matchAll(/id="([^"]+)"/g)) get(m[1]); } };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  vi.stubGlobal('document', { createElement: node, getElementById: get, querySelector: () => null, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('MutationObserver', class { observe() {} });
  return { get, html: () => html, root: node() as unknown as HTMLElement };
}

function mount(opts: { signedIn: boolean; incoming?: number; online?: number; friends?: boolean }) {
  const d = dom();
  const friends = { incoming: () => opts.incoming ?? 0, online: () => opts.online ?? 0, poll: vi.fn() };
  const openFriends = vi.fn();
  const ctx = {
    router: { show: vi.fn() }, session: { profile: { id: 'p', inventory: [] }, newsRead: [], stats: { p: newProfileStats() }, purist: false },
    account: { ready: true, view: { enabled: true, session: opts.signedIn ? { accountId: 'a' } : null }, open: vi.fn() },
    query: { phase: 'menu', menuMode: 'start', features: { inventory: true, replays: true, achievements: true, progression: true, accountNudges: false } },
    actions: { openFriends }, deviceEnv: () => ({ coarseOnly: false, shortSide: 1200, gamepads: 0 }),
    ...(opts.friends === false ? {} : { friends }),
  } as unknown as UiContext;
  mountMainMenu(d.root, ctx).render();
  return { d, friends, openFriends };
}

describe('2326 home Friends tile', () => {
  it('sits right after the wardrobe tile in the left half of the bar', () => {
    const { d } = mount({ signedIn: true });
    expect(d.html()).toMatch(/id="m-inv1"[^]*?<\/button>\s*<button id="m-friends1" type="button" hidden>/);
  });
  it('is hidden for a guest and reads nothing', () => {
    const s = mount({ signedIn: false });
    expect(s.d.get('m-friends1').hidden).toBe(true);
    expect(s.friends.poll).not.toHaveBeenCalled();
  });
  it('shows for a signed-in player, reads the requests on render and opens the friends list', () => {
    const s = mount({ signedIn: true });
    expect(s.d.get('m-friends1').hidden).toBe(false);
    expect(s.friends.poll).toHaveBeenCalled();
    s.d.get('m-friends1').click();
    expect(s.openFriends).toHaveBeenCalledOnce();
  });
  it('the request mark shows the number of open incoming requests', () => {
    const none = mount({ signedIn: true, incoming: 0 });
    expect(none.d.get('m-friends1-badge').hidden).toBe(true);
    const two = mount({ signedIn: true, incoming: 2 });
    const badge = two.d.get('m-friends1-badge');
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe('2');
    expect(two.d.get('m-friends1').attrs.get('aria-label')).toBe(`${t('menu.main.friends')} · ${t('menu.main.friendRequests', { n: 2 })}`);
  });
  it('2327 a quieter mark counts the friends online or in a match, hidden while none is', () => {
    const none = mount({ signedIn: true, online: 0 });
    expect(none.d.get('m-friends1-online').hidden).toBe(true);
    expect(none.d.get('m-friends1').attrs.get('aria-label')).toBeUndefined();
    const three = mount({ signedIn: true, online: 3 });
    expect(three.d.get('m-friends1-online').hidden).toBe(false);
    expect(three.d.get('m-friends1-online').textContent).toBe('3');
    expect(three.d.get('m-friends1').attrs.get('aria-label')).toBe(`${t('menu.main.friends')} · ${t('menu.main.friendsOnline', { n: 3 })}`);
    const both = mount({ signedIn: true, incoming: 1, online: 2 });
    expect(both.d.get('m-friends1-badge').textContent).toBe('1');
    expect(both.d.get('m-friends1').attrs.get('aria-label')).toBe(`${t('menu.main.friends')} · ${t('menu.main.friendRequests', { n: 1 })} · ${t('menu.main.friendsOnline', { n: 2 })}`);
  });
  it('stays hidden without the friends port', () => {
    expect(mount({ signedIn: true, friends: false }).d.get('m-friends1').hidden).toBe(true);
  });
});
