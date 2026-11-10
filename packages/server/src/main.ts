import { createHash, randomBytes } from 'node:crypto';
import { startReplayPurge } from './replay-store';
import { startDeviceExpiry } from './device-expiry';
import { buildApp } from './app';
import { parseTrustProxy } from './client-ip';
import { loadLimits, loadPort, loadTurnConfig } from './config';
import { loadAccountSaveLimits } from './account-save-store';
import { createPool, migrate } from './db';
import { pgStore } from './pg-store';
import { pgAuthStore } from './pg-auth-store';
import { loadAuthPolicy } from './auth-config';
import { loadSmtpConfig, smtpMailer } from './mailer';
import { prepareCloud } from './cloud-startup';
import { pgRoomMetricsStore } from './pg-room-metrics-store';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const port = loadPort(process.env);
const turn = loadTurnConfig(process.env);

const pool = createPool(url);
const applied = await migrate(pool);
if (applied.length) console.log(`migrations applied: ${applied.join(', ')}`);

const smtpConfig = loadSmtpConfig(process.env);
const mailer = smtpConfig ? smtpMailer(smtpConfig) : undefined;
const store=pgStore(pool);
const journalPath=process.env.DELETION_JOURNAL_PATH;
let cloudReady=await prepareCloud(store,journalPath);
if(!cloudReady)console.error('Cloud and accounts remain unavailable until deletion journal recovery succeeds. Signaling is available.');
const limits = loadLimits(process.env);
const app = await buildApp({
  cloudReady:()=>cloudReady,
  ...(journalPath?{deletion:{journalPath,onUncertain:()=>{cloudReady=false;}}}:{}),
  auth: { store: pgAuthStore(pool), policy: loadAuthPolicy(process.env), mailer },
  store,
  metrics: { store: pgRoomMetricsStore(pool) },
  hashSecret: s => createHash('sha256').update(s).digest('hex'),
  newSecret: () => randomBytes(32).toString('base64url'),
  limits,
  turn,
  accountLimits: loadAccountSaveLimits(process.env),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
});

await store.replays.purgeExpired(Date.now());
const stopReplayPurge=startReplayPurge(store.replays);
const stopDeviceExpiry=startDeviceExpiry(store,limits.unusedDeviceDays);
app.addHook('onClose', async () => { stopReplayPurge();stopDeviceExpiry(); mailer?.close(); await pool.end(); }); // the pool lives exactly as long as the app

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, () => {
    app.close().then(() => process.exit(0), (e: unknown) => { console.error('shutdown failed', e); process.exit(1); });
  });
}
await app.listen({ host: process.env.HOST ?? '0.0.0.0', port });
