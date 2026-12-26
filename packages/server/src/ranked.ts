import { randomBytes } from 'node:crypto';
import { MATCH_TICKET_TTL_MS, rankedRules, type MatchDeclared, type MatchTicket, type RankedMode } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import { ticketOf, type MatchStore } from './match-store';

/** How long a pass lives: the client sends `ranked` right after it takes one. */
export const RANKED_PASS_TTL_MS = 60_000;

/** What an account proved over HTTP when it took a pass: the session and device to act under, and its own claim for the ticket. */
export interface RankedEntry {
  accountId: string;
  proof: AccountProof;
  device: string;
  profileId: string | null;
  declared: MatchDeclared;
  version: string;
  /** The queue this pass opens and the rules of its ticket (#2926), fixed here: the socket's `ranked` message names no mode. */
  mode: RankedMode;
  expiresAt: number;
}

export interface RankedOptions {
  now(): number;
  store: MatchStore;
  newId(): string;
  newSeed(): number;
  serverVersion: string;
  maxOpen: number;
  /** One line per failure, never a secret, address or token. */
  log(line: string): void;
}

export type RankedIssue = { tickets: [MatchTicket, MatchTicket] } | { error: 'ranked-failed' };

/**
 * The server side of the ranked queue (#1330). The signal socket carries no account, so an account takes a pass over HTTP
 * (`pass`), the socket redeems it once (`redeem`), and the server issues the ticket of two redeemed accounts itself
 * (`issue`): a ranked ticket is a server fact no client can ask for.
 */
export interface Ranked {
  /** A fresh single-use pass for `entry`; it revokes this account's older live pass. */
  pass(entry: Omit<RankedEntry, 'expiresAt'>): { pass: string; expiresAt: number };
  /** The entry behind `pass`, consumed; null for an unknown, used or expired pass. */
  redeem(pass: string): RankedEntry | null;
  /** Issues one ranked ticket for `host` with `guest` bound as seat 1, in one store step; the queue paired two passes of one mode. Never throws. */
  issue(host: RankedEntry, guest: RankedEntry): Promise<RankedIssue>;
  /** Voids a ticket `issue` returned whose pairing broke before either seat saw it (#1363). Never throws. */
  void(ticketId: string): Promise<void>;
}

export function createRanked({ now, store, newId, newSeed, serverVersion, maxOpen, log }: RankedOptions): Ranked {
  const passes = new Map<string, RankedEntry>();
  /** Account -> its one live pass. */
  const live = new Map<string, string>();
  const prune = (): void => {
    for (const [pass, e] of passes) if (e.expiresAt <= now()) { passes.delete(pass); if (live.get(e.accountId) === pass) live.delete(e.accountId); }
  };
  const failed = (why: string): RankedIssue => { log(`ranked ticket failed: ${why}`); return { error: 'ranked-failed' }; };
  return {
    pass(entry) {
      prune();
      const older = live.get(entry.accountId);
      if (older !== undefined) passes.delete(older);
      const pass = randomBytes(16).toString('base64url');
      const expiresAt = now() + RANKED_PASS_TTL_MS;
      passes.set(pass, { ...entry, expiresAt });
      live.set(entry.accountId, pass);
      return { pass, expiresAt };
    },
    redeem(pass) {
      prune();
      const e = passes.get(pass);
      if (!e) return null;
      passes.delete(pass);
      if (live.get(e.accountId) === pass) live.delete(e.accountId);
      return e;
    },
    async issue(host, guest) {
      try {
        const at = now();
        // One store operation: a refusal of either seat (session, profile, cap) stores nothing, so no orphan ticket stays behind.
        const issued = await store.issueRanked(
          { proof: host.proof, device: host.device, profileId: host.profileId, declared: host.declared },
          { proof: guest.proof, device: guest.device, profileId: guest.profileId, declared: guest.declared },
          { id: newId(), ranked: true, mode: 'online', rules: rankedRules(host.mode), seed: newSeed(), initialFrame: 0, version: serverVersion,
            issuedAt: at, expiresAt: at + MATCH_TICKET_TTL_MS, profileId: host.profileId, declared: host.declared },
          at, maxOpen);
        if (issued.kind !== 'ok') return failed(`issue ${issued.kind}`);
        return { tickets: [ticketOf(issued.ticket, 0), ticketOf(issued.ticket, 1)] };
      } catch (e) {
        return failed(e instanceof Error ? `${e.name} ${(e as { code?: unknown }).code ?? ''}`.trim() : 'unknown');
      }
    },
    async void(ticketId) {
      try { await store.voidOpen(ticketId, now()); } catch (e) { log(`ranked ticket void failed: ${e instanceof Error ? e.name : 'unknown'}`); }
    },
  };
}
