import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROUTES, SHOP_PURCHASE_BODY_LIMIT, isShopPurchaseRequest, isShopSetPurchaseRequest, type ShopPurchaseReply, type ShopSetPurchaseReply } from '@wobble/shared';
import type { DepsOf } from '../app';
import type { Purchase, PurchaseResult, SetPurchase } from '../shop';
import { commandAdmission } from '../http/command-admission';

/** Purchases per account: a shopping spree fits, a script does not. Tests lower them. */
export interface ShopLimits { purchasesPerMinute: number; purchasesPerHour: number }
export const DEFAULT_SHOP_LIMITS: ShopLimits = { purchasesPerMinute: 30, purchasesPerHour: 300 };

const replyOf = (p: Purchase): ShopPurchaseReply => ({ requestId: p.requestId, profileId: p.profileId, itemId: p.itemId, price: p.price });
const setReplyOf = (p: SetPurchase): ShopSetPurchaseReply => ({ requestId: p.requestId, profileId: p.profileId, setId: p.setId, items: p.items, price: p.price });

/** The status and body of a refusal: one table for the item and the set purchase. */
function refusal(res: Exclude<PurchaseResult, { kind: 'ok' }>): [number, object] {
  switch (res.kind) {
    case 'stale': return [409, { error: 'stale-quote', version: res.version }];
    case 'level': return [409, { error: 'level', level: res.level }];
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
export function shopRoutes(app: FastifyInstance, deps: DepsOf<'matches' | 'hashSecret', 'accounts' | 'shop'>, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  const cfg = deps.matches;
  if (!cfg?.enabled) return;
  const limits: ShopLimits = { ...DEFAULT_SHOP_LIMITS, ...cfg.shop };
  const now = app.now;
  const admit = commandAdmission(app, deps, deviceOf);
  /** One count over the item and the set purchase. */
  const budget = { family: 's:p', perMinute: limits.purchasesPerMinute, perHour: limits.purchasesPerHour };
  const store = deps.store.shop;

  app.post(ROUTES.shopPurchase.path, { bodyLimit: SHOP_PURCHASE_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    const who = await admit(req, reply, budget);
    if (!isShopPurchaseRequest(req.body)) return reply.code(400).send({ error: 'invalid-purchase' });
    const res = await store.purchase(who.proof, who.device, { ...req.body, at: now() });
    if (res.kind === 'ok') return reply.code(200).send(replyOf(res.purchase));
    const [code, body] = refusal(res);
    return reply.code(code).send(body);
  });

  app.post(ROUTES.shopSetPurchase.path, { bodyLimit: SHOP_PURCHASE_BODY_LIMIT, config: { surface: 'matches' } }, async (req, reply) => {
    const who = await admit(req, reply, budget);
    if (!isShopSetPurchaseRequest(req.body)) return reply.code(400).send({ error: 'invalid-purchase' });
    const res = await store.purchaseSet(who.proof, who.device, { ...req.body, at: now() });
    if (res.kind === 'ok') return reply.code(200).send(setReplyOf(res.purchase));
    const [code, body] = refusal(res);
    return reply.code(code).send(body);
  });
}
