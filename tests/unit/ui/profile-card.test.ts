import { describe, expect, it } from 'vitest';
import type { PublicProfile } from '@wobble/shared/protocol';
import { profileCard, type ProfileCardModel } from '../../../src/ui/components/profile-card';
import { ownHeroHtml } from '../../../src/ui/screens/own-profile';
import { flagOf } from '../../../src/ui/components/slot';
import { t } from '../../../src/i18n';

const STATS = { matches: 48, wins: 31, bestStreak: 7, onlineWins: 12, smashes: 156, seconds: 9000 };
const LOOK = { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' };
const PROFILE: PublicProfile = { name: 'Ada <b>&', country: 'DE', level: 12, rating: 1688, provisional: false, rank: 2, stats: STATS, look: LOOK };
const card = (p: Partial<PublicProfile> = {}): string => profileCard({ state: 'public', profile: { ...PROFILE, ...p } });
/** The words of a piece of markup, without soft hyphens. */
const words = (html: string): string => html.replace(/<[^>]*>/g, '').replaceAll('\u00AD', '').trim();
/** The labels on the picture, in order. */
const tags = (html: string): string[] => [...html.matchAll(/<span class="me-tag[^>]*>(.*?)<\/span>/g)].map(m => words(m[1]!));
/** What stands at `data-stat="id"`. */
const stat = (html: string, id: string): string | null => {
  const found = new RegExp(`data-stat="${id}"[^>]*>(.*?)</(?:div|span)>(?:</div>)?`).exec(html);
  return found && words(found[1]!.replace('</b><span>', '</b> | '));
};
const text = (html: string, cls: string): string | null => new RegExp(`class="${cls}"[^>]*>([^<]*)<`).exec(html)?.[1] ?? null;
const OTHERS: ProfileCardModel[] = [{ state: 'private', name: 'Bo' }, { state: 'not-found' }, { state: 'loading' }, { state: 'offline' }];

describe('3138 profileCard', () => {
  it('has the picture of My profile with the escaped name, flag, level, rank and rating, and no way to the next level', () => {
    const html = card();
    expect(html).toContain('<section class="pcard" data-state="public"');
    expect(html).not.toContain('<b>&');
    expect(html).toContain(`<h2 class="me-name">Ada &lt;b&gt;&amp; ${flagOf('DE')}</h2>`);
    expect(tags(html)).toEqual([t('screens.profile.level', { level: 12 }), t('screens.profile.rank', { rank: 2 }), `${t('online.rating.label')} 1688`]);
    expect(html).not.toContain('me-xp');
    const picture = (s: string): string => /<div class="beach me-hero[^]*?<div class="me-who">/.exec(s)![0].replace(' pcard-hero', '');
    expect(picture(html)).toBe(picture(ownHeroHtml({ name: 'Ada', country: 'DE' }, 0, [])));
  });
  it('writes the results into the card of My profile: losses are matches minus wins', () => {
    const html = card();
    expect([...html.matchAll(/data-stat="([^"]+)"/g)].map(m => m[1])).toEqual(['wins', 'losses', 'rate', 'games', 'streak', 'time', 'smashes', 'online']);
    const record = /<div class="menu-card st-record">.*?<\/div>.*?<\/div>/.exec(html)![0];
    expect(stat(record, 'wins')).toBe(`31 ${t('screens.stats.wins', { n: 31 })}`);
    expect(stat(record, 'losses')).toBe(`17 ${t('screens.stats.losses', { n: 17 })}`);
    expect(stat(record, 'rate')).toBe(t('screens.stats.won', { pct: 65 }));
    expect(stat(record, 'games')).toBe(`48 ${t('screens.stats.games', { n: 48 })}`);
    expect(stat(record, 'streak')).toBe(`${t('screens.stat.streak')} 7`);
    expect(stat(record, 'time')).toBe(`2 h 30 min ${t('screens.stats.played')}`);
  });
  it('has plain tiles for smashes and online wins, without icons', () => {
    const html = card();
    expect(html.match(/class="st-tile"/g)).toHaveLength(2);
    expect(stat(html, 'smashes')).toBe(`156 | ${t('screens.stat.smashes')}`);
    expect(stat(html, 'online')).toBe(`12 | ${t('ach.onlinewins.name')}`);
    expect(html).not.toMatch(/stat-icon|class="si"/);
  });
  it('shows a player without a match with zeros, and never fewer than zero losses', () => {
    const html = card({ stats: { matches: 0, wins: 1, bestStreak: 1, onlineWins: 0, smashes: 0, seconds: 0 } });
    expect(stat(html, 'losses')).toMatch(/^0 /);
    expect(stat(html, 'rate')).toBe(t('screens.stats.won', { pct: 0 }));
  });
  it('puts a wobble on the sand for a player, with and without an outfit, and for a private one (#3258); the picture is in every state', () => {
    for (const html of [card(), card({ look: null }), profileCard({ state: 'private', name: 'Bo' })]) expect(html.match(/class="beach-figure"/g)).toHaveLength(1);
    for (const model of OTHERS.filter(m => m.state !== 'private')) expect(profileCard(model), model.state).not.toContain('beach-figure');
    for (const model of OTHERS) {
      expect(profileCard(model), model.state).toContain('class="beach me-hero pcard-hero"');
      expect(profileCard(model), model.state).not.toMatch(/data-stat=|me-tag/);
    }
  });
  it('marks a provisional rating and says when there is no rank; no rating label without a rating', () => {
    const html = card({ rank: null, provisional: true, rating: 1500 });
    expect(tags(html).slice(1)).toEqual([t('screens.publicProfile.unranked'), `${t('online.rating.label')} 1500?`]);
    expect(html).toContain(`<abbr class="lb-prov" title="${t('screens.leaderboard.provisional')}">?</abbr>`);
    expect(tags(card({ rank: null, rating: null }))).toEqual([t('screens.profile.level', { level: 12 }), t('screens.publicProfile.unranked')]);
  });
  it('private: the escaped name and the private text only', () => {
    const html = profileCard({ state: 'private', name: 'Bo <i>' });
    expect(html).toContain('data-state="private"');
    expect(html).toContain('<h2 class="me-name">Bo &lt;i&gt;</h2>');
    expect(text(html, 'pcard-status')).toBe(t('screens.publicProfile.private'));
    expect(html).not.toContain('pcard-retry');
  });
  it('not-found, loading and offline: a status line; only offline has Retry', () => {
    const found = profileCard({ state: 'not-found' });
    expect(text(found, 'pcard-status')).toBe(t('screens.publicProfile.notFound'));
    expect(found).not.toMatch(/pcard-retry|me-name/);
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
    const html = card({ score: { won: 12, lost: 9 } });
    expect(text(html, 'pcard-h2h-label')).toBe(t('screens.publicProfile.headToHead'));
    expect(text(html, 'pcard-h2h-value')).toBe('12 : 9');
    expect(text(html, 'pcard-h2h-matches')).toBe(`· ${t('screens.publicProfile.headToHeadMatches', { n: 21 })}`);
    const label = t('screens.friends.scoreLabel', { won: 12, lost: 9, name: 'Ada &lt;b&gt;&amp;' });
    expect(html).toContain(`aria-label="${label}"`);
    expect(html).not.toContain('Ada <b>&:');
  });
  it('a friend who never played shows 0 : 0 and zero matches', () => {
    const html = card({ score: { won: 0, lost: 0 } });
    expect(text(html, 'pcard-h2h-value')).toBe('0 : 0');
    expect(text(html, 'pcard-h2h-matches')).toBe(`· ${t('screens.publicProfile.headToHeadMatches', { n: 0 })}`);
  });
  it('without a score (stranger, guest) there is no line', () => {
    expect(card()).not.toContain('pcard-h2h');
  });
});
