import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountLeaderboard, type LeaderboardPorts } from '../../../src/ui/screens/leaderboard';
import { playScreen, SIGNED_IN } from './play-screen-dom';
import { stubDocument } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/chips', () => ({ chips() {}, renderChipLabel() {} }));
vi.mock('../../../src/ui/components/toggle-switch', () => ({ toggleSwitch() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

/** A minimal fake DOM: every id resolves to one recorded node; listeners are kept so a test can fire them. */
function fakeDom() {
  function node() {
    const listeners = new Map<string, (event: unknown) => void>();
    return { hidden: true, disabled: false, textContent: '', innerHTML: '', value: '', parentElement: { hidden: false },
      style: {}, classList: { toggle() {}, contains: () => false },
      addEventListener: (event: string, fn: (event: unknown) => void) => listeners.set(event, fn),
      fire: (event: string) => listeners.get(event)?.({ target: {} }),
      querySelectorAll: () => [], querySelector: () => null, insertAdjacentHTML() {}, append() {}, setAttribute() {}, removeAttribute() {}, replaceChildren() {}, focus() {},
    };
  }
  const nodes = new Map<string, ReturnType<typeof node>>();
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; };
  stubDocument({ getElementById: get, createElement: node, querySelectorAll: () => [], activeElement: null, hidden: false, addEventListener() {} });
  return { get, root: node() as unknown as HTMLElement };
}

function leaderboard(enabled: boolean | null) {
  const dom = fakeDom();
  const show = vi.fn((id: string) => { dom.get(id).hidden = false; });
  const open = vi.fn(), back = vi.fn();
  const ctx = {
    router: { show }, leaderboard: { view: () => ({ status: 'signin', reply: null }), refresh: vi.fn(async () => {}), open, close: vi.fn(), scope: () => 'global', select: vi.fn() },
    ...(enabled === null ? {} : { account: { view: { enabled } } }),
  } as unknown as LeaderboardPorts;
  const handle = mountLeaderboard(dom.root, ctx, back);
  return { ...dom, handle, show, open, back };
}

describe('leaderboard opener (#1388)', () => {
  it.each(['profile', 'play', 'direct'] as const)('remembers %s as opener and hands it to Back', from => {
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
    s.handle.show('play');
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
    s.handle.show('play');
    expect(s.show).toHaveBeenCalledWith('m-leaderboard');
    expect(s.handle.from()).toBe('play');
  });
});

describe('leaderboard link on the Online card (#1426)', () => {
  it('opens the leaderboard with the play screen as opener; Back to the play screen lands on #oc-leaderboard', () => {
    const t = playScreen(SIGNED_IN);
    t.$('oc-leaderboard').click();
    expect(t.openLeaderboard).toHaveBeenCalledExactlyOnceWith('play');
    t.popTo('m-sub');
    expect(t.doc.activeElement?.id, "expected '#oc-leaderboard' to be the active element").toBe('oc-leaderboard');
  });
});
