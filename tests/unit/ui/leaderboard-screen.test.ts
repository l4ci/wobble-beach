import { describe, expect, it } from 'vitest';
import { leaderboardBar, leaderboardBody, leaderboardRow, leaderboardScopeTabs, leaderboardWhen, podiumFigures } from '../../../src/ui/screens/leaderboard';
import type { LeaderboardView } from '../../../src/ui/contracts/leaderboard';
import type { LeaderboardMe, LeaderboardRow, PodiumLook } from '@wobble/shared/protocol';
import { DEFAULT_SKIN_REF } from '../../../src/render/skins/registry';
import { DEFAULT_COLOR, COLORS } from '../../../src/data/colors';
import type { ResultFigure } from '../../../src/render/skins/item-image';
import { t } from '../../../src/i18n';

const row = (rank: number, name: string, extra: Partial<LeaderboardRow> = {}): LeaderboardRow =>
  ({ rank, name, country: 'DE', rating: 1600 - rank, games: 30, provisional: false, you: false, ...extra });
const top = [row(1, 'Ada'), row(2, 'Bo', { you: true }), row(3, 'Cy'), row(4, 'Di'), row(5, 'Ed', { provisional: true })];
/** The same top when the own account is not part of it (the server marks `you` only on the own row). */
const others = top.map(r => ({ ...r, you: false }));
const ready = (me: LeaderboardMe, rows: LeaderboardRow[] = top): LeaderboardView => ({ status: 'ready', reply: { top: rows, me, asOf: 1000, activeDays: 30, regional: [] } });
const board = (rows: LeaderboardRow[]): string => leaderboardBody(ready({ state: 'unrated' }, rows));
const bar = (me: LeaderboardMe, play: Parameters<typeof leaderboardBar>[1] = 'on'): string => leaderboardBar({ me, activeDays: 30 }, play);

/** The podium places in document order: class of the place, the number on the step, and what the plate says. */
const steps = (html: string) => [...html.matchAll(/<li class="(lb-at-[^"]*)"[^>]*>(.*?)<\/li>/gs)].map(m => ({
  cls: m[1]!, number: /<b class="lb-block">(\d+)<\/b>/.exec(m[2]!)?.[1], figure: m[2]!.includes('beach-figure'), flag: m[2]!.includes('flag-icon'),
  name: /<span class="lb-plate-name">(.*?)<\/span>/s.exec(m[2]!)?.[1], rating: /<b class="lb-plate-rating">(.*?)<\/b>/.exec(m[2]!)?.[1], html: m[2]!,
}));
const listed = (html: string) => [...html.matchAll(/<li class="(lb-row[^"]*)"[^>]*><span class="lb-rank">(\d+)<\/span>.*?class="lb-name"[^>]*>(.*?)<\/(?:a|span)>/gs)].map(m => [m[1], m[2], m[3]]);

