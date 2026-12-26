import { createHmac } from 'node:crypto';
import type { IceServerEntry } from '@wobble/shared';
import { TURN_ADDRESS_WINDOW_MS, TURN_TTL_SECONDS, TURN_ADDRESSES_PER_NETWORK, TURN_ADDRESSES_TOTAL, TURN_RELAY_ALLOCATIONS_MAX, TURN_REQUESTS_PER_ADDRESS, type TurnConfig } from './config';
import { signalSocketKey } from './client-ip';

export type TurnRefusal = 'address' | 'global';
/** Which limit refused an `address`; for the server log only, the client gets the reason alone. */
export type TurnLimit = 'requests' | 'network';
interface Issued { address: string; expiresAt: number }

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

/** Live coturn usernames survive room/seat deletion: leaving must never refund an allocation budget. */
export function createTurnCredentials(config: TurnConfig | undefined, now: () => number, onRefused?: (reason: TurnRefusal, count: number, limit?: TurnLimit) => void, occupancy?: () => number | undefined) {
  const live = new Map<string, Issued>();
  const requests = requestLedger();
  let refusals = 0;
  const prune = () => {
    const time = now();
    for (const [username, issued] of live) if (issued.expiresAt <= time) live.delete(username);
    requests.prune(time);
  };
  return {
    prune,
    issue(address: string | undefined, cached?: string, requested?: string): IceServerEntry[] | undefined {
      if (!address || !config?.secret || !config.urls.length) return undefined;
      prune();
      const time = now();
      const refuse = (reason: TurnRefusal, ...limit: TurnLimit[]) => { onRefused?.(reason, ++refusals, ...limit); return undefined; };
      if (requests.count(address) >= TURN_REQUESTS_PER_ADDRESS) return refuse('address', 'requests');
      let username: string | undefined;
      // A live seat keeps its own credential in preference to a client hint; a reload or the other player behind the address has neither.
      for (const candidate of [cached, requested, ...[...live].filter(([, i]) => i.address === address).map(([name]) => name)]) {
        const issued = candidate === undefined ? undefined : live.get(candidate);
        if (issued?.address === address && issued.expiresAt - time >= TURN_TTL_SECONDS * 500) { username = candidate; break; }
      }
      if (!username) {
        const addresses = new Set([...live.values()].map(i => i.address)), network = networkOf(address);
        if (!addresses.has(address) && [...addresses].filter(a => networkOf(a) === network).length >= TURN_ADDRESSES_PER_NETWORK) return refuse('address', 'network');
        // coturn lets allocations refresh past credential expiry, so the ledger undercounts; trust the relay's own count when known.
        const relayFull = (occupancy?.() ?? 0) >= TURN_RELAY_ALLOCATIONS_MAX;
        if (!addresses.has(address) && (relayFull || addresses.size >= TURN_ADDRESSES_TOTAL)) return refuse('global');
        const expires = Math.floor(time / 1000) + TURN_TTL_SECONDS;
        // coturn strips the numeric timestamp when enforcing user-quota. Keep the
        // keyed address identity stable so renewal cannot accumulate more allocations.
        const quotaIdentity = createHmac('sha256', config.secret).update('turn-quota:').update(address).digest('hex').slice(0, 32);
        username = `${expires}:${quotaIdentity}`;
        live.set(username, { address, expiresAt: expires * 1000 });
      }
      requests.add(address, time);
      return [{ urls: [...config.urls], username, credential: createHmac('sha1', config.secret).update(username).digest('base64') }];
    },
  };
}
