import { ROUTES } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { DepsOf } from '../app';
import { AuthBudgets } from '../http/auth-budgets';
import { AuthError } from '../http/auth';
import { clientKey, registrationNetworkKey } from '../client-ip';
import { DEVICE_REGISTRATIONS_PER_NETWORK_PER_DAY, type Limits } from '../config';

export function devicesRoutes(app: FastifyInstance, { store, hashSecret, newSecret }: DepsOf<'hashSecret' | 'newSecret', 'createDevice'>, limits: Limits): void {
  const dayMs = 86_400_000;
  // Skip only untracked network budgets at capacity; address and device caps still apply.
  const networks = new AuthBudgets(10_000, 'skip-new');
  let warned = false;
  app.post(ROUTES.deviceCreate.path, {
    config: { rateLimit: { max: limits.devicesPerHourPerIp, timeWindow: '1 hour', keyGenerator: req => `ip:${clientKey(req.ip)}` } },
  }, async (req, reply) => {
    if (!networks.take([[hashSecret(`registration:${registrationNetworkKey(req.ip)}`), DEVICE_REGISTRATIONS_PER_NETWORK_PER_DAY, dayMs]], app.now())) {
      throw new AuthError(429, 'rate-limited', { 'Retry-After': String(dayMs / 1000) });
    }
    const secret = newSecret();
    const deviceId = await store.createDevice(hashSecret(secret), limits.maxDevices, count => {
      const high = count >= Math.ceil(limits.maxDevices * 0.8);
      if (high && !warned) console.warn(JSON.stringify({ event: 'device-capacity-warning', count, maxDevices: limits.maxDevices }));
      warned = high;
    }); // a QuotaError reaches the error handler
    return reply.code(201).send({ deviceId, secret });
  });
}
