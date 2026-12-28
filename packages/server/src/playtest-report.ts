import { createPool } from './db';
import { pgPlaytestStore, playtestMatches } from './pg-playtest-store';
import { formatPlaytest, summarizePlaytest } from './playtest-summary';

// Operator command (#2982): `node dist/playtest-report.mjs [--json]` in the api container (docs/deploy.md). It only reads and never migrates.
const args = process.argv.slice(2), url = process.env.DATABASE_URL;
if (args.some(a => a !== '--json') || !url) {
  console.error(url ? 'Usage: node dist/playtest-report.mjs [--json]' : 'playtest-report: DATABASE_URL is required');
  process.exit(1);
}
const pool = createPool(url);
try {
  const summary = summarizePlaytest(await pgPlaytestStore(pool).all(), await playtestMatches(pool));
  console.log(args.includes('--json') ? JSON.stringify(summary, null, 2) : formatPlaytest(summary));
} catch (e) {
  console.error(`playtest-report failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
