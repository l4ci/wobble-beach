import { describe, expect, it } from 'vitest';
import type { LeaderboardRow } from '@wobble/shared/protocol';
import { leaderboardRow } from '../../../src/ui/screens/leaderboard';
import { playerRow } from '../../../src/ui/components/player-row';
import { flagOf } from '../../../src/ui/components/slot';
import { t } from '../../../src/i18n';

const ID = 'AbCdEfGhIjKlMnOpQrSt-_';
const row = (extra: Partial<LeaderboardRow> = {}): LeaderboardRow =>
  ({ rank: 4, name: 'Ada', country: 'DE', rating: 1688, games: 30, provisional: false, you: false, ...extra });
const prov = `<abbr class="lb-prov" title="${t('screens.leaderboard.provisional')}">?</abbr>`;

describe('2326 leaderboardRow keeps its markup on playerRow', () => {
  it('a plain row, an own provisional row with a profile link: byte for byte as before', () => {
    expect(leaderboardRow(row())).toBe(
      `<li class="lb-row"><span class="lb-rank">4</span><span class="lb-flag">${flagOf('DE')}</span><span class="lb-name">Ada</span><span class="lb-rating">1688</span></li>`);
    expect(leaderboardRow(row({ you: true, provisional: true, publicId: ID }))).toBe(
      `<li class="lb-row you" aria-current="true"><span class="lb-rank">4</span><span class="lb-flag">${flagOf('DE')}</span><a class="lb-name" href="#/p/${ID}">Ada</a><span class="lb-rating">1688${prov}</span></li>`);
  });
});

describe('2326 playerRow', () => {
  it('lead, flag, linked name and tail in one row; an extra class; the name escaped', () => {
    const html = playerRow({ name: 'Ada <b>', country: 'DE', publicId: ID, lead: '<i>L</i>', tail: '<i>T</i>', cls: 'fr-row' });
    expect(html).toBe(`<li class="lb-row fr-row"><i>L</i><span class="lb-flag">${flagOf('DE')}</span><a class="lb-name" href="#/p/${ID}">Ada &lt;b&gt;</a><i>T</i></li>`);
  });
  it('without a valid public id the name stays plain text', () => {
    expect(playerRow({ name: 'Ada', country: 'XX', publicId: 'nope' })).toContain('<span class="lb-name">Ada</span>');
  });
});
