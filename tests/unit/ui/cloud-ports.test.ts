import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountLeaderboard, type LeaderboardPorts } from '../../../src/ui/screens/leaderboard';
import { mountAdmin, type AdminPorts } from '../../../src/ui/screens/admin';
import { inviteOffered, type InviteGatePorts } from '../../../src/ui/screens/referral';
import { t } from '../../../src/i18n';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/chips', () => ({ chips() {}, renderChipLabel() {} }));
vi.mock('../../../src/ui/components/toggle-switch', () => ({ toggleSwitch() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

// #2227: the account-bound ports sit in one nullable `cloud` object; a screen guards once.
describe('2227 cloud ports absent: no account service', () => {
  it('the leaderboard opens and shows the sign-in hint', () => {
    const dom = fakeDom({ hidden: true, document: { hidden: false } });
    const show = vi.fn((id: string) => { dom.get(id).hidden = false; });
    const handle = mountLeaderboard(dom.root, { router: { show, onShown: () => {} }, session: { profile: null, profiles: [] }, query: { features: { skins: true }, phase: 'menu' }, cloud: null } as unknown as LeaderboardPorts, vi.fn());
    handle.show('menu');
    expect(show).toHaveBeenCalledWith('m-leaderboard');
    expect(handle.from()).toBe('menu');
    expect(dom.get('lb-body').innerHTML).toContain(t('screens.leaderboard.signin'));
  });

  it('the admin screen renders as denied and loads nothing', () => {
    const dom = fakeDom({ hidden: true, document: { hidden: false } });
    const handle = mountAdmin(dom.root, { router: { show: vi.fn() }, cloud: null } as unknown as AdminPorts, () => {});
    handle.render();
    expect(dom.get('admin-status').textContent).toBe(t('admin.denied'));
    expect(dom.get('admin-figures').innerHTML).toBe('');
  });

  it('"Invite friends" is not offered', () => {
    const ports = { cloud: null, session: { profile: { id: 'p' } }, query: { features: { progression: true } } } as unknown as InviteGatePorts;
    expect(inviteOffered(ports)).toBe(false);
  });
});

describe('2227 cloud ports present: an account service exists', () => {
  const ports = (session: object | null): InviteGatePorts => ({
    cloud: { referrals: { view: () => ({ status: 'ready', reply: null }), refresh: async () => {}, freshen: async () => {} }, account: { view: { enabled: true, session } } },
    session: { profile: { id: 'p' } }, query: { features: { progression: true } },
  } as unknown as InviteGatePorts);

  it('"Invite friends" is offered to a signed-in player with a profile', () => {
    expect(inviteOffered(ports({ accountId: 'a' }))).toBe(true);
  });

  it('"Invite friends" is not offered to a guest', () => {
    expect(inviteOffered(ports(null))).toBe(false);
  });
});
