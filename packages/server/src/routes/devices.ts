import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app';
import type { Limits } from '../config';

export function devicesRoutes(app: FastifyInstance, { store, hashSecret, newSecret }: AppDeps, limits: Limits): void {
  app.post('/devices', {
    config: { rateLimit: { max: limits.devicesPerHourPerIp, timeWindow: '1 hour', keyGenerator: req => `ip:${req.ip}` } },
  }, async (_req, reply) => {
    const secret = newSecret();
    const deviceId = await store.createDevice(hashSecret(secret));
    return reply.code(201).send({ deviceId, secret });
  });
}
