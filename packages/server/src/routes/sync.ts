import { SAVE_ROUTE_PREFIX, validateCurrentDoc } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import type { Limits } from '../config';
import { QuotaError, type DocKey, type SyncDoc } from '../store';
import { AccountSaveError } from '../account-save-store';

const PULL_LIMIT = 500;
const CURSOR = /^(0|[1-9][0-9]*)$/;

/** Push reply: `rejected` holds only stored server versions; keys of docs that failed validation go to `invalid`. */
interface PushReply { accepted: DocKey[]; rejected: SyncDoc[]; invalid: string[] }

/**
 * The device behind a request's bearer secret, looked up once per request (the rate-limit key generator and the
 * handler share the result).
 */
export function deviceLookup({ store, hashSecret }: Pick<AppDeps, 'store' | 'hashSecret'>): (req: FastifyRequest) => Promise<string | null> {
  const cache = new WeakMap<FastifyRequest, Promise<string | null>>();
  return req => {
    let hit = cache.get(req);
    if (!hit) {
      const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
      hit = m ? store.deviceBySecretHash(hashSecret(m[1]!)) : Promise.resolve(null);
      cache.set(req, hit);
    }
    return hit;
  };
}

export function syncRoutes(app: FastifyInstance, { store }: AppDeps, limits: Limits, deviceOf: (req: FastifyRequest) => Promise<string | null>): void {
  // No route-level rateLimit config: both routes use the plugin's shared per-device budget (see app.ts).
  app.post(`${SAVE_ROUTE_PREFIX}/sync`, async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) return reply.code(401).send({ error: 'unauthorized' });
    const docs = (req.body as { docs?: unknown[] } | null)?.docs;
    if (!Array.isArray(docs)) return reply.code(400).send({ error: 'docs required' });
    if (docs.length > limits.maxDocsPerPush) return reply.code(413).send({ error: 'too many docs' });

    const valid: SyncDoc[] = [];
    const invalid: string[] = [];
    for (const d of docs) {
      // The shared validateCurrentDoc is the one rule (client and server): it also requires a safe non-negative integer updatedAt.
      const v = validateCurrentDoc(d as SyncDoc);
      if (v) valid.push(v);
      else if (d !== null && typeof d === 'object' && typeof (d as { key?: unknown }).key === 'string') invalid.push((d as { key: string }).key);
    }
    let res;
    try { res = await store.upsert(device, valid, { maxDocs: limits.maxDocsPerDevice, maxBytes: limits.maxBytesPerDevice }); }
    catch (e) {
      // Storage bound reached: nothing of this push was stored. The client backs off and keeps its local data.
      if (e instanceof QuotaError) return reply.code(507).send({ error: 'quota' });
      if (e instanceof AccountSaveError) return reply.code(409).send({error:e.code});
      throw e;
    }
    const out: PushReply = { accepted: res.accepted, rejected: res.rejected, invalid };
    return out;
  });

  app.get(`${SAVE_ROUTE_PREFIX}/sync`, async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) return reply.code(401).send({ error: 'unauthorized' });
    const raw = (req.query as { since?: string }).since;
    const since = raw === undefined ? 0 : CURSOR.test(raw) ? Number(raw) : NaN;
    // Safe integer only: anything past 2^53 cannot be represented exactly and would overflow the bigint comparison.
    if (!Number.isSafeInteger(since)) return reply.code(400).send({ error: 'bad since' });
    try { return await store.since(device, since, PULL_LIMIT); }
    catch(e) { if(e instanceof AccountSaveError)return reply.code(409).send({error:e.code});throw e; }
  });
}
