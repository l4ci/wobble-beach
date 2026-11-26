import { createPool } from './db';
import { formatLate } from './economy-cutover';
import { formatReport, reconcileReport, takeBaseline } from './economy-reconcile';
import { pgEconomyCutover } from './pg-economy-cutover';

// Operator command (#1513, #1347 plan T4): `node dist/economy-report.mjs [--baseline | --late | --write-late] [--json]` in the
// api container (docs/account-operations.md). Without a flag it only reads, in one read-only transaction. It never migrates.
// After a rollback (#1347 T6, #1532): `--late` lists the rows booked after the close for tickets issued while live; after the
// 24 h the client keeps sending, `--write-late` adds their gold and XP to the saves once (#1347 Q6). Nothing else runs it.
const MODES = ['--baseline', '--late', '--write-late'] as const;
const args = process.argv.slice(2);
const url = process.env.DATABASE_URL;
const modes = args.filter(a => (MODES as readonly string[]).includes(a));
if (args.some(a => a !== '--json' && !(MODES as readonly string[]).includes(a)) || modes.length > 1 || !url) {
  console.error(url ? 'Usage: node dist/economy-report.mjs [--baseline | --late | --write-late] [--json]' : 'economy-report: DATABASE_URL is required');
  process.exit(1);
}
const json = args.includes('--json'), pool = createPool(url);
try {
  if (modes[0] === '--baseline') {
    const r = await takeBaseline(pool, Date.now());
    console.log(json ? JSON.stringify(r) : `economy-report baseline: ${r.stored} profiles stored, ${r.kept} kept from an earlier run`);
  } else if (modes[0] === '--late') {
    const rows = await pgEconomyCutover(pool).late();
    console.log(json ? JSON.stringify(rows, null, 2) : formatLate(rows));
  } else if (modes[0] === '--write-late') {
    const r = await pgEconomyCutover(pool).writeLate(Date.now());
    console.log(json ? JSON.stringify(r) : `economy-report --write-late: ${r.written} profiles written back (gold ${r.gold}, xp ${r.xp}), ${r.skipped} skipped (no longer in the save)`);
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
