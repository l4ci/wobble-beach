import { describe, expect, it } from 'vitest';
import { leaderboardBody, leaderboardHelp, leaderboardRow, leaderboardScopeTabs } from '../../../src/ui/screens/leaderboard';
import type { LeaderboardView } from '../../../src/ui/contracts/leaderboard';
import type { LeaderboardMe, LeaderboardRow } from '@wobble/shared/protocol';
import { t } from '../../../src/i18n';

const row = (rank: number, name: string, extra: Partial<LeaderboardRow> = {}): LeaderboardRow =>
  ({ rank, name, country: 'DE', rating: 1600 - rank, games: 30, provisional: false, you: false, ...extra });
const top = [row(1, 'Ada'), row(2, 'Bo', { you: true }), row(3, 'Cy', { provisional: true })];
/** The same top when the own account is not part of it (the server marks `you` only on the own row). */
const others = top.map(r => ({ ...r, you: false }));
const ready = (me: LeaderboardMe, rows: LeaderboardRow[] = top): LeaderboardView => ({ status: 'ready', reply: { top: rows, me, asOf: 1000, activeDays: 30, regional: [] } });

const messages: Record<string, string> = {
  off: t('screens.leaderboard.signin'),
  guest: t('screens.leaderboard.meGuest'),
  loading: t('screens.leaderboard.loading'),
  error: t('screens.leaderboard.error'),
  empty: t('screens.leaderboard.empty'),
  hidden: t('screens.leaderboard.meHidden', { rating: 1234 }),
  noEntry: t('screens.leaderboard.meNoEntry', { rating: 1100 }),
  unrated: t('screens.leaderboard.meUnrated'),
  inactive: t('screens.leaderboard.meInactive', { days: 30 }),
};

describe('leaderboard screen body (#1334 AC-2)', () => {
  // Each state renders its own message and none of the other states' messages.
  const rendered: Record<string, () => string> = {
    off: () => leaderboardBody({ status: 'off', reply: null }),
    guest: () => leaderboardBody(ready({ state: 'guest' }, others)),
    loading: () => leaderboardBody({ status: 'loading', reply: null }),
    error: () => leaderboardBody({ status: 'error', reply: null }),
    empty: () => leaderboardBody(ready({ state: 'listed', row: row(1, 'X') }, [])),
    hidden: () => leaderboardBody(ready({ state: 'hidden', rating: 1234, games: 12, provisional: false }, others)),
    noEntry: () => leaderboardBody(ready({ state: 'no-entry', rating: 1100, games: 12, provisional: false }, others)),
    unrated: () => leaderboardBody(ready({ state: 'unrated' }, others)),
    inactive: () => leaderboardBody(ready({ state: 'inactive', rating: 1100, games: 12, provisional: false, hidden: false }, others)),
  };
  it.each(Object.keys(rendered))('the %s state renders its message and no other', state => {
    const html = rendered[state]();
    expect(html).toContain(messages[state]);
    for (const [other, text] of Object.entries(messages)) if (other !== state) expect(html, `${state} shows the ${other} message`).not.toContain(text);
  });
  it('off (no account server) keeps the sign-in hint and no list', () => {
    const html = leaderboardBody({ status: 'off', reply: null });
    expect(html).toContain(messages.off);
    expect(html).not.toContain('lb-row');
  });
  it('#2322 a guest sees the list and, in place of the own line, the invitation with a Sign in button', () => {
    const html = leaderboardBody(ready({ state: 'guest' }, others));
    expect(html).toContain('<ol class="lb-list"');
    expect(html).not.toContain('aria-current');
    expect(html).toMatch(new RegExp(`<p class="lb-me">${messages.guest}</p><button class="btn" id="lb-signin" type="button">${t('screens.leaderboard.signIn')}</button>`));
  });
  it('#2322 a guest on an empty board still gets the invitation', () => {
    const html = leaderboardBody(ready({ state: 'guest' }, []));
    expect(html).toContain(messages.empty);
    expect(html).toContain('id="lb-signin"');
  });
  it('loading shows the loading message', () => {
    expect(leaderboardBody({ status: 'loading', reply: null })).toContain(messages.loading);
  });
  it('error shows the message and a Retry button', () => {
    const html = leaderboardBody({ status: 'error', reply: null });
    expect(html).toContain(messages.error);
    expect(html).toContain('id="lb-retry"');
  });
  it('an empty board says so and still shows the own line', () => {
    const html = leaderboardBody(ready({ state: 'unrated' }, []));
    expect(html).toContain(messages.empty);
    expect(html).toContain(messages.unrated);
    expect(html).not.toContain('lb-row');
  });
});

