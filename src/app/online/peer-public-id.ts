import type { TicketClient } from './match-ticket';

/**
 * The other seat's hello public id once the server confirmed it for that seat's account (#2370). The hello id is a peer claim: a
 * manipulated client could send a stranger's id. Only a confirmed id links the other name in a replay; without a ticket, a claim,
 * an answer or a confirmation the name stays unlinked.
 */
export interface PeerPublicId {
  /** Starts the check of a new match and forgets the last one; resolves once its answer is in (tests). Never fails. */
  check(ticketId: string | null, claim: string | undefined): Promise<void>;
  /** The confirmed id of the match checked last; null until confirmed, or never. */
  confirmed(): string | null;
}

export function createPeerPublicId(client: Pick<TicketClient, 'publicId'> | null): PeerPublicId {
  let round = 0, confirmed: string | null = null;
  return {
    async check(ticketId, claim) {
      const mine = ++round;
      confirmed = null;
      if (!client || ticketId === null || claim === undefined) return;
      try {
        const reply = await client.publicId(ticketId, { publicId: claim });
        if (mine === round && reply.ok && reply.body.confirmed) confirmed = claim;
      } catch { /* no answer: the name stays unlinked */ }
    },
    confirmed: () => confirmed,
  };
}
