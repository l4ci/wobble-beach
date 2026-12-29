import type { VerifiedResult } from '@wobble/shared';
import { offRecordRules } from '@wobble/shared/match';
import type { StoredTicket, TicketPatch } from './match-store';
import type { EndingLimits } from './match-endings';
import { endingOf, heldPair, heldSeats, type HeldSeats, type PairRow } from './ending-counts';
import { ratingDecision } from './rating';
import { issuedBeforeOpening } from './issued-before-opening';

export type ClosingEffect =
  | { kind: 'rate'; result: VerifiedResult }
  | { kind: 'hold' | 'write-ticket' }
  | { kind: 'log'; why: string }
  | { kind: 'book'; result: VerifiedResult; held: HeldSeats | null; preopen: boolean }
  | { kind: 'quests' | 'progress'; result: VerifiedResult; held: HeldSeats | null }
  /**
   * A settled career ticket (#1725), after `write-ticket` so the closing ticket counts: books the first-win gold the profile
   * earned and was not paid, only while the economy is live. A loss books no gold of its own; an earlier win's waiting gold still goes.
   */
  | { kind: 'career' }
  /**
   * The invite reward check of the booked seats (#1703, `payoutIfDue`), the LAST effect of a settlement that booked: the reward
   * rows follow the match, streak and career rows of the closing in both stores (#2239). It is never part of the settlement:
   * PostgreSQL runs it after COMMIT in a transaction of its own, because the inviter holds no seat of the ticket and its rows lie
   * outside the ticket's lock order; memory has no transaction and runs it in place. A fault is logged and closes nothing back.
   */
  | { kind: 'referral'; accounts: string[] };

/**
 * The policy of one ticket write. Prepare its ending count first, then pass the pair INCLUDING that ending to `effects`.
 * PostgreSQL prepares the count in its transaction; memory stages it until `write-ticket`, so a failed rating publishes
 * neither the ticket nor its count. The returned effects are data, in the order both stores run them: the adapters supply only
 * their storage operations (#2239). PostgreSQL defers `log` and `referral` until after COMMIT, keeping their relative order.
 * `openedAt` is the caller's open epoch timestamp, held stable through closing; each reward effect carries its own eligibility.
 */
export function ticketClosing(t: StoredTicket, p: TicketPatch, lim: EndingLimits, openedAt: number | null = null) {
  const preopen = issuedBeforeOpening(t.issuedAt, openedAt);
  return {
    ending: endingOf(t, p),
    effects(pair: PairRow | null): ClosingEffect[] {
      const rating = offRecordRules(t.rules) ? null : ratingDecision(t, p, heldPair(pair, t, p, lim)), effects: ClosingEffect[] = [];
      if (rating?.kind === 'rate') effects.push({ kind: 'rate', result: rating.result });
      else if (rating?.kind === 'hold') effects.push({ kind: 'hold' });
      effects.push({ kind: 'write-ticket' });
      if (rating && rating.kind !== 'rate') effects.push({ kind: 'log', why: rating.why });
      if (p.status === 'settled' && p.result) {
        const held = heldSeats(pair, t, p, lim);
        effects.push({ kind: 'book', result: p.result, held, preopen });
        const special = offRecordRules(t.rules);
        if (special && !t.rules.run) return effects;   // a playtest (#2982) pays gold and XP; besides those only `goldearned` moves, through the lifetime gold
        // Preopen seats credit neither store. Each effect carries the decision, independent of the credit order.
        for (const kind of ['progress', 'quests'] as const) effects.push({ kind, result: p.result, held: preopen ? [true, true] : held });
        if (special) return effects;   // a match of a Bonus Run (#2976) counts for quests and achievements (#3099), never for an invitation
        if (t.career && t.mode === 'bot') effects.push({ kind: 'career' });
        effects.push({ kind: 'referral', accounts: [...new Set([t.accountId, t.opponentAccountId].filter((a): a is string => a !== null))] });
      }
      return effects;
    },
  };
}
