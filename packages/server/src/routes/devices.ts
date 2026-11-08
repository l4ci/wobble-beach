import { ROUTES } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app';
import type { Limits } from '../config';
import { QuotaError } from '../store';

export function devicesRoutes(app: FastifyInstance, { store, hashSecret, newSecret }: AppDeps, limits: Limits): void {
  app.post(ROUTES.deviceCreate.path, {
    config: { rateLimit: { max: limits.devicesPerHourPerIp, timeWindow: '1 hour', keyGenerator: req => `ip:${req.ip}` } },
  }, async (_req, reply) => {
    const secret = newSecret();
    try {
      const deviceId = await store.createDevice(hashSecret(secret), limits.maxDevices);
      return reply.code(201).send({ deviceId, secret });
    } catch (e) {
      if (e instanceof QuotaError) return reply.code(507).send({ error: 'quota' });
      throw e;
    }
  });
}
