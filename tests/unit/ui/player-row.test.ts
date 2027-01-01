import { describe, expect, it } from 'vitest';
import type { LeaderboardRow } from '@wobble/shared/protocol';
import { leaderboardRow } from '../../../src/ui/screens/leaderboard';
import { playerRow } from '../../../src/ui/components/player-row';
import { flagOf } from '../../../src/ui/components/slot';
import { t } from '../../../src/i18n';

import { esc } from '../../../src/ui/dom';
import { DEFAULT_SKIN_REF } from '../../../src/render/skins/registry';
import { DEFAULT_COLOR } from '../../../src/data/colors';

const ID = 'AbCdEfGhIjKlMnOpQrSt-_';
const row = (extra: Partial<LeaderboardRow> = {}): LeaderboardRow =>
  ({ rank: 4, name: 'Ada', country: 'DE', rating: 1688, games: 30, provisional: false, you: false, ...extra });

describe('2326 leaderboardRow keeps its markup on playerRow', () => {
  /** The wobble of a row (#3258): the plain one where the row brings no look. */
  const figure = (look: object = { skin: DEFAULT_SKIN_REF.id, parts: [], color: DEFAULT_COLOR }): string =>
    `<span class="fr-avatar" aria-hidden="true"><canvas data-look="${esc(JSON.stringify(look))}" class="fr-look"></canvas></span>`;
  it('a row wears the look it brings, your own row what this device knows (#3258)', () => {
    const theirs = { skin: 'spiky', parts: ['antlers'], color: 'Lila' }, own = { skin: 'bumps', parts: [], color: 'Blau' };
    expect(leaderboardRow(row({ look: theirs }), own)).toContain(figure(theirs));
    expect(leaderboardRow(row({ look: theirs, you: true }), own)).toContain(figure(own));
    expect(leaderboardRow(row(), own)).toContain(figure());
  });
  it('a plain row, and an own provisional row with a profile link and its note under the name (#2882)', () => {
    expect(leaderboardRow(row())).toBe(
      `<li class="lb-row"><span class="lb-rank">4</span>${figure()}<span class="lb-flag">${flagOf('DE')}</span><span class="lb-name">Ada</span><span class="lb-rating">1688</span></li>`);
    expect(leaderboardRow(row({ you: true, provisional: true, publicId: ID }))).toBe(
      `<li class="lb-row you" aria-current="true"><span class="lb-rank">4</span>${figure()}<span class="lb-flag">${flagOf('DE')}</span><span class="lb-who"><a class="lb-name" href="#/p/${ID}">Ada</a><small>${t('screens.leaderboard.provisional')}</small></span><span class="lb-rating">1688</span></li>`);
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
