import { createHmac } from 'node:crypto';
import type { IceServerEntry } from '@wobble/shared';
import { CLOUDFLARE_REUSE_SECONDS, RELAY_BYTES_PER_SECOND, SEAT_HOLD_MS, TURN_SEATS_PER_ADDRESS, TURN_SEATS_PER_NETWORK, TURN_SEATS_TOTAL, TURN_ADDRESS_WINDOW_MS, TURN_TTL_SECONDS, TURN_ADDRESSES_PER_NETWORK, TURN_ADDRESSES_TOTAL, TURN_RELAY_ALLOCATIONS_MAX, TURN_REQUESTS_PER_ADDRESS, type TurnConfig } from './config';
import { signalSocketKey } from './client-ip';
import { createCloudflareAccess, type RelayAccess } from './cloudflare-turn';
import { createRelayBudget } from './relay-budget';
import { memoryRelayMonthStore, type RelayMonthStore } from './relay-month-store';

export type TurnRefusal = 'address' | 'global';
/** Which limit refused; `budget`: the traffic of the month (`relay-budget.ts`); `seats`: Cloudflare only. For the server log only, the client gets the reason alone. */
export type TurnLimit = 'requests' | 'network' | 'budget' | 'seats';
/** `heldAt`: when a seat last used it; read only for Cloudflare. */
interface Issued extends RelayAccess { address: string; heldAt: number }
/**
 * A seat with relay access. A socket that went without a `leave` says nothing about the match between the two players, so such a seat has two ends:
 * `countUntil`, when it stops counting for the limits and the month, and `until`, when its access may be ended.
 */
interface Seat { address: string; countUntil?: number; until?: number }

/** Requests per address within the rolling window. One queue in time order holds all of them, so dropping the old ones reads only those and the oldest one that stays. */
function requestLedger() {
  const queue: { address: string; at: number }[] = [], counts = new Map<string, number>();
  let head = 0;
  return {
    count: (address: string) => counts.get(address) ?? 0,
    add(address: string, at: number) { queue.push({ address, at }); counts.set(address, (counts.get(address) ?? 0) + 1); },
    prune(time: number) {
      for (let oldest = queue[head]; oldest && time - oldest.at >= TURN_ADDRESS_WINDOW_MS; oldest = queue[++head]) {
        const left = counts.get(oldest.address)! - 1;
        if (left) counts.set(oldest.address, left); else counts.delete(oldest.address);
      }
      if (head * 2 > queue.length) { queue.splice(0, head); head = 0; }   // moves fewer entries than were dropped
    },
  };
}

/** The IPv6 /56 of a budget address (`clientKey`, a /64); an IPv4 address is its own network. */
const networkOf = (address: string): string => signalSocketKey(address.replace(/::\/64$/, '::'));

/** An access of our coturn: it checks the signature itself, so there is no call. */
function signedAccess(secret: string, address: string, time: number): RelayAccess {
  const expires = Math.floor(time / 1000) + TURN_TTL_SECONDS;
  // coturn strips the numeric timestamp when enforcing user-quota. Keep the
  // keyed address identity stable so renewal cannot accumulate more allocations.
  const quotaIdentity = createHmac('sha256', secret).update('turn-quota:').update(address).digest('hex').slice(0, 32);
  const username = `${expires}:${quotaIdentity}`;
  return { username, credential: createHmac('sha1', secret).update(username).digest('base64'), expiresAt: expires * 1000 };
}

