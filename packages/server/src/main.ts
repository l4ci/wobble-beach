import { createHash, randomBytes } from 'node:crypto';
import { buildApp } from './app';
import { loadLimits, loadPort } from './config';
import { createPool, migrate } from './db';
import { pgStore } from './pg-store';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const port = loadPort(process.env);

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

app.addHook('onClose', async () => { await pool.end(); }); // the pool lives exactly as long as the app

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, () => {
    app.close().then(() => process.exit(0), (e: unknown) => { console.error('shutdown failed', e); process.exit(1); });
  });
}
await app.listen({ host: process.env.HOST ?? '0.0.0.0', port });
