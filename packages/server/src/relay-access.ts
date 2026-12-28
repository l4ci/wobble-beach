import type { TurnConfig } from './config';
import type { RelayMonthStore } from './relay-month-store';
import { createTurnCredentials, type TurnLimit, type TurnRefusal } from './turn-credentials';

/**
 * The relay players get access to (#3004). With Cloudflare and our own relay set up, new access comes from our own one while Cloudflare's is not
 * available: at the monthly limit, after a failure, and until the stored sum is read. Access that is out stays valid. Each relay keeps its own
 * limits, and only Cloudflare's counts for the month. `createCloudflareAccess` asks Cloudflare again after a pause.
 */
export function createRelayAccess(turn: TurnConfig | undefined, now: () => number, onRefused?: (reason: TurnRefusal, count: number, limit?: TurnLimit) => void, occupancy?: () => number | undefined, months?: RelayMonthStore) {
  const main = createTurnCredentials(turn, now, onRefused, occupancy, months);
  const own = turn?.cloudflare && turn.fallback && createTurnCredentials(turn.fallback, now, onRefused, occupancy);
  const active = () => own && main.state() !== 'ok' ? own : main;
  let last: typeof main = main;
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
    /** The relay that gives new access now; null without one. */
    provider: (): 'cloudflare' | 'own' | null => turn?.cloudflare && active() === main ? 'cloudflare' : own || (turn?.secret && turn.urls.length) ? 'own' : null,
    whenReady: (...args: Parameters<typeof main.whenReady>) => { active().whenReady(...args); },
    issue: (...args: Parameters<typeof main.issue>) => active().issue(...args),
  };
}
