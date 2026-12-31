import { createHash, randomBytes } from 'node:crypto';
import { purgeOnStart, startReplayPurge } from './replay-store';
import { startDeviceExpiry } from './device-expiry';
import { startDeclinePurge } from './friend-decline-purge';
import { MOVES_STANDARD } from '@wobble/shared/match';
import { buildApp } from './app';
import { parseTrustProxy } from './client-ip';
import { loadClockAlign, loadFeedback, loadLeaderboardConfig, loadLimits, loadLiveWatch, loadMatchConfig, loadPlaytest, loadPlaytestVotes, loadPoolConfig, loadPort, loadPushKeys, loadRankedTurbo, loadReferralConfig, loadSignalBuildIds, loadStunUrls, loadTurnConfig } from './config';
import { loadAccountSaveLimits } from './account-save-store';
import { createPool, migrate, MigrationError, probeWrite } from './db';
import { describeError } from './error-log';
import { pgStore } from './pg-store';
import { pgAuthStore } from './pg-auth-store';
import { loadAuthPolicy } from './auth-config';
import { loadSmtpConfig, smtpMailer } from './mailer';
import { shutdownAndExit } from './shutdown';
import { prepareCloud } from './cloud-startup';
import { pgRoomMetricsStore } from './pg-room-metrics-store';
import { pgVisitStore } from './pg-visit-store';
import { pgConnectOutcomeStore } from './pg-connect-outcome-store';
import { pgRelayMonthStore } from './relay-month-store';
import { pgPlaytestSetStore, playtestSetMatches } from './pg-playtest-sets';
import { pgPlaytestStore, playtestMatches } from './pg-playtest-store';
import { startPlaytestPurge } from './playtest-store';
import { startFeedbackPurge } from './feedback-store';
import { startAuthPurge } from './auth-store';
import { startConnectOutcomePurge } from './connect-outcome-store';
import { economyAtBoot } from './economy-cutover';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const port = loadPort(process.env);
const turn = loadTurnConfig(process.env);

const poolConfig = loadPoolConfig(process.env);
const pool = createPool(url, undefined, poolConfig);
try {
  const applied = await migrate(pool);
  if (applied.length) console.log(`migrations applied: ${applied.join(', ')}`);
} catch (e) {
  // One clear line instead of a stack trace. The restart policy retries; run deploy/migrate.sh before `up` to catch this earlier.
  console.error(`${e instanceof MigrationError ? e.message : `migration run failed: ${describeError(e)}`}. The API does not start until this is fixed.`);
  process.exit(1);
}

const smtpConfig = loadSmtpConfig(process.env);
const mailer = smtpConfig ? smtpMailer(smtpConfig) : undefined;
const matches = loadMatchConfig(process.env);
const store=pgStore(pool,{referral:loadReferralConfig(process.env)},matches);
const journalPath=process.env.DELETION_JOURNAL_PATH;
const cloudReady=await prepareCloud(store,journalPath);
if(!cloudReady)console.error('Cloud and accounts remain unavailable until deletion journal recovery succeeds. Signaling is available.');
// The economy cutover (#1347 T1): with ECONOMY_LIVE=1 and no epoch, each synced profile opens once, before any route serves. A
// failure is logged and the API starts closed (live: false). There is no rollback (#2156): with ECONOMY_LIVE unset and an epoch
// open, the API refuses to start. Neither runs while the deletion journal is unreconciled: an account it would delete must not
// open; the next boot does it.
if (!cloudReady) console.error(`economy ${matches.economyLive ? 'opening' : 'check'} deferred: the deletion journal is not reconciled; the economy is not live`);
// The API must not serve with an epoch open and the switch missing; the restart policy retries until the env is fixed.
else if (!(await economyAtBoot(store.cutover, matches.economyLive, Date.now(), line => (/^economy (opening|check) failed|^economy switch missing/.test(line) ? console.error(line) : console.log(line))))) process.exit(1);
const limits = loadLimits(process.env);
const playtestStore = pgPlaytestStore(pool);
const authStore = pgAuthStore(pool, { lockTimeoutMs: poolConfig.lockTimeoutMs });
const connectOutcomes = pgConnectOutcomeStore(pool);
const app = await buildApp({
  cloudReady:()=>cloudReady,
  ...(process.env.APP_VERSION?{version:process.env.APP_VERSION}:{}),
  ping:async()=>{await pool.query('SELECT 1');},
  probeWrite:()=>probeWrite(pool),
  requestLog:line=>console.info(line),
  ...(journalPath?{deletion:{journalPath}}:{}),
  auth: { store: authStore, policy: loadAuthPolicy(process.env), mailer },
  store,
  metrics: { store: pgRoomMetricsStore(pool) },
  visits: { store: pgVisitStore(pool) },
  connectOutcomes: { store: connectOutcomes },
  playtest: { store: playtestStore, matches: () => playtestMatches(pool), sets: pgPlaytestSetStore(pool, MOVES_STANDARD), setMatches: () => playtestSetMatches(pool), on: loadPlaytest(process.env), enabled: loadPlaytestVotes(process.env) },
  feedback: { on: loadFeedback(process.env) },
  hashSecret: s => createHash('sha256').update(s).digest('hex'),
  newSecret: () => randomBytes(32).toString('base64url'),
  limits,
  turn,
  relayMonths: pgRelayMonthStore(pool),
  stunUrls: loadStunUrls(process.env),
  leaderboard: loadLeaderboardConfig(process.env),
  rankedTurbo: loadRankedTurbo(process.env),
  accountLimits: loadAccountSaveLimits(process.env),
  matches: { enabled: matches.enabled },
  push: { keys: loadPushKeys(process.env) },
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  watch: { enabled: loadLiveWatch(process.env) },
  clockAlign: loadClockAlign(process.env),
  signal: { buildIds: loadSignalBuildIds(process.env) },
});

await purgeOnStart(store.replays);
const stopReplayPurge=startReplayPurge(store.replays);
const stopDeviceExpiry=startDeviceExpiry(store,limits.unusedDeviceDays);
const stopDeclinePurge=startDeclinePurge(store.friends);
const stopPlaytestPurge=startPlaytestPurge(playtestStore);
const stopFeedbackPurge=startFeedbackPurge(store.feedback);
const stopAuthPurge=startAuthPurge(authStore);
const stopConnectOutcomePurge=startConnectOutcomePurge(connectOutcomes);
app.addHook('onClose', async () => { stopReplayPurge(); stopDeviceExpiry(); stopDeclinePurge(); stopPlaytestPurge(); stopFeedbackPurge(); stopAuthPurge(); stopConnectOutcomePurge(); mailer?.close(); }); // the pool is closed by shutdown() after app.close(), so the metrics flush still has it

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, () => { shutdownAndExit(app, pool, code => process.exit(code)); });
}
await app.listen({ host: process.env.HOST ?? '0.0.0.0', port });
