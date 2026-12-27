import { describe, expect, it } from 'vitest';
import type { BoardView } from '../../../src/ui/contracts/board';
import type { AccountView } from '../../../src/ui/contracts/account';
import { ownHeroHtml, ownPublicId } from '../../../src/ui/screens/own-profile';
import { statsTabFor } from '../../../src/ui/screens/stats';
import { entryLink, profileLink } from '../../../src/ui/entry-link';
import { thresholdFor } from '../../../src/profile/level';
import { setLang, t } from '../../../src/i18n';

const PUBLIC_ID = 'Pq3xV9sLm2Rt8Kd4Hw6Ny1';

describe('2888 ownHeroHtml', () => {
  const p = { name: 'Malik <b>', country: 'DE' };
  it('1240 XP: escaped name, level, bar 48.6 % and the XP left (#73 AC-2)', () => {
    const html = ownHeroHtml(p, 1240, []);
    expect(html).toContain('Malik &lt;b&gt;');
    expect(html).toContain(`<span class="me-tag">${t('screens.profile.level', { level: 4 })}</span>`);
    expect(html).toContain('width:48.6%');
    expect(html).toContain(t('screens.ownProfile.xpLeft', { n: 360, next: 5 }));
  });
  it('a level that just started has an empty bar', () => {
    const html = ownHeroHtml(p, thresholdFor(7), []);
    expect(html).toContain(t('screens.profile.level', { level: 7 }));
    expect(html).toContain('width:0%');
  });
  it('shows the rank only when there is one, an inactive standing with its reason as the title', () => {
    expect(ownHeroHtml(p, 1240, [])).not.toContain('me-rank');
    expect(ownHeroHtml(p, 1240, [{ mode: null, rank: 12 }])).toContain(`<span class="me-tag me-rank">${t('screens.profile.rank', { rank: 12 })}</span>`);
    expect(ownHeroHtml(p, 1240, [{ mode: null, rank: { idleDays: 30 } }]))
      .toContain(`<span class="me-tag me-rank" title="${t('screens.leaderboard.meInactive', { days: 30 })}">${t('screens.profile.rankInactive')}</span>`);
  });
  it('2926 shows one label per rank, each with its mode; an inactive mode says so', () => {
    const html = ownHeroHtml(p, 1240, [{ mode: 'classic', rank: { idleDays: 30 } }, { mode: 'turbo', rank: 5 }]);
    expect([...html.matchAll(/class="me-tag me-rank"[^>]*>([^<]*)</g)].map(m => m[1])).toEqual([t('screens.profile.inactiveIn', { mode: 'Classic' }), 'Turbo #5']);
  });
  it('Purist leaves out level, rank and XP but keeps the name', () => {
    const html = ownHeroHtml(p, null, [{ mode: null, rank: 12 }]);
    expect(html).toContain('me-name');
    expect(html).not.toMatch(/me-tag|me-rank|me-xp/);
  });
});

describe('2888 ownPublicId', () => {
  const cloud = (signedIn: boolean, over: Partial<BoardView> = {}, id: string | null = PUBLIC_ID) => {
    const view: BoardView = { status: 'ready', visibility: 'public', boardProfileId: 'p1', saving: false, countryChangeAt: null, ...over };
    const account: AccountView = { enabled: true, session: signedIn ? { accountId: 'a', isAdmin: false, csrfToken: 'c' } : null, status: 'idle', pendingConfirmation: false, busy: false };
    return { account: { view: account }, board: { view: () => view, publicIdOf: (pid: string) => (pid === view.boardProfileId ? id : null) } };
  };
  it.each(['public', 'friends', 'private'] as const)('the profile the account shows has its public id while it is %s: the page itself says who sees it', visibility => {
    expect(ownPublicId(cloud(true, { visibility }), 'p1')).toBe(PUBLIC_ID);
  });
  it('a guest has no public page', () => {
    expect(ownPublicId(cloud(false), 'p1')).toBeNull();
  });
  it('another profile, a board that is off, no known public id, no profile or no account service offers nothing', () => {
    expect(ownPublicId(cloud(true), 'p2')).toBeNull();
    expect(ownPublicId(cloud(true, { status: 'off' }), 'p1')).toBeNull();
    expect(ownPublicId(cloud(true, {}, null), 'p1')).toBeNull();
    expect(ownPublicId(cloud(true), undefined)).toBeNull();
    expect(ownPublicId(null, 'p1')).toBeNull();
  });
});

describe('2325 T4 statsTabFor', () => {
  it('the own card shows statistics only; the menu and the pause list show the pane asked for', () => {
    expect(statsTabFor('menu', 'stats')).toBe('stats');   // a direct address shows its own pane
    expect(statsTabFor('card', 'ach')).toBe('stats');
    expect(statsTabFor('pause', 'stats')).toBe('stats');
    expect(statsTabFor('pause', 'ach')).toBe('ach');
  });
});

describe('2325 T4 profileLink', () => {
  it('a language entry links in the current language, a custom mount keeps its path', () => {
    setLang('de');
    const loc = { origin: 'https://wobble-beach.gg', pathname: '/en/' };
    expect(profileLink(loc, PUBLIC_ID)).toBe('https://wobble-beach.gg/de/#/p/Pq3xV9sLm2Rt8Kd4Hw6Ny1');
    expect(entryLink({ ...loc, pathname: '/' })).toBe('https://wobble-beach.gg/de/');
    expect(entryLink({ ...loc, pathname: '/dist/index.html' })).toBe('https://wobble-beach.gg/dist/index.html');
    setLang('en');
  });
});
