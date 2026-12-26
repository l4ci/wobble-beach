import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '../../../src/i18n';
import { ratingLine, statusModel } from '../../../src/ui/screens/online-status';
import { leaderboardBar, leaderboardRow } from '../../../src/ui/screens/leaderboard';
import { ratingRowModel } from '../../../src/ui/components/rating-change';
import { formatTicks as replayTime } from '../../../src/config/display-format';
import { timeLeftText } from '../../../src/render/hud';
import { RANKED } from '../../../src/config/match-policy';
import type { OnlineView } from '../../../src/config/online-view';

// A replay and the HUD must follow the configured tick rate, not today's 60 Hz.
vi.mock('../../../src/config/constants', async original => ({
  ...await original<typeof import('../../../src/config/constants')>(), TICK_HZ: 120,
}));

afterEach(() => setLang('de'));

describe('rating display across screens', () => {
  it.each(['de', 'en', 'fr', 'pl'] as const)('uses rounded plain digits in %s', lang => {
    setLang(lang);
    expect(ratingLine({ state: 'rated', rating: 1499.6, provisional: false }))
      .toBe(t('online.rating.rated', { rating: '1500' }));
    expect(ratingLine({ state: 'rated', rating: 1499.6, provisional: true }))
      .toBe(t('online.rating.provisional', { rating: '1500' }));
    expect(leaderboardRow({ rank: 1, name: 'Ada', country: 'DE', rating: 1499.6, games: 30, provisional: false, you: false }))
      .toContain('<span class="lb-rating">1500</span>');
    expect(leaderboardBar({ me: { state: 'listed', row: { rank: 1, name: 'Ada', country: 'DE', rating: 1499.6, games: 30, provisional: false, you: true } }, activeDays: 30 }, 'on'))
      .toContain('<b>1500</b>');
    expect(ratingRowModel(true, { kind: 'rated', before: 1512.4, after: 1499.6, provisional: false }))
      .toMatchObject({ before: '1512', after: '1500', delta: { text: '−12', tone: 'loss' } });
  });
});

describe('m:ss display', () => {
  it('floors elapsed replay ticks using TICK_HZ', () => {
    expect([0, 119, 120, 7199, 7200, 7440, 432000].map(replayTime))
      .toEqual(['0:00', '0:00', '0:01', '0:59', '1:00', '1:02', '60:00']);
  });

  it('keeps countdown seconds rounded up and ends at zero', () => {
    expect([0, 1, 119, 120, 7199, 7200, 7201].map(clock => timeLeftText(7200, clock)))
      .toEqual(['1:00', '1:00', '1:00', '0:59', '0:01', null, null]);
  });

  it('floors the search timer and clamps a clock before the search start', () => {
    const view = { conn: { policy: RANKED, phase: 'waiting', quick: true, searchSince: 1000 } } as OnlineView;
    expect([0, 1000, 1999, 2000, 60999, 61000, 3661000].map(now => statusModel(view, false, now).detail))
      .toEqual(['0:00', '0:00', '0:00', '0:01', '0:59', '1:00', '61:00']);
  });
});
