import { createHmac } from 'node:crypto';
import type { IceServerEntry } from '@wobble/shared';
import { TURN_ADDRESS_WINDOW_MS, TURN_TTL_SECONDS, TURN_ADDRESSES_TOTAL, TURN_RELAY_ALLOCATIONS_MAX, TURN_REQUESTS_PER_ADDRESS, type TurnConfig } from './config';

export type TurnRefusal = 'address' | 'global';
interface Issued { address: string; expiresAt: number }

/** Live coturn usernames survive room/seat deletion: leaving must never refund an allocation budget. */
export function createTurnCredentials(config: TurnConfig | undefined, now: () => number, onRefused?: (reason: TurnRefusal, count: number) => void, occupancy?: () => number | undefined) {
  const live = new Map<string, Issued>();
  const requestedAt = new Map<string, number[]>();
  let refusals = 0;
  const prune = () => {
    const time = now();
    for (const [username, issued] of live) if (issued.expiresAt <= time) live.delete(username);
    for (const [address, times] of requestedAt) {
      const recent = times.filter(at => time - at < TURN_ADDRESS_WINDOW_MS);
      if (recent.length) requestedAt.set(address, recent); else requestedAt.delete(address);
    }
  };
  const liveAddress = (address: string) => [...live.values()].some(i => i.address === address);
  return {
    prune,
    issue(address: string | undefined, cached?: string, requested?: string): IceServerEntry[] | undefined {
      if (!address || !config?.secret || !config.urls.length) return undefined;
      prune();
      const time = now();
      const requests = requestedAt.get(address) ?? [];
      const refuse = (reason: TurnRefusal) => { onRefused?.(reason, ++refusals); return undefined; };
      if (requests.length >= TURN_REQUESTS_PER_ADDRESS) return refuse('address');
      let username: string | undefined;
      // A live seat keeps its own credential in preference to a client hint; a reload or the other player behind the address has neither.
      for (const candidate of [cached, requested, ...[...live].filter(([, i]) => i.address === address).map(([name]) => name)]) {
        const issued = candidate === undefined ? undefined : live.get(candidate);
        if (issued?.address === address && issued.expiresAt - time >= TURN_TTL_SECONDS * 500) { username = candidate; break; }
      }
      if (!username) {
        // coturn lets allocations refresh past credential expiry, so the ledger undercounts; trust the relay's own count when known.
        const relayFull = (occupancy?.() ?? 0) >= TURN_RELAY_ALLOCATIONS_MAX;
        if (!liveAddress(address) && (relayFull || new Set([...live.values()].map(i => i.address)).size >= TURN_ADDRESSES_TOTAL)) return refuse('global');
        const expires = Math.floor(time / 1000) + TURN_TTL_SECONDS;
        // coturn strips the numeric timestamp when enforcing user-quota. Keep the
        // keyed address identity stable so renewal cannot accumulate more allocations.
        const quotaIdentity = createHmac('sha256', config.secret).update('turn-quota:').update(address).digest('hex').slice(0, 32);
        username = `${expires}:${quotaIdentity}`;
        live.set(username, { address, expiresAt: expires * 1000 });
      }
      requestedAt.set(address, [...requests, time]);
      return [{ urls: [...config.urls], username, credential: createHmac('sha1', config.secret).update(username).digest('base64') }];
    },
  };
}
