import { describe, expect, it } from 'vitest';
import { emptyFigure, emptyKey, emptyState } from '../../../src/ui/components/empty-state';
import { statsOverviewHtml } from '../../../src/ui/components/stats-overview';
import { ownSetsHtml } from '../../../src/ui/own-sets';
import { friendsBody } from '../../../src/ui/screens/friends';
import { leaderboardBody } from '../../../src/ui/screens/leaderboard';
import { referralBody } from '../../../src/ui/screens/referral';
import { replayList } from '../../../src/ui/screens/replays';
import { t } from '../../../src/i18n';

const scene = (name: string): string => `data-frame="scene" data-sky="online" data-motif="${name}"`;

describe('3253 empty state', () => {
  it('draws the scene, the escaped title and text, then the next step', () => {
    const html = emptyState({ scene: 'chest', title: 'T <i>', text: 'A <b>', textClass: 'x-status', live: true, className: 'x', action: '<button>Go</button>' });
    expect(html).toMatch(/^<div class="empty-state x"><div class="beach empty-scene"><canvas class="beach-back"/);
    expect(html).toContain(scene('chest'));
    expect(html).toContain('<h3 class="empty-title">T &lt;i&gt;</h3><p class="x-status" role="status" aria-live="polite">A &lt;b&gt;</p><div class="empty-action"><button>Go</button></div></div>');
  });
  it('without live and action: no status region, no footer', () => {
    const html = emptyState({ scene: 'cup', title: 'x', text: 'y', textClass: 'z' });
    expect(html).toContain('<p class="z">y</p></div>');
    expect(html).not.toContain('empty-action');
  });
  it('the wobble is the own one, without a profile the default look', () => {
    expect(emptyFigure({ skin: { id: 'a', parts: [] }, color: 'Blau' } as never, false)).toMatchObject({ skin: { id: 'a' }, colorEffects: false });
    expect(emptyFigure(null, true)).toMatchObject({ face: 'neutral', colorEffects: true });
  });
  it('every empty list of the friends screen has a title and a next step', () => {
    const off = friendsBody({ status: 'off', reply: null, pending: [] }, 'friends');
    expect(off).toContain('class="empty-state fr-pitch"');
    expect(off).toContain(scene('chest'));
    expect(off).toContain('id="fr-signin"');
    const view = { status: 'ready', reply: { friends: [], incoming: [], outgoing: [] }, pending: [] } as never;
    expect(friendsBody(view, 'friends')).toContain('id="fr-find-open"');
    expect(friendsBody(view, 'friends', null, undefined, false, true)).toContain('id="fr-invite-open"');
    expect(friendsBody(view, 'requests')).toContain(scene('mailbox'));
    expect(friendsBody(view, 'requests')).toContain('id="fr-find-open"');
  });
  it('board, invited players, replays, statistics and own sets use it', () => {
    const off = leaderboardBody({ status: 'off', reply: null } as never);
    expect(off).toContain(`<p class="lb-status" role="status" aria-live="polite">${t('screens.leaderboard.signin')}</p>`);
    expect(off).toContain('class="empty-state lb-msg"');
    expect(referralBody({ status: 'ready', reply: { rows: [] } } as never)).toContain(scene('bottle'));
    expect(replayList([])).toContain('id="rp-play"');
    const none = { matches: 0, wins: 0, losses: 0, botWins: [0, 0, 0], tournaments: 0, tournamentWins: 0, points: 0, pointsAgainst: 0, smashes: 0, longestRally: 0, touches: 0, playSeconds: 0, bestStreak: 0, streak: 0 } as never;
    expect(statsOverviewHtml(none, true)).toContain('id="st-play"');
    expect(statsOverviewHtml(none, false)).not.toContain('id="st-play"');
    expect(ownSetsHtml('signed-out', {} as never, null)).toContain(scene('chest'));
  });
});

describe('3253 the key of an empty state', () => {
  const p = { skin: { id: 'default' }, color: 'Blau' } as Parameters<typeof emptyKey>[1];
  const empty = emptyState({ scene: 'podium', title: 'x', text: 'y', textClass: 'z' });
  it('a new outfit changes the key of an empty state, not of other markup', () => {
    const other = { ...p!, color: 'Orange' as const };
    expect(emptyKey(empty, p, true)).not.toBe(emptyKey(empty, other, true));
    expect(emptyKey('<ol></ol>', p, true)).toBe('<ol></ol>');
  });
});