describe('leaderboard list (#1334 AC-1)', () => {
  it('lists rank, flag, name and rating in tabular rows', () => {
    const html = leaderboardBody(ready({ state: 'listed', row: top[1] }));
    expect(html.match(/class="lb-row[ "]/g)).toHaveLength(3);
    for (const r of top) { expect(html).toContain(r.name); expect(html).toContain(String(r.rating)); }
    expect(html).toContain('lb-flag');
  });
  it('highlights the own row inside the top and adds no gap', () => {
    const html = leaderboardBody(ready({ state: 'listed', row: top[1] }));
    expect(html).toMatch(/<li class="lb-row you place-2"[^>]*>(?:(?!<\/li>).)*Bo/s);
    expect(html.match(/class="lb-row you[ "]/g)).toHaveLength(1);
    expect(html).not.toContain('lb-gap');
  });
  it('marks provisional ratings', () => {
    const html = leaderboardBody(ready({ state: 'listed', row: top[1] }));
    expect(html).toMatch(/<li class="lb-row[^"]*"[^>]*>(?:(?!<\/li>).)*Cy(?:(?!<\/li>).)*lb-prov/s);
    expect(html.match(/lb-prov/g)).toHaveLength(1);
  });
  it('shows an own row outside the top after a gap', () => {
    const me = row(140, 'Zed', { you: true, rating: 1012 });
    const html = leaderboardBody(ready({ state: 'listed', row: me }, others));
    const gap = html.indexOf('lb-gap'), own = html.indexOf('Zed');
    expect(gap).toBeGreaterThan(html.indexOf('Cy'));
    expect(own).toBeGreaterThan(gap);
    expect(html).toContain('140');
    expect(html).toMatch(/<li class="lb-row you"[^>]*>(?:(?!<\/li>).)*Zed/s);
  });
  it('hidden shows the rating', () => {
    const html = leaderboardBody(ready({ state: 'hidden', rating: 1234, games: 12, provisional: false }, others));
    expect(html).toContain(messages.hidden);
    expect(html).toContain('1234');
    expect(html).not.toContain('lb-row you');
  });
  it('no-entry shows the rating', () => {
    const html = leaderboardBody(ready({ state: 'no-entry', rating: 1100, games: 3, provisional: true }, others));
    expect(html).toContain(messages.noEntry);
    expect(html).toContain('1100');
  });
  it('unrated asks to play Ranked', () => {
    expect(leaderboardBody(ready({ state: 'unrated' }, others))).toContain(messages.unrated);
  });
  it('keeps tied server ranks in order', () => {
    const tied = [row(1, 'Ada'), row(2, 'Bo'), row(2, 'Cy'), row(4, 'Di')];
    const html = leaderboardBody(ready({ state: 'unrated' }, tied));
    expect([...html.matchAll(/<span class="lb-rank">(\d+)<\/span>/g)].map(m => m[1])).toEqual(['1', '2', '2', '4']);
  });
  // Medals (#2818) follow the rank, not the position: two players on rank 2 both get silver and rank 4 gets none.
  it('marks the places 1 to 3 for a medal, also with ties and on the own row', () => {
    const classes = (rows: LeaderboardRow[]): string[] => [...leaderboardBody(ready({ state: 'unrated' }, rows)).matchAll(/<li class="([^"]*)"/g)].map(m => m[1]!);
    expect(classes([row(1, 'Ada'), row(2, 'Bo', { you: true }), row(3, 'Cy'), row(4, 'Di'), row(12, 'Ed')]))
      .toEqual(['lb-row place-1', 'lb-row you place-2', 'lb-row place-3', 'lb-row', 'lb-row']);
    expect(classes([row(1, 'Ada'), row(2, 'Bo'), row(2, 'Cy'), row(4, 'Di')])).toEqual(['lb-row place-1', 'lb-row place-2', 'lb-row place-2', 'lb-row']);
  });
  // A second opening keeps the last board while it reads (#1414); a line above it would push the rows down and up again (#2818 AC-4).
  it('draws a kept board the same while it reloads', () => {
    const board = ready({ state: 'unrated' }, others);
    expect(leaderboardBody({ ...board, status: 'loading' })).toBe(leaderboardBody(board));
  });
  // The server decides (#1438): the mark follows `provisional`, whatever the game count says.
  it.each([['hidden', 'meHidden'], ['no-entry', 'meNoEntry']] as const)('%s marks the rating the server calls provisional', (state, text) => {
    const line = (games: number, provisional: boolean) =>
      leaderboardBody(ready({ state, rating: 1100, games, provisional }, others)).match(/<p class="lb-me">.*?<\/p>/s)?.[0] ?? '';
    expect(line(30, true)).toContain(t(`screens.leaderboard.${text}`, { rating: 1100 }));
    expect(line(30, true)).toContain('class="lb-prov"');
    expect(line(3, false)).not.toContain('lb-prov');
  });
  it('escapes names', () => {
    const html = leaderboardBody(ready({ state: 'unrated' }, [row(1, '<img src=x>')]));
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).not.toContain('<img src=x>');
  });
});

