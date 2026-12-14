import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { UiContext } from '../../../src/ui/context';
import { newProfileStats } from '../../../src/profile/model';
import { mountOwnProfile, type OwnProfilePorts } from '../../../src/ui/screens/own-profile';
import { stubDocument } from './fake-dom';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/components/profile-card', () => ({ ownCardModel: vi.fn(() => ({})), profileCard: vi.fn(() => '<section></section>') }));
vi.mock('../../../src/render/skins/item-image', () => ({ drawProfileWobble: vi.fn(() => Promise.resolve()) }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A DOM double that keeps every element's click listeners, so a test can press a button. */
function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  function node() {
    const listeners: (() => void)[] = [];
    return { hidden: true, textContent: '', innerHTML: '', style: { display: '' }, title: '', dataset: {} as Record<string, string>, listeners,
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, setAttribute() {}, getAttribute: () => null, removeAttribute() {},
      appendChild() {}, remove() {}, addEventListener: (type: string, fn: () => void) => { if (type === 'click') listeners.push(fn); }, focus() {}, contains: () => false, closest: () => null,
      querySelectorAll: () => [], querySelector: () => node(), insertAdjacentHTML: (_p: string, h: string) => { for (const m of h.matchAll(/id="([^"]+)"/g)) get(m[1]); },
      click() { for (const fn of listeners) fn(); } };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  stubDocument({ createElement: node, getElementById: get, querySelector: () => null, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('MutationObserver', class { observe() {} });
  return { get, root: node() as unknown as HTMLElement };
}

describe('home profile pill (#2325 T4)', () => {
  it('pill opens the own profile card', () => {
    const d = dom();
    const actions = { showOwnProfile: vi.fn(), showProfile: vi.fn(), showSettings: vi.fn() };
    const ctx = {
      admin: undefined, router: { show: vi.fn() }, session: { profile: { id: 'p', inventory: [] }, newsRead: [], stats: { p: newProfileStats() }, purist: false },
      account: { ready: true, view: { enabled: false, session: null }, open: vi.fn() },
      query: { phase: 'menu', menuMode: 'start', features: { inventory: true, replays: true, achievements: true, progression: true, accountNudges: false } },
      actions, deviceEnv: () => ({ coarseOnly: false, shortSide: 1200, gamepads: 0 }),
    } as unknown as UiContext;
    mountMainMenu(d.root, ctx).render();
    d.get('m-profile1').click();
    expect(actions.showOwnProfile).toHaveBeenCalledTimes(1);
    expect(actions.showProfile).not.toHaveBeenCalled();
  });
});

describe('own profile card leaderboard read (#2325 T4)', () => {
  const ports = (signedIn: boolean, boardProfileId: string | null, options: { purist?: boolean; accountOff?: boolean; noReferral?: boolean } = {}) => {
    const refresh = vi.fn(() => Promise.resolve());
    const ctx = {
      router: { show: vi.fn() }, home: { to: vi.fn() },
      session: { profile: { id: 'p', name: 'Ada', skin: { id: 'blob', parts: [] }, color: 'orange', ball: 'beach' }, stats: { p: newProfileStats() } },
      query: { features: { progression: !options.purist } }, actions: { showProfile: vi.fn(), showStats: vi.fn() },
      account: { view: { enabled: !options.accountOff, session: signedIn ? { email: 'a@b.c' } : null } },
      referrals: options.noReferral ? undefined : { view: () => ({ status: 'loading', reply: null }), refresh: async () => {} },
      board: { view: () => ({ status: 'ready', boardProfileId, visibility: 'public' }), publicIdOf: () => null },
      leaderboard: { view: () => ({ status: 'idle', reply: null }), refresh },
    } as unknown as OwnProfilePorts;
    return { ctx, refresh };
  };
  it('a guest opening the card sends no leaderboard read', () => {
    const d = dom(), { ctx, refresh } = ports(false, 'p');
    mountOwnProfile(d.root, ctx).open();
    expect(refresh).not.toHaveBeenCalled();
  });
  it('another local profile than the board profile sends no leaderboard read', () => {
    const d = dom(), { ctx, refresh } = ports(true, 'q');
    mountOwnProfile(d.root, ctx).open();
    expect(refresh).not.toHaveBeenCalled();
  });
  it('the signed-in board profile refreshes its rank and rating on open', () => {
    const d = dom(), { ctx, refresh } = ports(true, 'p');
    mountOwnProfile(d.root, ctx).open();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('offers signed-in players Invite friends and requests the invite tab with the card as opener', () => {
    const d = dom(), { ctx } = ports(true, 'p');
    mountOwnProfile(d.root, ctx).open();
    expect(d.get('me-invite').hidden).toBe(false);
    d.get('me-invite').click();
    expect(ctx.actions.showProfile).toHaveBeenCalledWith('card', 'invite');
  });
  it.each([
    ['guest', false, {}],
    ['Purist', true, { purist: true }],
    ['account service off', true, { accountOff: true }],
    ['referral service absent', true, { noReferral: true }],
  ] as const)('hides Invite friends for %s and ignores activation', (_name, signedIn, options) => {
    const d = dom(), { ctx } = ports(signedIn, 'p', options);
    mountOwnProfile(d.root, ctx).open();
    expect(d.get('me-invite').hidden).toBe(true);
    d.get('me-invite').click();
    expect(ctx.actions.showProfile).not.toHaveBeenCalled();
  });
  it('rejects a stale invite click after sign-out and hides the action on render', () => {
    const d = dom(), { ctx } = ports(true, 'p');
    const screen = mountOwnProfile(d.root, ctx);
    screen.open();
    expect(d.get('me-invite').hidden).toBe(false);
    Object.assign(ctx.account!.view, { session: null });
    d.get('me-invite').click();
    expect(ctx.actions.showProfile).not.toHaveBeenCalled();
    screen.render();
    expect(d.get('me-invite').hidden).toBe(true);
  });
});