describe('leaderboard podium (#2882 AC-1, AC-2, AC-7)', () => {
  it('the first three stand on it with name, flag and rating; the list starts below them', () => {
    const html = board(others);
    expect(steps(html).map(s => [s.cls, s.number, s.name, s.rating, s.flag, s.figure])).toEqual([
      ['lb-at-1 place-1', '1', 'Ada', '1599', true, true], ['lb-at-2 place-2', '2', 'Bo', '1598', true, true], ['lb-at-3 place-3', '3', 'Cy', '1597', true, true],
    ]);
    expect(listed(html).map(r => r[2])).toEqual(['Di', 'Ed']);
  });
  it('every step has a wobble, yours marked (#3258)', () => {
    const own = steps(board(top));
    expect(own.map(s => [s.figure, s.flag])).toEqual([[true, true], [true, true], [true, true]]);
    expect(own[1]!.cls).toBe('lb-at-2 place-2 you');
    expect(board(top)).toMatch(/<li class="lb-at-2 place-2 you" aria-current="true">/);
  });
  it('tied players get the step of their shared rank, wherever they stand', () => {
    const places = (ranks: number[]) => steps(board(ranks.map((r, i) => row(r, `P${i}`)))).map(s => [s.cls, s.number]);
    expect(places([1, 2, 2, 4])).toEqual([['lb-at-1 place-1', '1'], ['lb-at-2 place-2', '2'], ['lb-at-3 place-2', '2']]);
    expect(places([1, 1, 3])).toEqual([['lb-at-1 place-1', '1'], ['lb-at-2 place-1', '1'], ['lb-at-3 place-3', '3']]);
    expect(places([1, 1, 1])).toEqual([['lb-at-1 place-1', '1'], ['lb-at-2 place-1', '1'], ['lb-at-3 place-1', '1']]);
  });
  it('tied players without a step lead the list with the same rank and medal', () => {
    expect(listed(board([row(1, 'A'), row(1, 'B'), row(1, 'C'), row(1, 'D'), row(1, 'E', { you: true }), row(6, 'F')])))
      .toEqual([['lb-row place-1', '1', 'D'], ['lb-row you place-1', '1', 'E'], ['lb-row', '6', 'F']]);
    expect(listed(board([row(1, 'A'), row(2, 'B'), row(3, 'C'), row(3, 'D'), row(5, 'E')]))).toEqual([['lb-row place-3', '3', 'D'], ['lb-row', '5', 'E']]);
  });
  it('fewer than three players leave steps out and have no list', () => {
    const html = board([row(1, 'Ada'), row(2, 'Bo')]);
    expect(steps(html).map(s => s.name)).toEqual(['Ada', 'Bo']);
    expect(html).not.toContain('lb-row');
    expect(steps(board([row(1, 'Ada')]))).toHaveLength(1);
  });
  it('a plate with a public id links to the profile; without one it is plain', () => {
    const ID = 'AbCdEfGhIjKlMnOpQrSt-_', html = board([row(1, 'Ada', { publicId: ID }), row(2, 'Bo', { publicId: 'short' })]);
    expect(html).toContain(`<a class="lb-plate" href="#/p/${ID}">`);
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(steps(html).map(s => s.name)).toEqual(['Ada', 'Bo']);
  });
  it('escapes names on the podium and in the list', () => {
    const html = board([1, 2, 3, 4].map(r => row(r, '<img src=x>')));
    expect(html.match(/&lt;img src=x&gt;/g)).toHaveLength(4);
    expect(html).not.toContain('<img src=x>');
  });
});

