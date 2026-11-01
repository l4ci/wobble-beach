import { validateDoc } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import type { Limits } from '../config';
import type { SyncDoc } from '../store';

const PULL_LIMIT = 500;

/** validateDoc plus what the bigint column needs: a non-negative safe integer updatedAt. */
function validate(d: unknown): SyncDoc | null {
  const v = validateDoc(d as SyncDoc);
  return v && Number.isSafeInteger(v.updatedAt) && v.updatedAt >= 0 ? v : null;
}

export function syncRoutes(app: FastifyInstance, { store, hashSecret }: AppDeps, limits: Limits): void {
  async function deviceOf(req: FastifyRequest): Promise<string | null> {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    return m ? store.deviceBySecretHash(hashSecret(m[1]!)) : null;
  }

  // Bucket per device id (not per token string); callers without a valid secret share their IP's bucket.
  const rateLimit = {
    max: limits.requestsPerMinute,
    timeWindow: '1 minute',
    keyGenerator: async (req: FastifyRequest) => {
      const device = await deviceOf(req);
      return device ? `device:${device}` : `ip:${req.ip}`;
    },
  };

  app.post('/sync', { config: { rateLimit } }, async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) return reply.code(401).send({ error: 'unauthorized' });
    const docs = (req.body as { docs?: unknown[] } | null)?.docs;
    if (!Array.isArray(docs)) return reply.code(400).send({ error: 'docs required' });
    if (docs.length > limits.maxDocsPerPush) return reply.code(413).send({ error: 'too many docs' });

    const valid: SyncDoc[] = [];
    const invalid: SyncDoc[] = [];
    for (const d of docs) {
      const v = validate(d);
      if (v) valid.push(v);
      else if (d !== null && typeof d === 'object') invalid.push(d as SyncDoc); // echoed back as rejected
    }
    const res = await store.upsert(device, valid);
    return { accepted: res.accepted, rejected: [...invalid, ...res.rejected] };
  });

  app.get('/sync', { config: { rateLimit } }, async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) return reply.code(401).send({ error: 'unauthorized' });
    const since = Number((req.query as { since?: string }).since ?? 0);
    if (!Number.isInteger(since) || since < 0) return reply.code(400).send({ error: 'bad since' });
    return store.since(device, since, PULL_LIMIT);
  });
}
