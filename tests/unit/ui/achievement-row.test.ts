import { afterEach, describe, expect, it } from 'vitest';
import { ACH, ownedCounts } from '../../../src/data/achievements';
import { newProfileStats } from '../../../src/profile/model';
import { setLang, t } from '../../../src/i18n';
import { achievementRow } from '../../../src/ui/components/achievement-row';
import { GOLD_COIN } from '../../../src/ui/components/gold-chip';
import { unlockToastNote } from '../../../src/ui/labels';
import type { ProfileStats } from '../../../src/config/types';

afterEach(() => setLang('de'));

const ach = (id: string) => ACH.find(a => a.id === id)!;
const owned = ownedCounts([]);
const stats = (patch: Partial<ProfileStats>): ProfileStats => ({ ...newProfileStats(), ...patch });
const ON = { gold: true, claim: true } as const;

describe('1406 achievement row: claim button and tier gold', () => {
  it('a row with open tiers shows one claim button with the summed gold in place of the mark', () => {
    const html = achievementRow(ach('wins'), stats({ wins: 20 }), owned, ON);
    expect(html).toContain('class="achr claimable"');
    expect(html).toContain('<button type="button" class="ach-claim" data-claim="wins"');
    expect(html).toContain('<span aria-hidden="true">70</span></button>');   // compact: coin and amount, the label says the rest
    expect(html).toContain(`aria-label="${t('screens.ach.claimAria', { gold: 70, name: ach('wins').name })}"`);
    expect(html).not.toContain('class="mark"');
  });

  it('the progress line names the next tier gold; a claimed row shows the share of the next level', () => {
    const html = achievementRow(ach('wins'), stats({ wins: 20, achClaims: { wins: 2 } }), owned, ON);
    expect(html).toContain(`<span class="ach-gold">${GOLD_COIN}<span aria-hidden="true">+100</span>`);
    expect(html).toContain(`<span class="sr-only">${t('screens.common.gold', { n: 100 })}</span>`);
    expect(html).not.toContain('ach-claim');
    expect(html).toContain('class="ach-pct"');
  });

  it('goldearned pays like every other achievement (#2937)', () => {
    const html = achievementRow(ach('goldearned'), stats({ goldEarned: 600 }), owned, ON);
    expect(html).toContain('<span aria-hidden="true">20</span></button>');
    expect(html).toContain(`<span class="ach-gold">${GOLD_COIN}<span aria-hidden="true">+50</span>`);
  });

  it('a reported achievement shows its lower gold (#2937)', () => {
    const html = achievementRow(ach('sun'), stats({ secret: { ...newProfileStats().secret, sun: 10 } }), owned, ON);
    expect(html).toContain('<span aria-hidden="true">25</span></button>');
  });

  it('claiming disabled (pause preview) keeps the amount but drops the button', () => {
    const html = achievementRow(ach('wins'), stats({ wins: 20 }), owned, { gold: true, claim: false });
    expect(html).not.toContain('ach-claim');
    expect(html).toContain('ach-gold');
  });

  it('purist (no progression): no amount and no button, even with claim set', () => {
    for (const opts of [{}, { gold: false, claim: true }]) {
      const html = achievementRow(ach('wins'), stats({ wins: 20 }), owned, opts);
      expect(html).not.toContain('ach-claim');
      expect(html).not.toContain('ach-gold');
    }
  });

  it('a hidden, undiscovered row shows nothing new', () => {
    const html = achievementRow(ach('sun'), stats({}), owned, ON);
    expect(html).not.toContain('ach-claim');
    expect(html).not.toContain('+');
  });

  it('says under exactly the achievements a Bonus Run never moves that it does not count there, until they are complete (#3099)', () => {
    setLang('en');
    const noted = ACH.filter(a => achievementRow(a, stats({}), owned).includes('Does not count in the Bonus Run')).map(a => a.id);
    expect(noted).toEqual(['rally', 'streak', 'bothard', 'shutouts', 'clean']);
    expect(achievementRow(ach('rally'), stats({ longestRally: 50 }), owned)).not.toContain('Bonus Run');
  });

  it('the unlock toast line appends the reward only for a paying tier', () => {
    setLang('en');
    expect(unlockToastNote(20)).toBe('Reward ready: 20 gold');
    expect(unlockToastNote(0)).toBeUndefined();
  });
});

