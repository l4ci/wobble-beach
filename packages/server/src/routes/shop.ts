import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, SHOP_PURCHASE_BODY_LIMIT, isShopPurchaseRequest, type ShopPurchaseReply } from '@wobble/shared';
import type { AppDeps } from '../app';
import { authenticate } from '../http/auth';
import type { Purchase } from '../shop';
import { AuthBudgets } from './accounts';

const MINUTE = 60_000, HOUR = 3_600_000;
/** Purchases per account: a shopping spree fits, a script does not. Tests lower them. */
export interface ShopLimits { purchasesPerMinute: number; purchasesPerHour: number }
export const DEFAULT_SHOP_LIMITS: ShopLimits = { purchasesPerMinute: 30, purchasesPerHour: 300 };
const BUDGET_BUCKETS = 100_000;

const replyOf = (p: Purchase): ShopPurchaseReply => ({ requestId: p.requestId, profileId: p.profileId, itemId: p.itemId, price: p.price });

/**
 * The shop purchase command (#1344): priced by the server's catalogue and booked in the shadow ledger. Registered with the match
 * routes only (`MATCH_VERIFY=1`): the ledger is dark without them.
 */
export function shopRoutes(app: FastifyInstance, deps: AppDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const limits: ShopLimits = { ...DEFAULT_SHOP_LIMITS, ...cfg.shop };
  const now = cfg.now ?? deps.auth?.now ?? Date.now;
  const budgets = new AuthBudgets(BUDGET_BUCKETS);
  const store = deps.store.shop;

  app.post(ROUTES.shopPurchase.path, { bodyLimit: SHOP_PURCHASE_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const id = proof.accountId;
    if (!budgets.take([[`s:p:m:${id}`, limits.purchasesPerMinute, MINUTE], [`s:p:h:${id}`, limits.purchasesPerHour, HOUR]], now())) {
      return reply.code(429).header('Retry-After', '60').send({ error: 'rate-limit' });
    }
    if (!isShopPurchaseRequest(req.body)) return reply.code(400).send({ error: 'invalid-purchase' });
    const res = await store.purchase(proof, device, { ...req.body, at: now() });
    switch (res.kind) {
      case 'ok': return reply.code(200).send(replyOf(res.purchase));
      case 'stale': return reply.code(409).send({ error: 'stale-quote', version: res.version });
      case 'short': return reply.code(409).send({ error: 'short', missing: res.missing });
      case 'not-for-sale': case 'unknown-profile': return reply.code(400).send({ error: res.kind });
      case 'out-of-season': case 'owned': case 'request-reused': return reply.code(409).send({ error: res.kind });
    }
  });
}
