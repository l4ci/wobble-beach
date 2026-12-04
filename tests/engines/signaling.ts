import { createHash, randomBytes } from 'node:crypto';
import { test as base } from '@playwright/test';
import { buildApp } from '../../packages/server/src/app';
import { loadLimits } from '../../packages/server/src/config';
import { memoryStore } from '../../packages/server/src/memory-store';
import { parseTrustProxy } from '../../packages/server/src/client-ip';
import { playwrightPorts } from '../support/playwright-ports';

/** Resolve at test runtime, after Playwright has assigned the worker and applied CLI overrides. */
export function signalingUrl(): string {
  const info = base.info();
  const ports = playwrightPorts('engines', process.env, info.config.workers);
  return `ws://127.0.0.1:${ports.workerPort(info.parallelIndex)}/signal`;
}

/** A fresh real server per test isolates quick-match queues and budgets. */
export const test = base.extend<{ signalingServer: void }>({
  signalingServer: [async ({}, use, info) => {
    const ports = playwrightPorts('engines', process.env, info.config.workers);
    const app = await buildApp({
      store: memoryStore(),
      hashSecret: secret => createHash('sha256').update(secret).digest('hex'),
      newSecret: () => randomBytes(32).toString('base64url'),
      limits: loadLimits(process.env),
      // Several app peers share loopback: allow their failure reports up to the unchanged global cap.
      // Production keeps 2/address/minute; server unit tests cover that throttle and the global cap.
      connectFailures: { perMinutePerIp: 10 },
      trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    });
    try {
      await app.listen({ host: '127.0.0.1', port: ports.workerPort(info.parallelIndex) });
      await use();
    } finally {
      await app.close();
    }
  }, { auto: true }],
});
