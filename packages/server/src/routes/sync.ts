import { ROUTES, UNKNOWN_DEVICE, validateCurrentDoc, type PushResult } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import type { Limits } from '../config';
import { AuthError } from '../http/auth';
import type { SyncDoc } from '../store';

const PULL_LIMIT = 500;
const CURSOR = /^(0|[1-9][0-9]*)$/;

export function syncRoutes(app: FastifyInstance, { store }: AppDeps, limits: Limits, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  // `surface: 'device'` names the status table of the linked-guest denial (409 account-linked). No route-level rateLimit config: both routes use the plugin's shared per-device budget (see app.ts).
  app.post(ROUTES.syncPush.path, { config: { surface: 'device' as const } }, async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) throw new AuthError(401, req.headers.authorization ? UNKNOWN_DEVICE : 'unauthorized');
    if (!ROUTES.syncPush.req(req.body)) return reply.code(400).send({ error: 'docs required' });
    const { docs } = req.body;
    if (docs.length > limits.maxDocsPerPush) return reply.code(413).send({ error: 'too many docs' });

    const valid: SyncDoc[] = [];
    const invalid: string[] = [];
    for (const d of docs) {
      // The shared validateCurrentDoc is the one rule (client and server): it also requires a safe non-negative integer updatedAt.
      const v = validateCurrentDoc(d as SyncDoc);
      if (v) valid.push(v);
      else if (d !== null && typeof d === 'object' && typeof (d as { key?: unknown }).key === 'string') invalid.push((d as { key: string }).key);
    }
    // A QuotaError (storage bound reached, nothing of this push stored) and an AccountSaveError reach the error handler.
    const res = await store.upsert(device, valid, { maxDocs: limits.maxDocsPerDevice, maxBytes: limits.maxBytesPerDevice });
    const out: PushResult = { accepted: res.accepted, rejected: res.rejected, invalid };
    return out;
  });

  app.get(ROUTES.syncPull.path, { config: { surface: 'device' as const } }, async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) throw new AuthError(401, req.headers.authorization ? UNKNOWN_DEVICE : 'unauthorized');
    const raw = (req.query as { since?: string }).since;
    const since = raw === undefined ? 0 : CURSOR.test(raw) ? Number(raw) : NaN;
    // Safe integer only: anything past 2^53 cannot be represented exactly and would overflow the bigint comparison.
    if (!Number.isSafeInteger(since)) return reply.code(400).send({ error: 'bad since' });
    return store.since(device, since, PULL_LIMIT);
  });
}
