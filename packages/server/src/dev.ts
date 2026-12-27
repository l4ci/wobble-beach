// Dev server without Postgres: in-memory store, same routes. `pnpm -F @wobble/server dev`.
import { createHash, randomBytes } from 'node:crypto';
import { buildApp } from './app';
import { loadLimits, loadPort, loadStunUrls, loadTurnConfig } from './config';
import { parseTrustProxy } from './client-ip';
import { memoryWorld } from './memory-world';

const app = await buildApp({
  store: memoryWorld().store,
  hashSecret: s => createHash('sha256').update(s).digest('hex'),
  newSecret: () => randomBytes(32).toString('base64url'),
  limits: loadLimits(process.env),
  turn: loadTurnConfig(process.env),
  stunUrls: loadStunUrls(process.env),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, () => { app.close().then(() => process.exit(0), () => process.exit(1)); });
}
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: loadPort(process.env) });
console.log(`signaling dev server on ${process.env.HOST ?? '127.0.0.1'}:${loadPort(process.env)} (memory store)`);
