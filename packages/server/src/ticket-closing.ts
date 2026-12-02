import type { VerifiedResult } from '@wobble/shared';
import type { StoredTicket, TicketPatch } from './match-store';
import type { EndingLimits } from './match-endings';
import { endingOf, heldPair, heldSeats, type HeldSeats, type PairRow } from './ending-counts';
import { ratingDecision } from './rating';

export type ClosingEffect =
  | { kind: 'rate'; result: VerifiedResult }
  | { kind: 'hold' | 'write-ticket' }
  | { kind: 'log'; why: string }
  | { kind: 'book' | 'quests' | 'progress'; result: VerifiedResult; held: HeldSeats | null }
  /**
   * A settled career ticket (#1725), after `write-ticket` so the closing ticket counts: books the first-win gold the profile
   * earned and was not paid, only while the economy is live. A loss books no gold of its own; an earlier win's waiting gold still goes.
   */
  | { kind: 'career' };

/**
 * The policy of one ticket write. Prepare its ending count first, then pass the pair INCLUDING that ending to `effects`.
 * PostgreSQL prepares the count in its transaction; memory stages it until `write-ticket`, so a failed rating publishes
 * neither the ticket nor its count. The returned effects are data: the adapters supply only their storage operations.
 */
export function ticketClosing(t: StoredTicket, p: TicketPatch, lim: EndingLimits) {
  return {
    ending: endingOf(t, p),
    effects(pair: PairRow | null): ClosingEffect[] {
      const rating = ratingDecision(t, p, heldPair(pair, t, p, lim)), effects: ClosingEffect[] = [];
      if (rating?.kind === 'rate') effects.push({ kind: 'rate', result: rating.result });
      else if (rating?.kind === 'hold') effects.push({ kind: 'hold' });
      effects.push({ kind: 'write-ticket' });
      if (rating && rating.kind !== 'rate') effects.push({ kind: 'log', why: rating.why });
      if (p.status === 'settled' && p.result) {
        const held = heldSeats(pair, t, p, lim);
        for (const kind of ['book', 'quests', 'progress'] as const) effects.push({ kind, result: p.result, held });
        if (t.career && t.mode === 'bot') effects.push({ kind: 'career' });
      }
      return effects;
    },
  };
}
