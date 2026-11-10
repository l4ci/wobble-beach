import { ROUTES } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app';
import { clientKey } from '../client-ip';
import type { Limits } from '../config';

export function devicesRoutes(app: FastifyInstance, { store, hashSecret, newSecret }: AppDeps, limits: Limits): void {
  app.post(ROUTES.deviceCreate.path, {
    config: { rateLimit: { max: limits.devicesPerHourPerIp, timeWindow: '1 hour', keyGenerator: req => `ip:${clientKey(req.ip)}` } },
  }, async (_req, reply) => {
    const secret = newSecret();
    const deviceId = await store.createDevice(hashSecret(secret), limits.maxDevices); // a QuotaError reaches the error handler
    return reply.code(201).send({ deviceId, secret });
  });
}
