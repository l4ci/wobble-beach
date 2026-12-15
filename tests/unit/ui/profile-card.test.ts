import { describe, expect, it } from 'vitest';
import type { PublicProfile } from '@wobble/shared/protocol';
import { profileCard } from '../../../src/ui/components/profile-card';
import { flagOf } from '../../../src/ui/components/slot';
import { t } from '../../../src/i18n';

const STATS = { matches: 48, wins: 31, bestStreak: 7, onlineWins: 12, smashes: 156, seconds: 9000 };
const LOOK = { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' };
const PROFILE: PublicProfile = { name: 'Ada <b>&', country: 'DE', level: 12, rating: 1688, provisional: false, rank: 2, stats: STATS, look: LOOK };
/** Value and label of the tile `data-stat="id"` (soft hyphens of long German labels removed). */
const tile = (html: string, id: string): string | null => new RegExp(`data-stat="${id}"[^]*?<b [^>]*>([^<]*)</b><span class="sl">([^<]*)<`).exec(html)?.slice(1).join(' | ').replaceAll('\u00AD', '') ?? null;
/** Text of the first element with class `cls` (no nested markup expected inside it). */
const text = (html: string, cls: string): string | null => new RegExp(`class="${cls}"[^>]*>([^<]*)<`).exec(html)?.[1] ?? null;

describe('2325 profileCard', () => {
  it('public: escaped name, flag, level and rank pills, rating with its label', () => {
    const html = profileCard({ state: 'public', profile: PROFILE });
    expect(html).toContain('<section class="pcard" data-state="public"');
    expect(html).toContain('class="pcard-wobble drawn" aria-hidden="true"');
    expect(text(html, 'pcard-name')).toBe('Ada &lt;b&gt;&amp; ');
    expect(html).not.toContain('<b>&');
    expect(html).toContain(flagOf('DE'));
    expect(text(html, 'pill pcard-level')).toBe(t('screens.profile.level', { level: 12 }));
    expect(text(html, 'pill pcard-rank')).toBe(t('screens.profile.rank', { rank: 2 }));
    expect(text(html, 'pcard-rating-label')).toBe(t('online.rating.label'));
    expect(text(html, 'pcard-rating-value')).toBe('1688');
    expect(html).not.toContain('lb-prov');
    expect(html).not.toMatch(/pcard-retry|pcard-status/);
  });
  it('public: six tiles in order with the server\'s numbers, win rate in whole percent, play time as on the statistics screen', () => {
    const html = profileCard({ state: 'public', profile: PROFILE });
    expect([...html.matchAll(/data-stat="([^"]+)"/g)].map(m => m[1])).toEqual(['games', 'winRate', 'streak', 'onlineWins', 'smashes', 'time']);
    expect(html).toContain('<div class="statgrid pcard-stats">');
    expect(tile(html, 'games')).toBe(`48 | ${t('screens.stat.games')}`);
    expect(tile(html, 'winRate')).toBe(`65 % | ${t('screens.stat.winRate')}`);
    expect(tile(html, 'streak')).toBe(`7 | ${t('screens.stat.streak')}`);
    expect(tile(html, 'onlineWins')).toBe(`12 | ${t('ach.onlinewins.name')}`);
    expect(tile(html, 'smashes')).toBe(`156 | ${t('screens.stat.smashes')}`);
    expect(tile(html, 'time')).toBe(`2 h 30 min | ${t('screens.stat.time')}`);
  });
  it('public: a player without counted matches shows zeros and a dash for the win rate', () => {
    const html = profileCard({ state: 'public', profile: { ...PROFILE, stats: { matches: 0, wins: 0, bestStreak: 0, onlineWins: 0, smashes: 0, seconds: 0 } } });
    expect(tile(html, 'games')).toBe(`0 | ${t('screens.stat.games')}`);
    expect(tile(html, 'winRate')).toBe(`\u2013 | ${t('screens.stat.winRate')}`);
    expect(tile(html, 'time')).toBe(`0 min | ${t('screens.stat.time')}`);
  });
  it('public: a canvas for the wobble in the slot; none without a published look, and none in the other states', () => {
    expect(profileCard({ state: 'public', profile: PROFILE })).toContain('<div class="pcard-wobble drawn" aria-hidden="true"><canvas class="pcard-look"></canvas></div>');
    const bare = profileCard({ state: 'public', profile: { ...PROFILE, look: null } });
    expect(bare).toContain('<div class="pcard-wobble" aria-hidden="true"></div>');
    expect(bare).toContain('pcard-stats');
    for (const model of [{ state: 'private', name: 'Bo' }, { state: 'not-found' }, { state: 'loading' }, { state: 'offline' }] as const) {
      const html = profileCard(model);
      expect(html, model.state).toContain('<div class="pcard-wobble" aria-hidden="true"></div>');
      expect(html, model.state).not.toMatch(/pcard-stats|data-stat=/);
    }
  });
  it('public: unranked without a rank, the provisional mark, no rating line without a rating', () => {
    const html = profileCard({ state: 'public', profile: { ...PROFILE, rank: null, provisional: true, rating: 1500 } });
    expect(text(html, 'pill pcard-rank')).toBe(t('screens.publicProfile.unranked'));
    expect(html).toContain(`<abbr class="lb-prov" title="${t('screens.leaderboard.provisional')}">?</abbr>`);
    const unrated = profileCard({ state: 'public', profile: { ...PROFILE, rank: null, rating: null } });
    expect(unrated).not.toContain('pcard-rating');
    expect(text(unrated, 'pill pcard-rank')).toBe(t('screens.publicProfile.unranked'));
  });
  it('private: the escaped name and the private text only', () => {
    const html = profileCard({ state: 'private', name: 'Bo <i>' });
    expect(html).toContain('data-state="private"');
    expect(text(html, 'pcard-name')).toBe('Bo &lt;i&gt;');
    expect(text(html, 'pcard-status')).toBe(t('screens.publicProfile.private'));
    expect(html).not.toMatch(/pcard-level|pcard-rank|pcard-rating|pcard-retry/);
  });
  it('not-found, loading and offline: a status line; only offline has Retry', () => {
    const found = profileCard({ state: 'not-found' });
    expect(text(found, 'pcard-status')).toBe(t('screens.publicProfile.notFound'));
    expect(found).not.toMatch(/pcard-retry|pcard-name/);
    const loading = profileCard({ state: 'loading' });
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('role="status"');
    expect(text(loading, 'pcard-status')).toBe(t('screens.publicProfile.loading'));
    expect(loading).not.toContain('pcard-retry');
    const offline = profileCard({ state: 'offline' });
    expect(text(offline, 'pcard-status')).toBe(t('screens.publicProfile.offline'));
    expect(offline).toContain(`<button class="pcard-retry btn" type="button">${t('screens.publicProfile.retry')}</button>`);
  });
});

describe('2329 head-to-head line', () => {
  it('a friend\'s profile shows won : lost and the number of matches, labelled in words with the escaped name', () => {
    const html = profileCard({ state: 'public', profile: { ...PROFILE, score: { won: 12, lost: 9 } } });
    expect(text(html, 'pcard-h2h-label')).toBe(t('screens.publicProfile.headToHead'));
    expect(text(html, 'pcard-h2h-value')).toBe('12 : 9');
    expect(text(html, 'pcard-h2h-matches')).toBe(`· ${t('screens.publicProfile.headToHeadMatches', { n: 21 })}`);
    const words = t('screens.friends.scoreLabel', { won: 12, lost: 9, name: 'Ada &lt;b&gt;&amp;' });
    expect(html).toContain(`aria-label="${words}"`);
    expect(html).not.toContain('Ada <b>&:');
  });
  it('a friend who never played shows 0 : 0 and zero matches', () => {
    const html = profileCard({ state: 'public', profile: { ...PROFILE, score: { won: 0, lost: 0 } } });
    expect(text(html, 'pcard-h2h-value')).toBe('0 : 0');
    expect(text(html, 'pcard-h2h-matches')).toBe(`· ${t('screens.publicProfile.headToHeadMatches', { n: 0 })}`);
  });
  it('without a score (stranger, guest) and on the own card there is no line', () => {
    expect(profileCard({ state: 'public', profile: PROFILE })).not.toContain('pcard-h2h');
    expect(profileCard({ state: 'own', profile: { ...PROFILE, score: { won: 1, lost: 0 } }, level: true })).not.toContain('pcard-h2h');
  });
});
