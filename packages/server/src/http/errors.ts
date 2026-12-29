import type { FastifyReply, FastifyRequest } from 'fastify';
import { AccountSaveError } from '../account-save-store';
import { CloudDeletedError, CloudUnavailableError, QuotaError } from '../store';
import { AuthError, type BearerDeps, type Surface, revokedBearerCheck } from './auth';

declare module 'fastify' { interface FastifyContextConfig { surface?: Surface; /** The error log keeps only an error's name and code: its text could quote what a player typed (#3067). */ quietErrors?: boolean } }

export interface ErrorReply { status: number; body: { error: string }; headers?: Record<string, string> }

/**
 * How an `AccountSaveError` code reads as HTTP, per route family (see the tests). Saves and replays share one mapping;
 * device and deletion keep their own.
 */
const accountStatus = (code: AccountSaveError['code']): ErrorReply =>
  ({ status: code === 'unauthorized' ? 401 : code === 'invalid-choice' || code === 'implausible' ? 400 : 409, body: { error: code } });
const ACCOUNT_STATUS: Record<Surface, (code: AccountSaveError['code']) => ErrorReply> = {
  device: code => ({ status: 409, body: { error: code } }),
  saves: accountStatus,
  replays: accountStatus,
  board: accountStatus,
  rating: accountStatus,
  matches: accountStatus,
  deletion: code => code === 'unauthorized' ? { status: 401, body: { error: 'unauthorized' } } : { status: 400, body: { error: 'invalid-delete-link' } },
};
/** Only the account-bound families look up a revoked device on an unauthorized reply (`replays` never did). */
const CHECKS_REVOKED: ReadonlySet<Surface> = new Set(['saves', 'deletion']);

/** A bounded wait ran out: no pool client in time (pg-pool), the statement timeout (57014) or the lock timeout (55P03). */
export function isDbTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: unknown }).code;
  return code === '57014' || code === '55P03' || error.message === 'timeout exceeded when trying to connect';
}

/** The HTTP reply of a domain error, or null for anything else (Fastify's own handling applies). */
export function errorReply(error: unknown, surface: Surface | null = null): ErrorReply | null {
  if (isDbTimeout(error)) return { status: 503, body: { error: 'cloud-unavailable' } };
  if (error instanceof AuthError) return { status: error.status, body: { error: error.code }, ...(error.headers ? { headers: error.headers } : {}) };
  if (error instanceof CloudDeletedError) return { status: 410, body: { error: 'cloud-deleted' } };
  if (error instanceof CloudUnavailableError) return { status: 503, body: { error: 'cloud-unavailable' } };
  if (error instanceof QuotaError) return { status: error.code === 'replay-too-large' ? 413 : 507, body: { error: error.code } };
  if (error instanceof AccountSaveError && surface) return ACCOUNT_STATUS[surface](error.code);
  return null;
}

/** The app's single error handler. Routes throw domain errors and name their family in `config.surface`. */
export function errorHandler(deps: BearerDeps) {
  return async (error: unknown, req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const surface = req.routeOptions.config?.surface ?? null;
    let out: ErrorReply | null;
    try {
      if (error instanceof AccountSaveError && error.code === 'unauthorized' && surface !== null && CHECKS_REVOKED.has(surface)) await revokedBearerCheck(req, deps);
      out = errorReply(error, surface);
    } catch (e) { out = errorReply(e, surface); if (!out) throw e; } // the revoked-device lookup itself found a deleted or unavailable cloud
    if (!out) {
      // Unknown errors may carry Postgres codes or SQL text: log the detail, tell the client nothing. Fastify's own 4xx (bad JSON, body too large) keep their status.
      const status = (error as { statusCode?: unknown } | null)?.statusCode;
      if (typeof status === 'number' && status >= 400 && status < 500) return reply.send(error);
      // The match routes handle input logs and ticket ids, the player search a typed text: their line keeps only the error's name and code, never text that could quote them.
      const quiet = surface === 'matches' || req.routeOptions.config?.quietErrors === true;
      const detail = error instanceof Error
        ? (quiet ? { name: error.name, code: (error as { code?: unknown }).code } : { name: error.name, message: error.message, code: (error as { code?: unknown }).code, stack: error.stack })
        : (quiet ? typeof error : String(error));
      console.error(JSON.stringify({ event: 'internal-error', method: req.method, route: req.routeOptions.url, error: detail }));
      return reply.code(500).send({ error: 'internal' });
    }
    if (out.headers) reply.headers(out.headers);
    return reply.code(out.status).send(out.body);
  };
}
