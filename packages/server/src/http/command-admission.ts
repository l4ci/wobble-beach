import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import type { AccountProof } from '../account-save-store';
import { AuthBudgets } from './auth-budgets';
import { AuthError, authenticate } from './auth';

const MINUTE = 60_000, HOUR = 3_600_000;
/** Buckets of one route family's admission: every family keeps its own table. */
export const COMMAND_BUDGET_BUCKETS = 100_000;

/** A command's per-account budget: its family's key prefix (`q:c`, `m:ij`, ...) and the counts of the minute and hour windows. */
export interface CommandBudget { family: string; perMinute: number; perHour: number }

/** The admission of one account command; throws `AuthError` (401, 429 rate-limit with `Retry-After: 60`). */
export type AdmitCommand = (req: FastifyRequest, reply: FastifyReply, budget: CommandBudget) => Promise<{ proof: AccountProof; device: string }>;

/**
 * The admission step every account command handler runs first (#1673): no-store, the session and device, then one charge of
 * the command's budget. The body check stays the handler's, after admission, with its own 400 code. A refusal is thrown so the
 * error handler answers it as it answers the account guard's own 429. Budgets of different families never share a bucket.
 */
export function commandAdmission(app: FastifyInstance, deps: AppDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>, capacity = COMMAND_BUDGET_BUCKETS): AdmitCommand {
  const budgets = new AuthBudgets(capacity);
  return async (req, reply, { family, perMinute, perHour }) => {
    reply.header('Cache-Control', 'no-store');
    const who = await authenticate(app, req, deps, deviceOf);
    const id = who.proof.accountId;
    if (!budgets.take([[`${family}:m:${id}`, perMinute, MINUTE], [`${family}:h:${id}`, perHour, HOUR]], app.now())) {
      throw new AuthError(429, 'rate-limit', { 'Retry-After': '60' });
    }
    return who;
  };
}
