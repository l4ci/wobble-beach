import { describe, expect, it } from 'vitest';
import { ACH_TIERS } from '@wobble/shared/match';
import { accountClaims, decideClaim, reportedTiers, type ClaimInput } from '../src/achievement-claims';
import { NOTHING_LOOKED_UP } from '../src/achievement-progress';
import { memoryLedgerStore, postEntries } from '../src/ledger';
import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { achievementGoldContract } from './achievement-gold-contract';

// The contract of #2937 on the memory store, and the 505 gold limit against claims booked before the amounts changed.
let ledger = memoryLedgerStore();
achievementGoldContract('memory', () => {
  ledger = memoryLedgerStore();
  const { store, auth } = memoryWorld(undefined, ledger, {}, { economyLive: true });
  return accountHarness(store, auth);
}, async rows => { for (const e of rows) ledger.post(e.accountId, e.profileId, (entries, balance) => postEntries(null, entries, balance, [e])); });

describe('2937 the limit of the reported achievements', () => {
  const NO_ROW = { baseline: null, progress: null };
  /** `gold` in rows of 10, the new amount of a reactions tier, beside a counted tier and one paid at the amount before the release. */
  const booked = (gold: number) => accountClaims([...Array.from({ length: gold / 10 }, () => ({ ticketId: 'achievement:reactions:1', gold: 10 })),
    { ticketId: 'achievement:games:4', gold: 200 }, { ticketId: 'achievement:coconuts:3', gold: 100 }], []);
  const decide = (input: Pick<ClaimInput, 'id' | 'tier'>, gold: number) => decideClaim({ profileId: 'p1', requestId: 'r', at: 1, ...input }, {
    prior: null, holdsProfile: true, facts: () => ({ row: NO_ROW, found: NOTHING_LOOKED_UP, claims: booked(gold), purchased: [] }),
  }).kind;

  it('counts only gold booked at the new amounts and never pays past 505', () => {
    expect(booked(480).reportedGold).toBe(480);
    expect(decide({ id: 'sun', tier: 1 }, 480)).toBe('ok');
    expect(decide({ id: 'sun', tier: 1 }, 490)).toBe('unpaid');
    expect(decide({ id: 'reactions', tier: 2 }, 490)).toBe('ok');
    expect(decide({ id: 'reactions', tier: 2 }, 500)).toBe('unpaid');
  });

  it('offers no more tiers than the limit leaves', () => {
    const at = (gold: number) => reportedTiers(booked(gold), NO_ROW);
    expect(at(480)).toMatchObject({ sun: 1, reactions: 3, replays: 2 });
    expect(at(490)).toMatchObject({ sun: 0, reactions: 2, replays: 1 });
    expect(at(500)).toMatchObject({ sun: 0, reactions: 1, replays: 0, coconuts: 3 });
    expect(at(20)).not.toHaveProperty('zero');
    expect(ACH_TIERS.filter(a => a.id in at(20))).toHaveLength(19);
  });
});
