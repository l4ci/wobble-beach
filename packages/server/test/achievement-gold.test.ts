import { describe, expect, it } from 'vitest';
import { ACH_TIERS } from '@wobble/shared/match';
import { accountClaims, decideClaim, reportedTiers, type ClaimInput } from '../src/achievement-claims';
import { NOTHING_LOOKED_UP } from '../src/achievement-progress';
import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { achievementGoldContract } from './achievement-gold-contract';

// The contract of #2937 on the memory store, and the 505 gold limit against claims booked before the amounts changed.
achievementGoldContract('memory', () => { const { store, auth } = memoryWorld(undefined, undefined, {}, { economyLive: true }); return accountHarness(store, auth); });

describe('2937 the limit of the reported achievements', () => {
  const booked = (gold: number) => accountClaims([{ ticketId: 'achievement:reactions:1', gold }, { ticketId: 'achievement:games:4', gold: 200 }], []);
  const decide = (input: Pick<ClaimInput, 'id' | 'tier'>, gold: number) => decideClaim({ profileId: 'p1', requestId: 'r', at: 1, ...input }, {
    prior: null, holdsProfile: true, facts: () => ({ row: { baseline: null, progress: null }, found: NOTHING_LOOKED_UP, claims: booked(gold), purchased: [] }),
  }).kind;

  it('counts gold booked at the earlier amounts and never pays past 505', () => {
    expect(decide({ id: 'sun', tier: 1 }, 480)).toBe('ok');
    expect(decide({ id: 'sun', tier: 1 }, 481)).toBe('unpaid');
    expect(decide({ id: 'reactions', tier: 2 }, 495)).toBe('ok');
    expect(decide({ id: 'reactions', tier: 2 }, 496)).toBe('unpaid');
  });

  it('shows no more gold than the limit leaves', () => {
    const at = (gold: number) => reportedTiers(booked(gold));
    expect(at(480)).toMatchObject({ sun: 1, reactions: 4, replays: 4 });
    expect(at(490)).toMatchObject({ sun: 0, reactions: 4, replays: 4 });
    expect(at(505)).toMatchObject({ sun: 0, reactions: 1, replays: 0 });
    expect(at(20)).not.toHaveProperty('zero');
    expect(ACH_TIERS.filter(a => a.id in at(20))).toHaveLength(19);
  });
});
