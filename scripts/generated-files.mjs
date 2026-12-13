// Write or check generated files (gen-legal, gen-not-found). Without `--check` it writes every file; with `--check`
// it compares them in memory and exits 1 when one is missing or differs (part of pnpm check).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** `files`: path to content. `what` names the files in the up-to-date line; `regen` is the command that fixes drift. */
export function writeOrCheck(files, what, regen) {
  if (!process.argv.includes('--check')) {
    for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); }
    return;
  }
  const stale = Object.keys(files).filter(path => { try { return readFileSync(path, 'utf8') !== files[path]; } catch { return true; } });
  if (stale.length) { console.error(`${stale.join(', ')} stale: run ${regen}`); process.exit(1); }
  console.log(`${what} up to date`);
}
