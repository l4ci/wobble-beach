import { createHash, randomBytes } from 'node:crypto';
import { buildApp } from './app';
import { loadLimits } from './config';
import { createPool, migrate } from './db';
import { pgStore } from './pg-store';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');

const pool = createPool(url);
const applied = await migrate(pool);
if (applied.length) console.log(`migrations applied: ${applied.join(', ')}`);

const app = await buildApp({
  store: pgStore(pool),
  hashSecret: s => createHash('sha256').update(s).digest('hex'),
  newSecret: () => randomBytes(32).toString('base64url'),
  limits: loadLimits(process.env),
  trustProxy: process.env.TRUST_PROXY === '1',
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { void app.close().then(() => pool.end()).then(() => process.exit(0)); });
}
await app.listen({ host: process.env.HOST ?? '0.0.0.0', port: Number(process.env.PORT ?? 3000) });