describe('inactive own line and the 30-day rule (#1699 AC-9, AC-11)', () => {
  it('says there is no rank, why, and how to return', () => {
    const html = leaderboardBody(ready({ state: 'inactive', rating: 1100, games: 3, provisional: true, hidden: false }, others));
    expect(html).toContain('Kein Rang');
    expect(html).toContain('30 Tagen');
    expect(html).toMatch(/Spiel[e]? ein Ranked-Match/);
    expect(html).not.toContain('lb-row you');
  });
  it('the rules tip names the activity rule with the window of the reply and the regional boards, not the visibility hint', () => {
    expect(leaderboardHelp(14)).toBe(`${t('screens.leaderboard.activeHint', { days: 14 })} ${t('screens.leaderboard.regionHint')}`);
    expect(leaderboardHelp(14)).not.toContain(t('screens.profile.visibilityHint'));
  });
});

describe('regional boards and scope tabs (#1699 S2)', () => {
  const regional = [
    { scope: 'continent' as const, region: 'EU', top: [row(1, 'Eve'), row(2, 'Bo', { you: true })], me: { state: 'listed' as const, row: row(2, 'Bo', { you: true }) } },
    { scope: 'country' as const, region: 'DE', top: [row(1, 'Bo', { you: true })], me: { state: 'listed' as const, row: row(1, 'Bo', { you: true }) } },
  ];
  const withBoards = (): LeaderboardView => {
    const v = ready({ state: 'listed', row: top[1]! });
    return { ...v, reply: { ...v.reply!, regional } };
  };

  it('#2313 a reply without a regional board, and the time before any reply, have the Global tab alone', () => {
    const global = [{ id: 'global', label: t('screens.leaderboard.scopeGlobal'), controls: 'lb-body', elId: 'lb-scope-global' }];
    expect(leaderboardScopeTabs(ready({ state: 'unrated' }).reply)).toEqual(global);
    expect(leaderboardScopeTabs(null)).toEqual(global);
  });

  it('a reply with regional boards gets Global, the continent name and the country name, in that order', () => {
    const tabs = leaderboardScopeTabs(withBoards().reply);
    expect(tabs.map(x => [x.id, x.label])).toEqual([
      ['global', t('screens.leaderboard.scopeGlobal')], ['continent', t('screens.leaderboard.continent.EU')], ['country', t('country.DE')],
    ]);
    expect(tabs.every(x => x.controls === 'lb-body')).toBe(true);
  });

  it('the body shows the selected board: its rows, ranks and own row', () => {
    const country = leaderboardBody(withBoards(), 'country');
    expect(country).toContain('Bo');
    expect(country).not.toContain('Ada');
    expect(leaderboardBody(withBoards(), 'continent')).toContain('Eve');
    expect(leaderboardBody(withBoards(), 'global')).toContain('Ada');
  });

  it('a scope the reply does not carry shows Global', () => {
    expect(leaderboardBody(ready({ state: 'unrated' }), 'country')).toContain('Ada');
  });

  it('the help tip names the regional boards', () => {
    expect(leaderboardHelp(30)).toContain(t('screens.leaderboard.regionHint'));
  });
});

describe('leaderboard name links to the public profile (#2325)', () => {
  const ID = 'AbCdEfGhIjKlMnOpQrSt-_';
  it('links the name to #/p/<publicId> when the row carries a valid public id, with the name escaped', () => {
    const html = leaderboardRow(row(1, 'Ada <b>', { publicId: ID }));
    expect(html).toContain(`<a class="lb-name" href="#/p/${ID}">Ada &lt;b&gt;</a>`);
    expect(html).not.toContain('<span class="lb-name"');
  });
  it('keeps the plain name without a public id or with a malformed one', () => {
    for (const r of [row(1, 'Ada'), row(1, 'Ada', { publicId: 'short' }), row(1, 'Ada', { publicId: `${ID.slice(1)}"` })]) {
      const html = leaderboardRow(r);
      expect(html).toContain('<span class="lb-name">Ada</span>');
      expect(html).not.toContain('<a ');
    }
  });
});
