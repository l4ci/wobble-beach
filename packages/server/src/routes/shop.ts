import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ROUTES, SHOP_PURCHASE_BODY_LIMIT, isShopPurchaseRequest, isShopSetPurchaseRequest, type ShopPurchaseReply, type ShopSetPurchaseReply } from '@wobble/shared';
import type { AppDeps } from '../app';
import { authenticate } from '../http/auth';
import type { Purchase, PurchaseResult, SetPurchase } from '../shop';
import { AuthBudgets } from '../http/auth-budgets';

const MINUTE = 60_000, HOUR = 3_600_000;
/** Purchases per account: a shopping spree fits, a script does not. Tests lower them. */
export interface ShopLimits { purchasesPerMinute: number; purchasesPerHour: number }
export const DEFAULT_SHOP_LIMITS: ShopLimits = { purchasesPerMinute: 30, purchasesPerHour: 300 };
const BUDGET_BUCKETS = 100_000;

const replyOf = (p: Purchase): ShopPurchaseReply => ({ requestId: p.requestId, profileId: p.profileId, itemId: p.itemId, price: p.price });
const setReplyOf = (p: SetPurchase): ShopSetPurchaseReply => ({ requestId: p.requestId, profileId: p.profileId, setId: p.setId, items: p.items, price: p.price });

/** The status and body of a refusal: one table for the item and the set purchase. */
function refusal(res: Exclude<PurchaseResult, { kind: 'ok' }>): [number, object] {
  switch (res.kind) {
    case 'stale': return [409, { error: 'stale-quote', version: res.version }];
    case 'short': return [409, { error: 'short', missing: res.missing }];
    case 'not-for-sale': case 'unknown-profile': return [400, { error: res.kind }];
    case 'out-of-season': case 'owned': case 'request-reused': return [409, { error: res.kind }];
  }
}

/**
 * The shop purchase command (#1344): priced by the server's catalogue and booked in the shadow ledger. Registered with the match
 * routes only (`MATCH_VERIFY=1`): the ledger is dark without them. The set purchase (#1511) sits beside it: same checks, same
 * budget (one count over both routes), same refusals.
 */
export function shopRoutes(app: FastifyInstance, deps: AppDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const limits: ShopLimits = { ...DEFAULT_SHOP_LIMITS, ...cfg.shop };
  const now = cfg.now ?? deps.auth?.now ?? Date.now;
  const budgets = new AuthBudgets(BUDGET_BUCKETS);
  const store = deps.store.shop;

  /** Authenticates and takes one purchase from the account's budget; null once the reply is sent. */
  async function admit(req: FastifyRequest, reply: FastifyReply) {
    reply.header('Cache-Control', 'no-store');
    const { proof, device } = await authenticate(app, req, deps, deviceOf);
    const id = proof.accountId;
    if (!budgets.take([[`s:p:m:${id}`, limits.purchasesPerMinute, MINUTE], [`s:p:h:${id}`, limits.purchasesPerHour, HOUR]], now())) {
      await reply.code(429).header('Retry-After', '60').send({ error: 'rate-limit' });
      return null;
    }
    return { proof, device };
  }

  app.post(ROUTES.shopPurchase.path, { bodyLimit: SHOP_PURCHASE_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    const who = await admit(req, reply);
    if (!who) return reply;
    if (!isShopPurchaseRequest(req.body)) return reply.code(400).send({ error: 'invalid-purchase' });
    const res = await store.purchase(who.proof, who.device, { ...req.body, at: now() });
    if (res.kind === 'ok') return reply.code(200).send(replyOf(res.purchase));
    const [code, body] = refusal(res);
    return reply.code(code).send(body);
  });

  app.post(ROUTES.shopSetPurchase.path, { bodyLimit: SHOP_PURCHASE_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    const who = await admit(req, reply);
    if (!who) return reply;
    if (!isShopSetPurchaseRequest(req.body)) return reply.code(400).send({ error: 'invalid-purchase' });
    const res = await store.purchaseSet(who.proof, who.device, { ...req.body, at: now() });
    if (res.kind === 'ok') return reply.code(200).send(setReplyOf(res.purchase));
    const [code, body] = refusal(res);
    return reply.code(code).send(body);
  });
}
