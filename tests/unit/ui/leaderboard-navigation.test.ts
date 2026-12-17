import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountLeaderboard, type LeaderboardPorts } from '../../../src/ui/screens/leaderboard';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/chips', () => ({ chips() {}, renderChipLabel() {} }));
vi.mock('../../../src/ui/components/toggle-switch', () => ({ toggleSwitch() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

function leaderboard(enabled: boolean | null) {
  const dom = fakeDom({ hidden: true, document: { hidden: false } });
  const show = vi.fn((id: string) => { dom.get(id).hidden = false; });
  const open = vi.fn(), back = vi.fn();
  const ctx = {
    router: { show },
    cloud: { leaderboard: { view: () => ({ status: 'signin', reply: null }), refresh: vi.fn(async () => {}), open, close: vi.fn(), scope: () => 'global', select: vi.fn() },
      ...(enabled === null ? {} : { account: { view: { enabled } } }) },
  } as unknown as LeaderboardPorts;
  const handle = mountLeaderboard(dom.root, ctx, back);
  return { ...dom, handle, show, open, back };
}

describe('leaderboard opener (#1388)', () => {
  it.each(['profile', 'menu', 'direct'] as const)('remembers %s as opener and hands it to Back', from => {
    const s = leaderboard(true);
    s.handle.show(from);
    expect(s.show).toHaveBeenCalledWith('m-leaderboard');
    expect(s.open).toHaveBeenCalled();
    expect(s.handle.from()).toBe(from);
    s.get('lb-back').fire('click');
    expect(s.back).toHaveBeenCalledExactlyOnceWith(from);
  });
  it('reads the board again on every open, so a settled match shows on the next visit', () => {
    const s = leaderboard(true);
    s.handle.show('menu');
    s.handle.show('profile');
    expect(s.open).toHaveBeenCalledTimes(2);
  });
  it('defaults to a direct opening', () => {
    const s = leaderboard(true);
    s.handle.show();
    expect(s.handle.from()).toBe('direct');
  });
  it.each([false, null])('opens with the sign-in hint while the account service is off (enabled: %s)', enabled => {
    const s = leaderboard(enabled);
    s.handle.show('menu');
    expect(s.show).toHaveBeenCalledWith('m-leaderboard');
    expect(s.handle.from()).toBe('menu');
  });
});
