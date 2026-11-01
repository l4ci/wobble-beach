import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app';

export function devicesRoutes(app: FastifyInstance, { store, hashSecret, newSecret }: AppDeps): void {
  app.post('/devices', async (_req, reply) => {
    const secret = newSecret();
    const deviceId = await store.createDevice(hashSecret(secret));
    return reply.code(201).send({ deviceId, secret });
  });
}