describe('the players of the podium in their own outfit (#2936)', () => {
  const look = (extra: Partial<PodiumLook> = {}): PodiumLook => ({ skin: 'spiky', parts: ['antlers'], color: 'Lila', ...extra });
  const own: ResultFigure = { skin: { id: 'bumps', parts: ['wizard:rot'] }, fill: '#123456', face: 'cheer', side: 0, colorEffects: false };
  const figures = (rows: LeaderboardRow[], scope?: 'country') => podiumFigures(ready({ state: 'unrated' }, rows), scope, own);
  it('every step has a wobble, with or without a look, and the flag stands once on the plate (#3258)', () => {
    const html = board([row(1, 'Ada', { look: look() }), row(2, 'Bo'), row(3, 'Cy', { you: true }), row(4, 'Di')]);
    expect(steps(html).map(s => [s.figure, /lb-plate-foot"><span class="inline-icon flag-icon/.test(s.html)])).toEqual([[true, true], [true, true], [true, true]]);
    expect(steps(html).every(s => s.html.match(/ flag-icon"/g)!.length === 1)).toBe(true);
    expect(html.match(/beach-figure/g)).toHaveLength(3);
  });
  it('a step without a country has no empty flag on its plate', () => {
    const html = board([row(1, 'Ada', { country: 'XX', look: look() }), row(2, 'Bo', { country: 'XX' })]);
    expect(steps(html).map(s => [s.figure, s.flag])).toEqual([[true, false], [true, false]]);
  });
  it('dresses the wobbles in the order of the steps: you by your own profile, the others by their look; the third faces the middle', () => {
    expect(figures([row(1, 'Ada', { look: look() }), row(2, 'Bo', { you: true, look: look() }), row(3, 'Cy', { look: look({ color: 'Blau', parts: [] }) }), row(4, 'Di', { look: look() })])).toEqual([
      { skin: { id: 'spiky', parts: ['antlers'] }, fill: COLORS.Lila[0], face: 'cheer', side: 0, colorEffects: false },
      own,
      { skin: { id: 'spiky', parts: [] }, fill: COLORS.Blau[0], face: 'cheer', side: 1, colorEffects: false },
    ]);
  });
  it('gives a row without a look the plain wobble (#3258)', () => {
    const plain = { skin: DEFAULT_SKIN_REF, fill: COLORS[DEFAULT_COLOR][0], face: 'cheer', colorEffects: false };
    expect(figures([row(1, 'Ada'), row(2, 'Bo'), row(3, 'Cy')])).toEqual([{ ...plain, side: 0 }, { ...plain, side: 0 }, { ...plain, side: 1 }]);
  });
  it('draws the list rows of a server that sends looks for the podium only, each as the plain wobble (#3258)', () => {
    const html = board(top.map((r, i) => i < 3 ? { ...r, you: false, look: look() } : r));
    const worn = [...html.matchAll(/data-look="([^"]*)"/g)].map(m => m[1]!);
    expect(worn).toHaveLength(2);
    expect(worn.every(w => w.includes(DEFAULT_SKIN_REF.id) && !w.includes('antlers'))).toBe(true);
  });
  it('drops an item and a colour this version does not know', () => {
    expect(figures([row(1, 'Ada', { look: look({ skin: 'cube-2030', parts: ['hat-2030', 'antlers'], color: 'Neon2030' }) })])).toMatchObject([{ skin: { id: 'bumps', parts: ['antlers'] }, fill: COLORS.Orange[0] }]);
    expect(figures([row(1, 'Ada', { look: look({ color: 'constructor' }) })])).toMatchObject([{ fill: COLORS.Orange[0] }]);
  });
  it('takes the rows of the selected board, and none without a board', () => {
    const view = ready({ state: 'unrated' }, [row(1, 'Ada')]);
    view.reply!.regional.push({ scope: 'country', region: 'DE', top: [row(1, 'Bo', { look: look() })], me: { state: 'unrated' } });
    expect(podiumFigures(view, 'country', own)).toMatchObject([{ skin: { id: 'spiky' } }]);
    expect(podiumFigures(view, 'global', own)).toMatchObject([{ skin: DEFAULT_SKIN_REF }]);
    expect(podiumFigures({ status: 'loading', reply: null }, 'global', own)).toEqual([]);
  });
});

describe('a provisional rating says so in words (#2882 AC-5)', () => {
  const words = t('screens.leaderboard.provisional');
  it('under the name in the list and on the podium, never with a "?"', () => {
    const html = board([row(1, 'Ada', { provisional: true }), row(2, 'Bo'), row(3, 'Cy'), row(4, 'Di'), row(5, 'Ed', { provisional: true })]);
    expect(steps(html).map(s => s.html.includes(`<small>${words}</small>`))).toEqual([true, false, false]);
    expect(html).toContain(`<span class="lb-who"><span class="lb-name">Ed</span><small>${words}</small></span>`);
    expect(html.split(words)).toHaveLength(3);
    expect(html).not.toContain('lb-prov');
  });
  it('in the bar as the label of the rating', () => {
    expect(bar({ state: 'listed', row: row(7, 'Ada', { provisional: true }) })).toContain(`<span>${words}</span>`);
    expect(bar({ state: 'listed', row: row(7, 'Ada') })).toContain(`<span>${t('online.rating.label')}</span>`);
  });
});

describe('the bar shows the own state (#2882 AC-3)', () => {
  const hidden: LeaderboardMe = { state: 'hidden', rating: 1234, games: 12, provisional: false };
  const cases: Record<string, [LeaderboardMe, string, string | null]> = {
    guest: [{ state: 'guest' }, t('screens.leaderboard.meGuest'), 'lb-signin'],
    unrated: [{ state: 'unrated' }, t('screens.leaderboard.meUnrated'), 'lb-play'],
    inactive: [{ state: 'inactive', rating: 1234, games: 12, provisional: false, hidden: false }, t('screens.leaderboard.meIdle', { days: 30 }), 'lb-play'],
    hidden: [hidden, t('screens.leaderboard.meHidden'), 'lb-change'],
    'inactive and hidden': [{ state: 'inactive', rating: 1234, games: 12, provisional: false, hidden: true }, t('screens.leaderboard.meHidden'), 'lb-change'],
    'no entry': [{ state: 'no-entry', rating: 1234, games: 12, provisional: true }, t('screens.leaderboard.meNoEntry'), null],
  };
  it.each(Object.entries(cases))('%s: one sentence and at most one button, without a rating', (_name, [me, text, button]) => {
    const html = bar(me);
    expect(html).toContain(`<p class="lb-say">${text}</p>`);
    expect([...html.matchAll(/<button[^>]* id="([^"]+)"/g)].map(m => m[1])).toEqual(button ? [button] : []);
    expect(html).not.toContain('1234');
    expect(html).not.toContain('lb-place');
  });
  it('listed: rank and rating, also outside the shown rows; no extra row for you', () => {
    const me = row(140, 'Zed', { you: true, rating: 1011.6 });
    const html = bar({ state: 'listed', row: me });
    expect(html).toContain('<b>140</b>');
    expect(html).toContain('<b>1012</b>');
    expect(html).not.toContain('<button');
    expect(leaderboardBody(ready({ state: 'listed', row: me }, others))).not.toMatch(/Zed|lb-gap/);
  });
  it('over a match no search starts from here: the sentence stays, the button goes', () => {
    expect(bar({ state: 'unrated' }, 'none')).toContain(t('screens.leaderboard.meUnrated'));
    expect(bar({ state: 'unrated' }, 'none')).not.toContain('<button');
    expect(bar(hidden, 'none')).toContain('id="lb-change"');
  });
  it('always has your wobble', () => {
    for (const [me] of Object.values(cases)) expect(bar(me).match(/beach-figure/g)).toHaveLength(1);
  });
});

describe('leaderboard messages (#1334 AC-2, #2882 AC-6)', () => {
  const messages = {
    off: t('screens.leaderboard.signin'), loading: t('screens.leaderboard.loading'), error: t('screens.leaderboard.error'), empty: t('screens.leaderboard.empty'),
  };
  const rendered: Record<keyof typeof messages, string> = {
    off: leaderboardBody({ status: 'off', reply: null }), loading: leaderboardBody({ status: 'loading', reply: null }),
    error: leaderboardBody({ status: 'error', reply: null }), empty: board([]),
  };
  it.each(Object.keys(messages) as (keyof typeof messages)[])('%s renders its message and no other, without a podium', state => {
    for (const [other, text] of Object.entries(messages)) expect(rendered[state].includes(text), `${state}: ${other}`).toBe(other === state);
    expect(rendered[state]).not.toMatch(/lb-stage|lb-row/);
  });
  it('no account server offers the sign-in, an error the retry', () => {
    expect(rendered.off).toContain('id="lb-signin"');
    expect(rendered.error).toContain('id="lb-retry"');
    expect(rendered.loading + rendered.empty).not.toContain('<button');
  });
  // A second opening keeps the last board while it reads (#1414); a line above it would push the rows down and up again (#2818 AC-4).
  it('draws a kept board the same while it reloads', () => {
    const kept = ready({ state: 'unrated' }, others);
    expect(leaderboardBody({ ...kept, status: 'loading' })).toBe(leaderboardBody(kept));
  });
  it('a kept board stays under the error with its retry', () => {
    const html = leaderboardBody({ ...ready({ state: 'unrated' }, others), status: 'error' });
    expect(html).toContain(messages.error);
    expect(html).toContain('id="lb-retry"');
    expect(steps(html)).toHaveLength(3);
  });
  it('the window beside the tabs is the one the server reports', () => {
    expect(leaderboardWhen(ready({ state: 'unrated' }).reply)).toBe(t('screens.leaderboard.when', { days: 30 }));
    expect(leaderboardWhen({ ...ready({ state: 'unrated' }).reply!, activeDays: 14 })).toContain('14');
    expect(leaderboardWhen(null)).toBe(t('screens.leaderboard.when', { days: 30 }));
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

  it('#2882 AC-4 Global alone is no choice: no tabs without a regional board and before a reply', () => {
    expect(leaderboardScopeTabs(ready({ state: 'unrated' }).reply)).toEqual([]);
    expect(leaderboardScopeTabs(null)).toEqual([]);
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

// The server says "unrated" before it looks at the visibility: a first ranked match alone would not list this player.
describe('the bar of a private profile without a rank (#2882 AC-3)', () => {
  it.each([{ state: 'unrated' }, { state: 'no-entry', rating: 1180, games: 9, provisional: true }] as LeaderboardMe[])('$state leads to the visibility', me => {
    const html = leaderboardBar({ me, activeDays: 30 }, 'on', true);
    expect(html).toContain(t('screens.leaderboard.meHidden'));
    expect(html).toContain('id="lb-change"');
    expect(html).not.toContain('id="lb-play"');
  });
});
