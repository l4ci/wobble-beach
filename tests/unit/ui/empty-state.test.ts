import { describe, expect, it } from 'vitest';
import { emptyState } from '../../../src/ui/components/empty-state';
import { friendsBody } from '../../../src/ui/screens/friends';
import { leaderboardBody } from '../../../src/ui/screens/leaderboard';
import { referralBody } from '../../../src/ui/screens/referral';
import { t } from '../../../src/i18n';

describe('2614 empty state', () => {
  it('draws a decorative icon above the escaped text, then the action', () => {
    const html = emptyState({ icon: 'achievement:trophy', text: 'A <b>', textClass: 'x-status', live: true, className: 'x', action: '<button>Go</button>' });
    expect(html).toMatch(/^<div class="empty-state x"><span class="empty-icon" aria-hidden="true"><svg/);
    expect(html).toContain('<p class="x-status" role="status" aria-live="polite">A &lt;b&gt;</p><button>Go</button></div>');
  });
  it('without live the text line is no status region', () => {
    expect(emptyState({ icon: 'mark:person', text: 'x', textClass: 'y' })).toContain('<p class="y">x</p>');
  });
  it('the signed-out friends list, its empty tabs, the empty board and the empty invite list use it', () => {
    const off = friendsBody({ status: 'off', reply: null, pending: [] }, 'friends');
    expect(off).toContain('class="empty-state fr-pitch"');
    expect(off).toContain('id="fr-signin"');
    const reply = { friends: [], incoming: [], outgoing: [] };
    for (const tab of ['friends', 'requests'] as const) expect(friendsBody({ status: 'ready', reply, pending: [] } as never, tab)).toContain('class="empty-state"');
    expect(leaderboardBody({ status: 'off', reply: null } as never)).toContain(`<p class="lb-status" role="status" aria-live="polite">${t('screens.leaderboard.signin')}</p>`);
    expect(leaderboardBody({ status: 'off', reply: null } as never)).toContain('class="empty-state lb-msg"');
    expect(referralBody({ status: 'ready', reply: { rows: [] } } as never)).toContain('<div class="empty-state">');
  });
});