describe('1485 server reward eligibility', () => {
  it('previews the next paid server tier without making it claimable yet', () => {
    const html = achievementRow(ach('wins'), stats({ wins: 20, achClaims: { wins: 2 } }), owned, { ...ON, rewardTier: 2, ...{ payableTier: 4 } });
    expect(html).toContain(`<span class="ach-gold">${GOLD_COIN}<span aria-hidden="true">+100</span>`);
    expect(html).not.toContain('ach-no-gold');
    expect(html).not.toContain('data-claim=');
  });
  it('labels the next frozen tier as no gold while keeping the paid reached tier', () => {
    const html = achievementRow(ach('rally'), stats({ longestRally: 20, achClaims: { rally: 2 } }), owned, { ...ON, rewardTier: 2, ...{ payableTier: 2 } });
    expect(html).toContain('ach-no-gold');
    expect(html).not.toContain('ach-gold');
    expect(html).not.toContain('achr locked');
    expect(html).not.toContain('data-claim=');
  });
  it('keeps a known paid preview offline, with only reached claims disabled', () => {
    const html = achievementRow(ach('wins'), stats({ wins: 20 }), owned, { ...ON, rewardTier: 2, offline: true, ...{ payableTier: 4 } });
    expect(html).toContain(`<span class="ach-gold">${GOLD_COIN}<span aria-hidden="true">+100</span>`);
    expect(html).toContain(' disabled title=');
    expect(html).toContain('<span aria-hidden="true">70</span></button>');
    expect(html).not.toContain('ach-no-gold');
  });
  it('keeps a locally reached tier and its progress but replaces an ineligible claim with no gold', () => {
    setLang('en');
    const html = achievementRow(ach('wins'), stats({ wins: 20 }), owned, { ...ON, rewardTier: 0 });
    expect(html).not.toContain('data-claim=');
    expect(html).toContain('No gold');
    expect(html).not.toContain('achr locked');
    expect(html).toContain('class="on"');
    expect(html).toContain('20 / 100');
    expect(html).not.toContain('ach-gold');
  });
  it('offers only eligible tiers when local progress is higher', () => {
    const html = achievementRow(ach('wins'), stats({ wins: 20 }), owned, { ...ON, rewardTier: 1 });
    expect(html).toContain('<span aria-hidden="true">20</span></button>');
    expect(html).toContain('Kein Gold');
  });
  it('does not label an unknown server answer as no gold or offer a claim', () => {
    const html = achievementRow(ach('wins'), stats({ wins: 20 }), owned, { ...ON, rewardTier: null });
    expect(html).not.toContain('data-claim=');
    expect(html).not.toContain('ach-no-gold');
  });
  for (const locale of ['de', 'en'] as const) for (const offline of [false, true]) {
    it(`explains an unknown server reward (${locale}, ${offline ? 'offline' : 'live'})`, () => {
      setLang(locale);
      const html = achievementRow(ach('wins'), stats({ wins: 20 }), owned, { ...ON, rewardTier: null, payableTier: null, offline });
      const note = t(offline ? 'screens.shop.needsConnection' : 'screens.ach.checking');
      expect(html).toContain(`<span class="ach-reward-pending">${note}</span>`);
      // In the closed row, not only behind a press (#3255).
      expect(html.indexOf('ach-reward-pending')).toBeLessThan(html.indexOf('class="ach-more"'));
      expect(html.match(/ach-reward-pending/g)).toHaveLength(1);
      expect(html).not.toContain('data-claim=');
      expect(html).not.toContain('ach-no-gold');
      expect(html).not.toContain('ach-gold');
      expect(html).toContain('class="ach-pct"');
    });
  }
  it('checks nothing on a claimed or a locked row while the answer is unknown (#2937)', () => {
    const row = (st: Partial<ProfileStats>) => achievementRow(ach('wins'), stats(st), owned, { ...ON, rewardTier: null, payableTier: null });
    expect(row({ wins: 20, achClaims: { wins: 2 } })).not.toContain('ach-reward-pending');
    expect(row({ wins: 0 })).not.toContain('ach-reward-pending');
  });
  it('says how to get the gold only where it is true (#2937)', () => {
    const note = (id: string, st: Partial<ProfileStats>, own = owned) => /ach-reward-pending">([^<]*)</.exec(achievementRow(ach(id), stats(st), own, { ...ON, rewardTier: 0, payableTier: 4 }))?.[1];
    expect(note('rally', { longestRally: 12 })).toBe('Schaff es noch einmal für das Gold');
    expect(note('games', { games: 12 })).toBe('Spiel weiter für das Gold');
    expect(note('wardrobe', {}, { wardrobe: 6, sets: 0 }), 'expected no advice for bought items').toBeUndefined();
    expect(note('invites', { linkJoins: ['a', 'b', 'c', 'd', 'e'] })).toBeUndefined();
  });
  it('says that a reached tier waits for the server while the server can still pay it (#2937)', () => {
    const html = achievementRow(ach('wins'), stats({ wins: 20 }), owned, { ...ON, rewardTier: 1, payableTier: 4 });
    expect(html).toContain('<span aria-hidden="true">20</span></button>');
    expect(html).toContain('+100');
    expect(html).toContain(`<span class="ach-reward-pending">${t('screens.ach.goldKeepPlaying')}</span>`);
    expect(html).not.toContain('ach-no-gold');
  });
  it('labels a next tier the account already claimed as no gold (#2937)', () => {
    const html = achievementRow(ach('rally'), stats({ longestRally: 12, achClaims: { rally: 2 } }), owned, { ...ON, rewardTier: 1, payableTier: 4 });
    expect(html).toContain('Kein Gold');
    expect(html).not.toContain('ach-gold');
    expect(html).not.toContain('data-claim=');
  });
});

