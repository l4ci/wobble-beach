import { afterEach, describe, expect, it, vi } from 'vitest';
import { newProfileStats } from '../../../src/profile/model';
import { mountOwnProfile, type OwnProfilePorts } from '../../../src/ui/screens/own-profile';
import { fakeDom } from './fake-dom';
import { shareProfile } from '../../../src/ui/screens/player';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A DOM double that keeps every element's click listeners, so a test can press a button. */
function dom() {
  vi.stubGlobal('MutationObserver', class { observe() {} });
  return fakeDom({ hidden: true, listenerList: true });
}

vi.mock('../../../src/ui/screens/player', async original => ({ ...await original<typeof import('../../../src/ui/screens/player')>(), shareProfile: vi.fn() }));

describe('My profile (#2325 T4, #2888)', () => {
  const ports = (signedIn: boolean, boardProfileId: string | null, options: { noCloud?: boolean } = {}) => {
    const refresh = vi.fn(() => Promise.resolve());
    const ctx = {
      router: { show: vi.fn() }, home: { to: vi.fn() },
      session: { profile: { id: 'p', name: 'Ada', country: 'DE', skin: { id: 'bumps', parts: [] }, color: 'Orange', ball: 'beach' }, stats: { p: newProfileStats() } },
      query: { features: { progression: true, skins: true, achievements: true } }, actions: { showProfile: vi.fn(), openPlayer: vi.fn() },
      cloud: options.noCloud ? null : {
        account: { view: { enabled: true, session: signedIn ? { email: 'a@b.c' } : null } },
        board: { view: () => ({ status: 'ready', boardProfileId, visibility: 'public' }), publicIdOf: (id: string) => `public-${id}` },
        leaderboard: { view: () => ({ status: 'idle', reply: null }), refresh },
      },
    } as unknown as OwnProfilePorts;
    return { ctx, refresh };
  };
  it('a guest opening the card sends no leaderboard read', () => {
    const d = dom(), { ctx, refresh } = ports(false, 'p');
    mountOwnProfile(d.root, ctx, () => {}).open();
    expect(refresh).not.toHaveBeenCalled();
  });
  it('another local profile than the board profile sends no leaderboard read', () => {
    const d = dom(), { ctx, refresh } = ports(true, 'q');
    mountOwnProfile(d.root, ctx, () => {}).open();
    expect(refresh).not.toHaveBeenCalled();
  });
  it('the signed-in board profile refreshes its rank and rating on open', () => {
    const d = dom(), { ctx, refresh } = ports(true, 'p');
    mountOwnProfile(d.root, ctx, () => {}).open();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('Edit and the X lead to the editor and to the opener; there is no Statistics button', () => {
    const d = dom(), { ctx } = ports(true, 'p'), back = vi.fn();
    mountOwnProfile(d.root, ctx, back).open();
    d.get('me-edit').click();
    expect(ctx.actions.showProfile).toHaveBeenCalledExactlyOnceWith('card');
    expect(d.html()).not.toContain('me-stats');
    d.get('me-back').click();
    expect(back).toHaveBeenCalledExactlyOnceWith('menu');
  });
  it('over a paused match it has no tabs (#3085), no way out of the match, and closes to the pause list once', () => {
    const d = dom(), { ctx } = ports(true, 'p'), back = vi.fn();
    const screen = mountOwnProfile(d.root, ctx, back);
    screen.open('pause');
    expect(screen.from()).toBe('pause');
    expect(d.html()).not.toContain('tab-head');
    expect(d.get('me-actions').hidden).toBe(true);
    d.get('me-back').click();
    expect(back).toHaveBeenCalledExactlyOnceWith('pause');
    expect(screen.from()).toBe('menu');
  });
  it('from the menu it has no tabs, and leaving it forgets the pause', () => {
    const d = dom(), { ctx } = ports(true, 'p');
    const screen = mountOwnProfile(d.root, ctx, () => {});
    screen.open('pause'); screen.leave();
    expect(screen.from()).toBe('menu');
    screen.open();
    expect(d.get('me-actions').hidden).toBe(false);
  });
  it('offers the public profile for the profile the account shows and opens it by its public id', () => {
    const d = dom(), { ctx } = ports(true, 'p');
    mountOwnProfile(d.root, ctx, () => {}).open();
    expect(d.get('me-public').hidden).toBe(false);
    d.get('me-public').click();
    expect(ctx.actions.openPlayer).toHaveBeenCalledExactlyOnceWith('public-p');
  });
  it('Share sends the link of the public profile', () => {
    const d = dom(), { ctx } = ports(true, 'p');
    mountOwnProfile(d.root, ctx, () => {}).open();
    expect(d.get('me-share').hidden).toBe(false);
    d.get('me-share').click();
    expect(shareProfile).toHaveBeenCalledExactlyOnceWith('public-p');
  });
  it('offers no Share for a private profile, whose page nobody can open', () => {
    const d = dom(), { ctx } = ports(true, 'p');
    Object.assign(ctx.cloud!.board, { view: () => ({ status: 'ready', boardProfileId: 'p', visibility: 'private' }) });
    mountOwnProfile(d.root, ctx, () => {}).open();
    expect(d.get('me-share').hidden).toBe(true);
    expect(d.get('me-public').hidden).toBe(false);
  });
  it.each([
    ['guest', false, 'p', {}],
    ['another local profile', true, 'q', {}],
    ['no cloud ports', true, 'p', { noCloud: true }],
  ] as const)('hides the public profile for %s and ignores activation', (_name, signedIn, boardProfileId, options) => {
    const d = dom(), { ctx } = ports(signedIn, boardProfileId, options);
    mountOwnProfile(d.root, ctx, () => {}).open();
    expect(d.get('me-public').hidden).toBe(true);
    d.get('me-public').click();
    expect(ctx.actions.openPlayer).not.toHaveBeenCalled();
  });
  it('rejects a stale click after sign-out and hides the action on render', () => {
    const d = dom(), { ctx } = ports(true, 'p');
    const screen = mountOwnProfile(d.root, ctx, () => {});
    screen.open();
    expect(d.get('me-public').hidden).toBe(false);
    Object.assign(ctx.cloud!.account.view, { session: null });
    d.get('me-public').click();
    expect(ctx.actions.openPlayer).not.toHaveBeenCalled();
    screen.render();
    expect(d.get('me-public').hidden).toBe(true);
  });
});
