import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import { newProfileStats } from '../../../src/profile/model';
import { t } from '../../../src/i18n';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { MainMenuPorts } from '../../../src/ui/screens/main-menu';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** The home screen with its leaderboard icon (#2588): `accounts` is the account service, `signedIn` the session. */
function mount(opts: { accounts: boolean; signedIn?: boolean }) {
  // A `#id` lookup finds the node (the focus target); any other selector gets a throw-away element.
  const d: ReturnType<typeof fakeDom> = fakeDom({ hidden: false, extend: () => ({ querySelector: (sel: string) => sel.startsWith('#') ? d.get(sel.slice(1)) : document.createElement('div') }) });
  d.get('m-profiles').hidden = true;   // closed in its markup, which the double does not read
  const openLeaderboard = vi.fn();
  const ctx = fakePorts<MainMenuPorts>({
    router: { show: vi.fn() }, session: { profile: { id: 'p', inventory: [] }, newsRead: [], stats: { p: newProfileStats() }, purist: false },
    cloud: { account: { ready: true, view: { enabled: opts.accounts, session: opts.signedIn ? { accountId: 'a' } : null }, open: vi.fn() }, friends: { incoming: () => 0, online: () => 0, poll: vi.fn() } },
    query: { phase: 'menu', menuMode: 'start', features: { inventory: true, replays: true, achievements: true, progression: true, accountNudges: false } },
    actions: { openLeaderboard }, deviceEnv: () => ({ coarseOnly: false, shortSide: 1200, gamepads: 0 }),
  });
  const menu = mountMainMenu(d.root, ctx);
  menu.render();
  return { d, openLeaderboard, menu };
}

describe('2588 home leaderboard icon', () => {
  it('sits in the icon rail directly below Replays, with the leaderboard as its accessible name', () => {
    const { d } = mount({ accounts: true });
    expect(d.html()).toMatch(/id="m-replays1"[^]*?<\/button>\s*<button class="home-icon" id="m-board1" type="button" data-i18n-aria-label="screens.title.leaderboard"/);
    expect(t('screens.title.leaderboard')).toBeTruthy();
  });
  it('shows on a build with the account service, for a guest too, and opens the leaderboard from the home screen', () => {
    for (const signedIn of [false, true]) {
      const s = mount({ accounts: true, signedIn });
      expect(s.d.get('m-board1').hidden).toBe(false);
      s.d.get('m-board1').click();
      expect(s.openLeaderboard).toHaveBeenCalledExactlyOnceWith('menu');
    }
  });
  it('is absent without the account service, where the Online card had no leaderboard link either', () => {
    expect(mount({ accounts: false }).d.get('m-board1').hidden).toBe(true);
  });
  it('Back lands on the icon: the render after the leaderboard takes the focus once', () => {
    const s = mount({ accounts: true });
    const icon = s.d.get('m-board1'), focus = vi.spyOn(icon, 'focus');
    icon.click();
    s.menu.render();
    expect(focus).toHaveBeenCalledOnce();
    s.menu.render();
    expect(focus).toHaveBeenCalledOnce();
  });
  it('waits while the home screen is hidden, then takes the focus on its next visible render', () => {
    const s = mount({ accounts: true });
    const icon = s.d.get('m-board1'), focus = vi.spyOn(icon, 'focus');
    icon.click();
    s.menu.el.hidden = true;
    s.menu.render();
    expect(focus).not.toHaveBeenCalled();
    s.menu.el.hidden = false;
    s.menu.render();
    expect(focus).toHaveBeenCalledOnce();
  });
});
