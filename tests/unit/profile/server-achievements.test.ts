import { describe, expect, it } from 'vitest';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import { ACH } from '../../../src/data/achievements';
import { achStatus, achTier } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';
import { asServerCounts } from '../../../src/profile/server-counts';
import { joinReported, serverClaimCount, serverMeasured, serverUnlockGold, type JoinedRewards } from '../../../src/profile/server-achievements';
import { achievementRow } from '../../../src/ui/components/achievement-row';
import { t } from '../../../src/i18n';

// #2937: the list, the badge and the unlock notices of a profile the server pays show what the server really pays.
const def = (id: string) => ACH.find(a => a.id === id)!;
const NONE = { wardrobe: 0, sets: 0 };
const counts = { rally: 12, comebacks: 0, clean: 24, tours: 0, goldearned: 480, invites: 2, rematch: 0, runwins: 3 };
const reply = (over: Partial<AchievementRewardTiers> = {}): JoinedRewards => joinReported({
  tiers: { rally: 1, clean: 1, comebacks: 0, sun: 0, reactions: 0, games: 1 }, payableTiers: { rally: 4, clean: 3, comebacks: 3, sun: 0, reactions: 0, games: 4 },
  reported: { sun: 1, reactions: 4 }, counts, claimed: {}, ...over,
});
/** A device far ahead of the server: matches from before the release. */
const local = () => ({ ...newProfileStats(), longestRally: 60, comebacks: 20, cleanWins: 90, tournamentWins: 9, goldEarned: 30_000, linkJoins: ['a', 'b', 'c', 'd', 'e'], secret: { rematch: 1, sun: 10, reactions: 100 } });

describe('2937 the server\'s counts', () => {
  it('raise this device\'s numbers for exactly those the server measures, and leave the stored statistics alone', () => {
    const st = { ...newProfileStats(), secret: { sun: 10 } }, before = structuredClone(st), shown = asServerCounts(st, reply());
    expect(ACH.filter(a => serverMeasured(a.id)).map(a => a.id).sort()).toEqual(Object.keys(counts).sort());
    for (const [id, n] of Object.entries(counts)) expect(def(id).val(shown), id).toBe(n);
    expect(def('sun').val(shown)).toBe(10);
    expect(st).toEqual(before);
    expect(asServerCounts(st, null)).toBe(st);
    expect(asServerCounts(st, undefined)).toBe(st);
  });

  it('never take back a tier the player unlocked on this device', () => {
    const st = local(), shown = asServerCounts(st, reply());
    for (const id of Object.keys(counts)) expect(def(id).val(shown), id).toBe(def(id).val(st) > counts[id as keyof typeof counts] ? def(id).val(st) : counts[id as keyof typeof counts]);
    expect(ACH.map(a => achTier(a, shown) >= achTier(a, st))).not.toContain(false);
  });

  it('open the tiers the server pays in the badge, less every tier the account claimed', () => {
    const open = (r: AchievementRewardTiers) => serverClaimCount(local(), NONE, r);
    expect(open(reply())).toBe(4);   // rally, clean, sun, reactions
    expect(open(reply({ claimed: { rally: 1, sun: 1 } }))).toBe(2);
    expect(serverClaimCount(newProfileStats(), NONE, reply()), 'expected the two the server measured on its own').toBe(2);
  });

  it('show the server\'s won run matches over the best run of this device, and name the gold of the next level at its last win (#3101)', () => {
    const st = { ...newProfileStats(), runBest: 2 };
    expect(def('runwins').val(asServerCounts(st, reply()))).toBe(3);
    expect(def('runwins').val(asServerCounts({ ...st, runBest: 6 }, reply()))).toBe(6);
    const at = (n: number) => serverUnlockGold('runwins', 2, reply({ counts: { ...counts, runwins: n } }));
    expect([at(8), at(9)]).toEqual([0, 50]);
  });

  it('keep an older server\'s reply as it was', () => {
    const old = joinReported({ tiers: { rally: 2 }, payableTiers: { rally: 2 } });
    expect(old).toMatchObject({ tiers: { rally: 2 }, payableTiers: { rally: 2 } });
    expect(achTier(def('rally'), asServerCounts(local(), old))).toBe(4);
  });
});

