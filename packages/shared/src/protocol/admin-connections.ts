import { isAdminTimestamp } from './admin';
import { isConnectReportValue } from './connect-failure';

/** From this many reported connections on, the share over the relay counts as reliable. Below it, one match more or less moves it by over a point. */
export const ADMIN_MIN_CONNECTIONS = 100;
export const RELAY_NAMES = ['cloudflare', 'own'] as const;
/** What Cloudflare's relay does. `used-up`: the limit of the month is reached; `failing`: it gives no access; `starting`: not known yet; `no-key`: its key is missing in the settings, so the server never asks. */
export const CLOUDFLARE_STATES = ['ok', 'starting', 'failing', 'no-key', 'used-up'] as const;

/** How players connect (#3007), for admins only. Totals: no name, account, address or room. */
export interface AdminConnections {
  asOf: string;
  relay: {
    /** The relay that gives new access; null: none is set up. `own` beside a `cloudflare` state: our own relay has taken over. */
    active: typeof RELAY_NAMES[number] | null;
    /** Null: Cloudflare is not set up. */
    cloudflare: typeof CLOUDFLARE_STATES[number] | null;
    /** Requests our own relay served while Cloudflare was in use and had no access ready, since the server started (`since`). */
    ownSingles: number;
    since: string;
  };
  /** Cloudflare's traffic in this UTC month as our server estimates it; no new access from `limit` on. `resets`: the UTC day of the next count. Null: nothing is counted. */
  month: { bytes: number; limit: number; resets: string } | null;
  /** Reports of the last `days` UTC days. Both players of a match report. `failures`: most frequent first, only reasons that occurred. A reason may be one this page does not know (an old page, a rollback). */
  outcomes: { days: number; opened: number; relayed: number; minOpened: number; failures: { reason: string; count: number }[] };
}

const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
export const isAdminConnections = (v: unknown): v is AdminConnections => {
  const { asOf, relay, month, outcomes } = (v ?? {}) as Partial<AdminConnections>;
  return isAdminTimestamp(asOf) && !!relay && !!outcomes
    && (relay.active === null || isConnectReportValue(relay.active, RELAY_NAMES)) && (relay.cloudflare === null || isConnectReportValue(relay.cloudflare, CLOUDFLARE_STATES))
    && count(relay.ownSingles) && isAdminTimestamp(relay.since)
    && (month === null || (!!month && count(month.bytes) && count(month.limit) && isAdminTimestamp(`${month.resets}T00:00:00.000Z`)))
    && count(outcomes.days) && count(outcomes.opened) && count(outcomes.relayed) && outcomes.relayed <= outcomes.opened && count(outcomes.minOpened)
    && Array.isArray(outcomes.failures) && outcomes.failures.every(f => !!f && typeof f.reason === 'string' && f.reason.length > 0 && f.reason.length <= 64 && count(f.count));
};
