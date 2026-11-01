import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import type { SyncDoc } from '../store';

const PULL_LIMIT = 500;

export function syncRoutes(app: FastifyInstance, { store, hashSecret }: AppDeps): void {
  async function deviceOf(req: FastifyRequest): Promise<string | null> {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    return m ? store.deviceBySecretHash(hashSecret(m[1]!)) : null;
  }

  app.post('/sync', async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) return reply.code(401).send({ error: 'unauthorized' });
    const docs = (req.body as { docs?: SyncDoc[] } | null)?.docs;
    if (!Array.isArray(docs)) return reply.code(400).send({ error: 'docs required' });
    return store.upsert(device, docs);
  });

  app.get('/sync', async (req, reply) => {
    const device = await deviceOf(req);
    if (!device) return reply.code(401).send({ error: 'unauthorized' });
    const since = Number((req.query as { since?: string }).since ?? 0);
    if (!Number.isInteger(since) || since < 0) return reply.code(400).send({ error: 'bad since' });
    return store.since(device, since, PULL_LIMIT);
  });
}
