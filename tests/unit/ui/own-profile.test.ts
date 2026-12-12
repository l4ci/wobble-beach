import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { UiContext } from '../../../src/ui/context';
import { newProfileStats } from '../../../src/profile/model';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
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
  vi.stubGlobal('document', { createElement: node, getElementById: get, querySelector: () => null, addEventListener() {}, removeEventListener() {} });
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
