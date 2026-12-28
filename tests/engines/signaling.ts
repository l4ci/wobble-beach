import { randomBytes } from 'node:crypto';
import { test as base } from '@playwright/test';
import { testApp } from '../../packages/server/test/test-app';
import { loadLimits } from '../../packages/server/src/config';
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
    const app = await testApp({
      newSecret: () => randomBytes(32).toString('base64url'),
      limits: loadLimits(process.env),
      // Nothing answers there: players in one network connect without our STUN server (#2935).
      stunUrls: ['stun:127.0.0.1:9'],
      // Several app peers share loopback: allow their failure reports up to the unchanged global cap.
      // Production keeps 2/address/minute; server unit tests cover that throttle and the global cap.
      connectFailures: { perMinutePerIp: 10 },
      trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    });
    // The app comes from the static server's port, so its reads of the running matches (#2895) cross origins; players have one origin.
    app.server.prependListener('request', (_request, response) => { response.setHeader('access-control-allow-origin', '*'); });
    // A tournament pass and the list of rooms (#2892) carry the build header, so the browser asks first.
    for (const path of ['/tournament/pass', '/tournament/rooms']) app.options(path, async (_request, reply) => reply.header('access-control-allow-headers', '*, authorization').code(204).send());
    try {
      await app.listen({ host: '127.0.0.1', port: ports.workerPort(info.parallelIndex) });
      await use();
    } finally {
      await app.close();
    }
  }, { auto: true }],
});
