import { createPool } from './db';
import { formatReport, reconcileReport, takeBaseline } from './economy-reconcile';

// Operator command (#1513, #1347 plan T4): `node dist/economy-report.mjs [--baseline] [--json]` in the api container
// (docs/account-operations.md). Without a flag it only reads, in one read-only transaction. It never migrates.
const MODES = ['--baseline'] as const;
const args = process.argv.slice(2);
const url = process.env.DATABASE_URL;
const modes = args.filter(a => (MODES as readonly string[]).includes(a));
if (args.some(a => a !== '--json' && !(MODES as readonly string[]).includes(a)) || modes.length > 1 || !url) {
  console.error(url ? 'Usage: node dist/economy-report.mjs [--baseline] [--json]' : 'economy-report: DATABASE_URL is required');
  process.exit(1);
}
const json = args.includes('--json'), pool = createPool(url);
try {
  if (modes[0] === '--baseline') {
    const r = await takeBaseline(pool, Date.now());
    console.log(json ? JSON.stringify(r) : `economy-report baseline: ${r.stored} profiles stored, ${r.kept} kept from an earlier run`);
  } else {
    const report = await reconcileReport(pool);
    console.log(json ? JSON.stringify(report, null, 2) : formatReport(report));
  }
} catch (e) {
  console.error(`economy-report failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
