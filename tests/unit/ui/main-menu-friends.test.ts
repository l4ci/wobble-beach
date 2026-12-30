import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import { newProfileStats } from '../../../src/profile/model';
import { t } from '../../../src/i18n';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { MainMenuPorts } from '../../../src/ui/screens/main-menu';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function dom() {
  return fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div') }) });
}

function mount(opts: { signedIn: boolean; incoming?: number; online?: number; friends?: boolean; accounts?: boolean }) {
  const d = dom();
  const friends = { incoming: () => opts.incoming ?? 0, online: () => opts.online ?? 0, poll: vi.fn() };
  const openFriends = vi.fn();
  const ctx = fakePorts<MainMenuPorts>({
    router: { show: vi.fn(), onShown() {} }, session: { profile: { id: 'p', inventory: [] }, newsRead: [], stats: { p: newProfileStats() }, purist: false },
    cloud: { account: { ready: true, view: { enabled: opts.accounts !== false, session: opts.signedIn ? { accountId: 'a' } : null }, open: vi.fn() }, ...(opts.friends === false ? {} : { friends }) },
    query: { phase: 'menu', menuMode: 'start', features: { inventory: true, replays: true, achievements: true, progression: true, accountNudges: false } },
    actions: { openFriends }, deviceEnv: () => ({ coarseOnly: false, shortSide: 1200, gamepads: 0 }),
  });
  mountMainMenu(d.root, ctx).render();
  return { d, friends, openFriends };
}

describe('2326 home Friends tile', () => {
  it('sits right after the wardrobe tile in the left half of the bar', () => {
    const { d } = mount({ signedIn: true });
    expect(d.html()).toMatch(/id="m-inv1"[^]*?<\/button>\s*<button id="m-friends1" type="button" hidden>/);
  });
  it('2542 shows for a signed-out player on a build with accounts: no marks, no reads, the same click', () => {
    const s = mount({ signedIn: false, incoming: 3, online: 2 });
    expect(s.d.get('m-friends1').hidden).toBe(false);
    expect(s.d.get('m-friends1-badge').hidden).toBe(true);
    expect(s.d.get('m-friends1-online').hidden).toBe(true);
    expect(s.d.get('m-friends1').attrs.get('aria-label')).toBeUndefined();
    expect(s.friends.poll).not.toHaveBeenCalled();
    s.d.get('m-friends1').click();
    expect(s.openFriends).toHaveBeenCalledOnce();
  });
  it('2542 stays hidden on a build without accounts', () => {
    const off = mount({ signedIn: false, accounts: false });
    expect(off.d.get('m-friends1').hidden).toBe(true);
    expect(mount({ signedIn: false, friends: false }).d.get('m-friends1').hidden).toBe(true);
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
