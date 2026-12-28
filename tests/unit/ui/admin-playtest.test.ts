import type { AdminPlaytest } from '@wobble/shared';
import { afterEach, expect, it } from 'vitest';
import { setLang, t } from '../../../src/i18n';
import { adminPlaytestFigures } from '../../../src/ui/screens/admin-playtest';

afterEach(() => { setLang('de'); });
const votes = (over: Partial<AdminPlaytest> = {}): AdminPlaytest => ({ asOf: '2026-12-28T00:00:00.000Z', votesOn: true, players: 4, moves: { crouch: { up: 3, down: 1 }, spike: { up: 0, down: 2 }, dive: { up: 0, down: 0 } },
  matches: { bot: 12, online: 5 }, comments: [], nextCursor: null, ...over });
const tile = (html: string, move: string): string => new RegExp(`data-move="${move}".*?</div>`, 's').exec(html)![0].replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

it('2982 shows thumbs, percent and number of votes per move; a move without votes has no percent', () => {
  setLang('en');
  const html = adminPlaytestFigures(votes());
  expect(tile(html, 'crouch')).toContain('Crouch 75% 3 1 Votes: 4');
  expect(tile(html, 'spike')).toContain('Spike 0% 0 2 Votes: 2');
  expect(tile(html, 'dive')).toContain('Dive – 0 0 Votes: 0');
  expect(html).toContain(t('admin.playtest.matches'));
  expect(html).toMatch(/data-match="bot".*?12.*?data-match="online".*?5/s);
});
it('2982 a comment is only text: no markup, no link', () => {
  const html = adminPlaytestFigures(votes({ comments: [{ day: '2026-12-27', device: 'gamepad', mode: 'online', votes: { dive: 'down' }, comment: '<img src=x onerror=alert(1)> https://evil.test "x" & \'y\'' }] }));
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; https://evil.test');
  expect(html).not.toMatch(/<img|<a[ >]/);
  expect(html).toContain('27.12.2026 · Gamepad · Online');
});
it('2982 says that nobody voted, that nobody wrote, and that the votes are off', () => {
  const empty = adminPlaytestFigures(votes({ players: 0, votesOn: false }));
  for (const key of ['admin.playtest.empty', 'admin.playtest.noComments', 'admin.playtest.off'] as const) expect(empty).toContain(t(key));
  expect(empty).not.toContain('data-move');
  expect(adminPlaytestFigures(votes())).not.toContain(t('admin.playtest.off'));
});
it('2982 a comment of line breaks stays as short as its words', () => {
  const html = adminPlaytestFigures(votes({ comments: [{ day: '2026-12-27', device: 'touch', mode: 'bot', votes: {}, comment: `a${'\n'.repeat(200)}b\u2028\u2029c\r\n\td` }] }));
  expect(html).toContain('>a b c d</p>');
});
