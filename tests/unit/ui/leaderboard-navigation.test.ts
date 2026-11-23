import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountLeaderboard, type LeaderboardPorts } from '../../../src/ui/screens/leaderboard';
import { mountOnlineLobby, type OnlineLobbyPorts } from '../../../src/ui/screens/online-lobby';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/chips', () => ({ chips() {}, renderChipLabel() {} }));
vi.mock('../../../src/ui/components/toggle-switch', () => ({ toggleSwitch() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

/** A minimal fake DOM: every id resolves to one recorded node; listeners are kept so a test can fire them. */
function fakeDom() {
  function node() {
    const listeners = new Map<string, (event: unknown) => void>();
    return { hidden: true, disabled: false, textContent: '', innerHTML: '', value: '', parentElement: { hidden: false },
      style: {}, classList: { toggle() {}, contains: () => false },
      addEventListener: (event: string, fn: (event: unknown) => void) => listeners.set(event, fn),
      fire: (event: string) => listeners.get(event)?.({ target: {} }),
      querySelectorAll: () => [], querySelector: () => null, insertAdjacentHTML() {}, setAttribute() {}, replaceChildren() {}, focus() {},
    };
  }
  const nodes = new Map<string, ReturnType<typeof node>>();
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; };
  vi.stubGlobal('document', { getElementById: get, querySelectorAll: () => [], activeElement: null, hidden: false, addEventListener() {} });
  return { get, root: node() as unknown as HTMLElement };
}

function leaderboard(enabled: boolean | null) {
  const dom = fakeDom();
  const show = vi.fn((id: string) => { dom.get(id).hidden = false; });
  const refresh = vi.fn(async () => {}), back = vi.fn();
  const ctx = {
    router: { show }, leaderboard: { view: () => ({ status: 'signin', reply: null }), refresh },
    ...(enabled === null ? {} : { account: { view: { enabled } } }),
  } as unknown as LeaderboardPorts;
  const handle = mountLeaderboard(dom.root, ctx, back);
  return { ...dom, handle, show, refresh, back };
}

describe('leaderboard opener (#1388)', () => {
  it.each(['profile', 'lobby', 'direct'] as const)('remembers %s as opener and hands it to Back', from => {
    const s = leaderboard(true);
    s.handle.show(from);
    expect(s.show).toHaveBeenCalledWith('m-leaderboard');
    expect(s.refresh).toHaveBeenCalled();
    expect(s.handle.from()).toBe(from);
    s.get('lb-back').fire('click');
    expect(s.back).toHaveBeenCalledExactlyOnceWith(from);
  });
  it('reads the board again on every open, so a settled match shows on the next visit', () => {
    const s = leaderboard(true);
    s.handle.show('lobby');
    s.handle.show('profile');
    expect(s.refresh).toHaveBeenCalledTimes(2);
  });
  it('defaults to a direct opening', () => {
    const s = leaderboard(true);
    s.handle.show();
    expect(s.handle.from()).toBe('direct');
  });
  it.each([false, null])('opens with the sign-in hint while the account service is off (enabled: %s)', enabled => {
    const s = leaderboard(enabled);
    s.handle.show('lobby');
    expect(s.show).toHaveBeenCalledWith('m-leaderboard');
    expect(s.handle.from()).toBe('lobby');
  });
});

describe('lobby leaderboard button (#1388)', () => {
  function lobby(enabled: boolean | null) {
    const dom = fakeDom();
    const openLeaderboard = vi.fn();
    const ctx = {
      router: { show: vi.fn() }, screens: { onlineStatus: { render() {} } },
      actions: { online: {}, openLeaderboard },
      ...(enabled === null ? {} : { account: { view: { enabled } } }),
    } as unknown as OnlineLobbyPorts;
    dom.get('ol-leaderboard').hidden = false;
    const handle = mountOnlineLobby(dom.root, ctx);
    handle.render();
    return { ...dom, openLeaderboard };
  }
  // Same rule as the Ranked play button beside it, which shows without the account API too (orchestrator relay round 24).
  it.each([true, false, null])('is shown and opens the leaderboard with the lobby as opener (account enabled: %s)', enabled => {
    const s = lobby(enabled);
    expect(s.get('ol-leaderboard').hidden).toBe(false);
    s.get('ol-leaderboard').fire('click');
    expect(s.openLeaderboard).toHaveBeenCalledExactlyOnceWith('lobby');
  });
});