describe('2937 gold earned over the profiles of an account', () => {
  it('keeps the tier of a profile whose account claimed more on another one', () => {
    const st = { ...newProfileStats(), goldEarned: 510 };
    const seen = asServerCounts(st, reply({ claimed: { goldearned: 3 }, counts: { goldearned: 0 } }));
    expect(achTier(def('goldearned'), seen)).toBe(1);
  });
});

describe('2937 achievement rows of a server-paid profile', () => {
  const html = (id: string, r: AchievementRewardTiers) => achievementRow(def(id), asServerCounts(local(), r), NONE, { gold: true, claim: true, rewardTier: r.tiers[id] ?? 0, payableTier: r.payableTiers[id] ?? 0 });

  it('keeps the unlocked tiers, offers the gold the server counted and says that the rest waits', () => {
    const row = html('rally', reply());
    expect(row.match(/class="on"/g)).toHaveLength(achTier(def('rally'), local()));
    expect(row).toMatch(/data-claim="rally".*>20<\/span>/);
    expect(row).toContain(t('screens.ach.goldAgain'));
    expect(row).not.toContain(t('screens.ach.noGold'));
    const none = html('comebacks', reply());
    expect(none).not.toContain('locked');
    expect(none).not.toContain('data-claim');
    expect(none).toContain(t('screens.ach.goldKeepPlaying'));
    expect(html('reactions', reply())).toMatch(/data-claim="reactions".*>20<\/span>/);
  });

  it('says nothing about waiting once every unlocked tier was claimed', () => {
    const row = html('rally', reply({ claimed: { rally: 4 } }));
    expect(row).not.toContain('data-claim');
    expect(row).not.toContain('ach-reward-pending');
  });

  it('names no gold for a next tier another profile of the account claimed', () => {
    const r = reply({ claimed: { rally: 3 } }), st = asServerCounts({ ...newProfileStats(), longestRally: 12 }, r);
    const row = achievementRow(def('rally'), st, NONE, { gold: true, claim: true, rewardTier: 1, payableTier: 4 });
    expect(row).not.toContain('data-claim');
    expect(row).not.toContain('ach-gold');
    expect(row).toContain(t('screens.ach.noGold'));
    expect(achStatus(def('rally'), st)).toBe('progress');
  });
});

describe('2937 gold a frozen baseline could claim before the release', () => {
  it('shows the old amounts up to the frozen tier and the new ones above it', () => {
    const r = reply({ tiers: { reactions: 1 } });
    const row = achievementRow(def('reactions'), asServerCounts(local(), r), NONE, { gold: true, claim: true, rewardTier: r.tiers.reactions, payableTier: r.payableTiers.reactions, keptTier: r.kept?.reactions });
    expect(row).toMatch(/data-claim="reactions".*>30<\/span>/);   // 20 as before, then 10
  });
});

describe('2937 the gold an unlock notice names', () => {
  it.each([
    ['a counted tier', 'games', 2, reply(), 50],
    ['a counted tier without a reply', 'games', 2, null, 50],
    ['a reported tier', 'reactions', 3, reply(), 10],
    ['a reported tier past the limit', 'sun', 1, reply({ reported: { sun: 0 } }), 0],
    ['a reported tier without a reply', 'sun', 1, null, 0],
    ['a tier the account claimed', 'games', 2, reply({ claimed: { games: 2 } }), 0],
    ['a rally the server has not counted', 'rally', 3, reply(), 0],
    ['a rally the server counted', 'rally', 3, reply({ tiers: { rally: 3 } }), 100],
    ['a rally without a reply', 'rally', 3, null, 0],
    ['the clean win the server is one short of', 'clean', 2, reply(), 50],
    ['a comeback the server is behind on', 'comebacks', 2, reply(), 0],
    ['the first comeback', 'comebacks', 1, reply(), 20],
    ['lifetime gold the server has not paid', 'goldearned', 1, reply(), 0],
    ['lifetime gold the server paid', 'goldearned', 1, reply({ tiers: { goldearned: 1 } }), 20],
    ['invites the server does not know', 'invites', 1, reply(), 0],
    ['an unknown achievement', 'nope', 1, reply(), 0],
  ] as const)('%s', (_, id, tier, r, gold) => { expect(serverUnlockGold(id, tier, r)).toBe(gold); });
});
