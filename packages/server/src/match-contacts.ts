/**
 * Contact of seats whose requests the match routes refused (rate limit, malformed body, join answers): kept in memory, never
 * dropped by a budget, merged into `seen` under the row lock by every path that decides (design 9.2, rule 9; 9.8, rule 20).
 * Only the latest time per ticket and account is kept. The routes flush it to the database on a timer and on close; an
 * entry leaves memory only after a flush stored it (or found no open ticket for it) and no newer contact arrived since.
 * Bound: at most `perAccount` tickets per account wait for a flush; an honest client plays one match at a time.
 */
export interface Contact { ticketId: string; accountId: string; at: number }

export class ContactLog {
  private readonly byTicket = new Map<string, Map<string, number>>();
  private readonly perAccount = new Map<string, number>();
  constructor(private readonly maxPerAccount: number) {}

  /** Notes a contact; false when the account already has `maxPerAccount` other tickets waiting for a flush. */
  note(ticketId: string, accountId: string, at: number): boolean {
    const seats = this.byTicket.get(ticketId), prev = seats?.get(accountId);
    if (prev !== undefined) { if (at > prev) seats!.set(accountId, at); return true; }
    const n = this.perAccount.get(accountId) ?? 0;
    if (n >= this.maxPerAccount) return false;
    this.perAccount.set(accountId, n + 1);
    if (seats) seats.set(accountId, at); else this.byTicket.set(ticketId, new Map([[accountId, at]]));
    return true;
  }

  /** The waiting contacts of one ticket, `[accountId, at]`. */
  readonly of = (ticketId: string): [string, number][] => [...(this.byTicket.get(ticketId) ?? [])];

  /** Every waiting contact, for a flush. */
  entries(): Contact[] {
    const out: Contact[] = [];
    for (const [ticketId, seats] of this.byTicket) for (const [accountId, at] of seats) out.push({ ticketId, accountId, at });
    return out;
  }

  /** Forgets contacts a flush handled, unless a newer contact of the same seat arrived meanwhile. */
  done(handled: readonly Contact[]): void {
    for (const c of handled) {
      const seats = this.byTicket.get(c.ticketId);
      if (seats?.get(c.accountId) !== c.at) continue;
      seats.delete(c.accountId);
      if (!seats.size) this.byTicket.delete(c.ticketId);
      const n = (this.perAccount.get(c.accountId) ?? 1) - 1;
      if (n > 0) this.perAccount.set(c.accountId, n); else this.perAccount.delete(c.accountId);
    }
  }

  get size(): number { let n = 0; for (const seats of this.byTicket.values()) n += seats.size; return n; }
}
