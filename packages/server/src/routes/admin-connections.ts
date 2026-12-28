import { ADMIN_MIN_CONNECTIONS, ROUTES, type AdminConnections } from '@wobble/shared/protocol';
import type { FastifyInstance } from 'fastify';
import { RELAY_BUDGET_BYTES } from '../config';
import { CONNECT_OUTCOME_DAYS, type ConnectOutcomeRow, type ConnectOutcomeStore } from '../connect-outcome-store';
import { AuthError } from '../http/auth';
import type { RelayStatus } from '../relay-access';
import type { RelayMonthStore } from '../relay-month-store';

export interface ConnectionSources { relay(): RelayStatus; months: Pick<RelayMonthStore, 'read'>; outcomes: Pick<ConnectOutcomeStore, 'read'> }

function summarize(rows: readonly ConnectOutcomeRow[]): AdminConnections['outcomes'] {
  const sum = (part: readonly ConnectOutcomeRow[]) => part.reduce((n, r) => n + r.count, 0);
  const opened = rows.filter(r => r.kind === 'success'), failed = rows.filter(r => r.kind === 'failure');
  const failures = [...new Set(failed.map(r => r.key))].map(reason => ({ reason: reason as AdminConnections['outcomes']['failures'][number]['reason'], count: sum(failed.filter(r => r.key === reason)) }));
  return { days: CONNECT_OUTCOME_DAYS, opened: sum(opened), relayed: sum(opened.filter(r => r.key === 'relay')), minOpened: ADMIN_MIN_CONNECTIONS, failures: failures.sort((a, b) => b.count - a.count) };
}
const nextMonth = (now: number): string => { const d = new Date(now); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10); };

/** How players connect (#3007): totals only, behind the same live account guard and budget as the other admin reads. */
export function adminConnectionRoutes(app: FastifyInstance, sources: ConnectionSources): void {
  app.get(ROUTES.adminConnections.path, { config: { rateLimit: false } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = await app.accountGuard.requireSession(req);
    if (!session.isAdmin) throw new AuthError(403, 'forbidden');
    const now = app.now();
    try {
      const [stored, rows] = await Promise.all([sources.months.read(now), sources.outcomes.read(now)]);
      const { since, ...relay } = sources.relay();
      // No row yet: Cloudflare has counted nothing this month.
      const month = stored ?? (relay.cloudflare === null ? null : { bytes: 0, limit: RELAY_BUDGET_BYTES });
      return {
        asOf: new Date(now).toISOString(), relay: { ...relay, since: new Date(since).toISOString() },
        month: month && { bytes: month.bytes, limit: month.limit, resets: nextMonth(now) }, outcomes: summarize(rows),
      } satisfies AdminConnections;
    } catch {
      return reply.code(503).send({ error: 'connections-unavailable' });
    }
  });
}