describe('3179 achievement row: the quiet maxed row', () => {
  it('marks a maxed row with nothing to collect, and no other', () => {
    expect(achievementRow(ach('wins'), stats({ wins: 100000 }), owned, {})).toContain('class="achr is-max"');
    expect(achievementRow(ach('wins'), stats({ wins: 100000 }), owned, ON)).toContain('class="achr claimable"');
    expect(achievementRow(ach('wins'), stats({ wins: 20 }), owned, {})).not.toContain('is-max');
  });
});

describe('3319 achievement row: icon and description without a press', () => {
  const parts = (id: string, st: Partial<ProfileStats>, opts: Parameters<typeof achievementRow>[3] = {}) => {
    const html = achievementRow(ach(id), stats(st), owned, opts);
    const [row = '', more] = html.split('<div class="ach-more"');
    const text = (markup: string): string => markup.replace(/<[^>]*>/g, '');
    return { icons: html.match(/class="aic"/g)?.length ?? 0, inRow: row.includes('class="aic"'), desc: /<small class="ach-desc">(.*?)<\/small>/.exec(row)?.[1] ?? null, behind: more === undefined ? null : text('<' + more), toggle: html.includes('data-ach-toggle') };
  };

  it('a started row names what is counted; the detail holds only the next level', () => {
    const row = parts('wins', { wins: 3 });
    expect(row).toMatchObject({ icons: 1, inRow: true, toggle: true });
    expect(row.desc).toContain(ach('wins').name);
    expect(row.desc).toContain('3 / ');
    expect(row.behind).toContain(ach('wins').tiers[1]![1]);
    expect(row.behind).not.toContain('3 / ');
  });

  it('a first level repeats no title: the detail is the reward, and without one the row has no press target', () => {
    const withGold = parts('wins', {}, ON);
    expect(withGold.behind).not.toContain(ach('wins').tiers[0]![1]);
    expect(withGold.behind).toContain('+');
    expect(withGold.behind).not.toContain('·');
    expect(parts('wins', {})).toMatchObject({ inRow: true, toggle: false, behind: null });
  });

  it('a complete row has no description; its detail names what was counted', () => {
    const row = parts('wins', { wins: 100000 });
    expect(row).toMatchObject({ inRow: true, desc: null, toggle: true });
    expect(row.behind).toBe(ach('wins').name);
  });
});