/** Live coturn usernames survive room/seat deletion: leaving must never refund an allocation budget. */
export function createTurnCredentials(config: TurnConfig | undefined, now: () => number, onRefused?: (reason: TurnRefusal, count: number, limit?: TurnLimit) => void, occupancy?: () => number | undefined, months: RelayMonthStore = memoryRelayMonthStore()) {
  const cloudflare = config?.cloudflare && createCloudflareAccess(config.cloudflare, now);
  const budget = cloudflare && createRelayBudget(now, months);
  const seats = new Map<string, Seat>();
  const counts = (seat: Seat) => (seat.countUntil ?? Infinity) > now();
  /** The addresses of the seats that count, without seat `except`. */
  const counted = (except?: string) => [...seats].filter(([key, seat]) => key !== except && counts(seat)).map(([, seat]) => seat.address);
  const reuseMs = (cloudflare ? CLOUDFLARE_REUSE_SECONDS : TURN_TTL_SECONDS / 2) * 1000;
  const live = new Map<string, Issued>();
  const requests = requestLedger();
  let refusals = 0;
  const prune = () => {
    const time = now();
    for (const [username, issued] of live) {
      const left = cloudflare && time - issued.heldAt >= TURN_TTL_SECONDS * 1000;   // a Cloudflare access outlives the match: end it with the last seat
      if (left) cloudflare.revoke(issued);
      if (left || issued.expiresAt <= time) live.delete(username);
    }
    requests.prune(time);
  };
  /** The access `address` can use again. A live seat keeps its own in preference to a client hint; a reload or the other player behind the address has neither. */
  function reusable(address: string, ...hints: (string | undefined)[]): Issued | undefined {
    const time = now();
    for (const candidate of [...hints, ...[...live].filter(([, i]) => i.address === address).map(([name]) => name)]) {
      const issued = candidate === undefined ? undefined : live.get(candidate);
      if (issued?.address === address && issued.expiresAt - time >= reuseMs) return issued;
    }
    return undefined;
  }
  /** Why `address` gets nothing now; `found`: it already holds an access. */
  function refusal(address: string, found: boolean, seat?: string): [TurnRefusal, ...TurnLimit[]] | undefined {
    if (cloudflare) {
      if (budget?.stopped() !== false) return ['global', 'budget'];
      const taken = counted(seat), network = networkOf(address);
      if (taken.filter(a => a === address).length >= TURN_SEATS_PER_ADDRESS || taken.filter(a => networkOf(a) === network).length >= TURN_SEATS_PER_NETWORK) return ['address', 'seats'];
      if (taken.length >= TURN_SEATS_TOTAL) return ['global', 'seats'];
    }
    if (requests.count(address) >= TURN_REQUESTS_PER_ADDRESS) return ['address', 'requests'];
    const addresses = new Set([...live.values()].map(i => i.address)), network = networkOf(address);
    if (found || addresses.has(address)) return undefined;
    if ([...addresses].filter(a => networkOf(a) === network).length >= TURN_ADDRESSES_PER_NETWORK) return ['address', 'network'];
    // coturn lets allocations refresh past credential expiry, so the ledger undercounts; trust the relay's own count when known.
    const relayFull = (occupancy?.() ?? 0) >= TURN_RELAY_ALLOCATIONS_MAX;
    return relayFull || addresses.size >= TURN_ADDRESSES_TOTAL ? ['global'] : undefined;
  }
  return {
    prune,
    /** Cloudflare only: whether it gives access. */
    state: () => budget?.stopped() ? 'used-up' as const : budget && budget.stopped() === undefined ? 'starting' as const : cloudflare?.state(),
    /** Seats with relay access from Cloudflare that count now. */
    seats: () => counted().length,
    /** Stores what the estimate still holds, when the server stops. */
    close: async (): Promise<void> => { await budget?.close(); },
    /** Somebody is in a room: have access ready before a pair asks. */
    prepare(): void { cloudflare?.refill(); },
    /** A player left the room of these seats. */
    leave(...keys: string[]): void { for (const key of keys) seats.delete(key); },
    /** The room of these seats is gone; a lost seat keeps its access and stops counting soon. */
    drop(...keys: string[]): void { for (const key of keys) { const seat = seats.get(key); if (seat?.until === undefined) seats.delete(key); else seat.countUntil ??= now() + SEAT_HOLD_MS; } },
    /** A socket of these seats is gone and the match may go on, for `longestMs` at most. They count while a player is still `connected`, or for `SEAT_HOLD_MS`. */
    lost(connected: boolean, longestMs: number, ...keys: string[]): void {
      const time = now();
      for (const key of keys) { const seat = seats.get(key); if (seat) { seat.until = time + longestMs; seat.countUntil = connected ? undefined : time + SEAT_HOLD_MS; } }
    },
    /** Both players are in the room again. */
    back(...keys: string[]): void { for (const key of keys) { const seat = seats.get(key); if (seat) { delete seat.until; delete seat.countUntil; } } },
    /** From the room sweep: counts the seats with access and what each may still use. */
    count(): void {
      if (!cloudflare || !budget) return;
      const time = now();
      for (const [key, { until }] of seats) if (until !== undefined && until <= time) seats.delete(key);
      let reserve = 0;
      for (const issued of live.values()) {
        const own = [...seats.values()].filter(seat => seat.address === issued.address);
        if (own.length) issued.heldAt = time;
        const ends = own.length ? own.map(seat => seat.until ?? Infinity) : [issued.heldAt + TURN_TTL_SECONDS * 1000];
        for (const end of ends) reserve += Math.max(0, Math.min(end, issued.expiresAt) - time) / 1000 * RELAY_BYTES_PER_SECOND;
      }
      budget.count(counted().length, reserve);
      cloudflare.tick();
    },
    /** Runs `then` when `issue` can answer: at once, unless a new access is on its way from Cloudflare. */
    whenReady(address: string | undefined, seat: string, then: () => void): void {
      if (!cloudflare || !address || reusable(address) || refusal(address, false, seat)) then(); else cloudflare.whenReady(then);
    },
    issue(address: string | undefined, cached?: string, requested?: string, seat?: string): IceServerEntry[] | undefined {
      if (!address || !config?.urls.length || !(config.secret || cloudflare)) return undefined;
      prune();
      const time = now(), found = reusable(address, cached, requested), refused = refusal(address, found !== undefined, seat);
      if (refused) { const [reason, ...limit] = refused; onRefused?.(reason, ++refusals, ...limit); return undefined; }
      const access = found ?? (cloudflare ? cloudflare.take() : signedAccess(config.secret, address, time));
      if (!access) return undefined;
      if (!found) live.set(access.username, { ...access, address, heldAt: time });
      if (cloudflare && seat !== undefined) seats.set(seat, { address });
      requests.add(address, time);
      return [{ urls: [...config.urls], username: access.username, credential: access.credential }];
    },
  };
}
