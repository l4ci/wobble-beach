import type { TurnConfig } from './config';
import type { RelayMonthStore } from './relay-month-store';
import { createTurnCredentials, type TurnLimit, type TurnRefusal } from './turn-credentials';

export type RelayName = 'cloudflare' | 'own';
/** For the admin screen (#3007). `cloudflare`: what Cloudflare's relay does, also after ours took over; null: not set up. `ownSingles`: see `issue`; counted since `since`. */
export interface RelayStatus { active: RelayName | null; cloudflare: 'starting' | 'ok' | 'failing' | 'no-key' | 'used-up' | null; ownSingles: number; since: number }

/**
 * The relay players get access to (#3004). With Cloudflare and our own relay set up, new access comes from our own one while Cloudflare's is not
 * available: at the monthly limit, after a failure, and until the stored sum is read. Access that is out stays valid. Each relay keeps its own
 * limits, and only Cloudflare's counts for the month. `createCloudflareAccess` asks Cloudflare again after a pause.
 */
export function createRelayAccess(turn: TurnConfig | undefined, now: () => number, onRefused?: (reason: TurnRefusal, count: number, limit: TurnLimit | undefined, relay: RelayName) => void, occupancy?: () => number | undefined, months?: RelayMonthStore) {
  const since = now();
  let refusals = 0, ownSingles = 0;
  const refused = (relay: RelayName) => (reason: TurnRefusal, count: number, limit?: TurnLimit) => { refusals++; onRefused?.(reason, count, limit, relay); };
  // `occupancy` is coturn's own count: it says nothing about Cloudflare.
  const main = createTurnCredentials(turn, now, refused(turn?.cloudflare ? 'cloudflare' : 'own'), turn?.cloudflare ? undefined : occupancy, months);
  const own = turn?.cloudflare && turn.fallback && createTurnCredentials(turn.fallback, now, refused('own'), occupancy);
  const noKey = !!turn?.cloudflare && !(turn.cloudflare.keyId && turn.cloudflare.keySecret);
  const active = () => own && main.state() !== 'ok' ? own : main;
  let last: typeof main = main;
  /** The relay that gives new access now; null without one. */
  const provider = (): RelayName | null => turn?.cloudflare && active() === main ? 'cloudflare' : own || (turn?.secret && turn.urls.length) ? 'own' : null;
  return {
    ...main,
    prune(): void { main.prune(); own?.prune(); },
    /** From the room sweep. */
    count(): void {
      main.count();
      const next = active();
      if (next !== last) console.info(JSON.stringify({ event: 'relay-provider', relay: next === main ? 'cloudflare' : 'own' }));
      last = next;
    },
    state: () => { const state = main.state(); return own && (state === 'failing' || state === 'used-up') ? 'fallback' as const : state; },
    provider,
    status: (): RelayStatus => ({ active: provider(), cloudflare: noKey ? 'no-key' : main.state() ?? null, ownSingles, since }),
    whenReady: (...args: Parameters<typeof main.whenReady>) => { active().whenReady(...args); },
    issue(...args: Parameters<typeof main.issue>) {
      const relay = active(), before = refusals, ice = relay.issue(...args);
      if (ice || !own || relay !== main || refusals !== before) return ice;
      // Nothing ready at Cloudflare and no limit in the way: our own relay serves this request.
      const single = own.issue(...args);
      if (single) ownSingles++;
      return single;
    },
  };
}
