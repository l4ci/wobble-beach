import { describe, expect, it } from 'vitest';
import type { PublicProfile } from '@wobble/shared/protocol';
import { profileCard } from '../../../src/ui/components/profile-card';
import { flagOf } from '../../../src/ui/components/slot';
import { t } from '../../../src/i18n';

const PROFILE: PublicProfile = { name: 'Ada <b>&', country: 'DE', level: 12, rating: 1688, provisional: false, rank: 2 };
/** Text of the first element with class `cls` (no nested markup expected inside it). */
const text = (html: string, cls: string): string | null => new RegExp(`class="${cls}"[^>]*>([^<]*)<`).exec(html)?.[1] ?? null;

describe('2325 profileCard', () => {
  it('public: escaped name, flag, level and rank pills, rating with its label; no stat tiles', () => {
    const html = profileCard({ state: 'public', profile: PROFILE });
    expect(html).toContain('<section class="pcard" data-state="public"');
    expect(html).toContain('class="pcard-wobble" aria-hidden="true"');
    expect(text(html, 'pcard-name')).toBe('Ada &lt;b&gt;&amp; ');
    expect(html).not.toContain('<b>&');
    expect(html).toContain(flagOf('DE'));
    expect(text(html, 'pill pcard-level')).toBe(t('screens.profile.level', { level: 12 }));
    expect(text(html, 'pill pcard-rank')).toBe(t('screens.profile.rank', { rank: 2 }));
    expect(text(html, 'pcard-rating-label')).toBe(t('online.rating.label'));
    expect(text(html, 'pcard-rating-value')).toBe('1688');
    expect(html).not.toContain('lb-prov');
    expect(html).not.toMatch(/stat-tile|pcard-stats|pcard-retry|pcard-status/);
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
