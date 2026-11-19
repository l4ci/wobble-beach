// Evidence of a failed gate step that survives the scratch tree (#1218). The merge gate runs in a scratch
// tree it deletes afterwards, so the step logs and Playwright's `test-results` (error context, traces) were
// lost with it. gate.mjs calls this on failure and prints where the copy went.
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Playwright output folders under `root`, two levels deep at most (`test-results`, `tests/engines/test-results`). */
export function findTestResults(root, depth = 3) {
  const found = [];
  const walk = (dir, level) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === '.git' || name === 'dist' || name === 'dist-cloud') continue;
      const path = join(dir, name);
      if (!statSync(path).isDirectory()) continue;
      if (name === 'test-results') found.push(path);
      else if (level < depth) walk(path, level + 1);
    }
  };
  walk(root, 1);
  return found;
}

/** Copies the gate logs and every test-results folder into `dest`; returns the paths written (relative to `dest`). */
export function keepFailureEvidence({ root, logDir, dest }) {
  mkdirSync(dest, { recursive: true });
  const kept = [];
  if (existsSync(logDir)) { cpSync(logDir, join(dest, 'logs'), { recursive: true }); kept.push('logs'); }
  for (const dir of findTestResults(root)) {
    const target = relative(root, dir).split(/[\\/]/).join('_');
    cpSync(dir, join(dest, target), { recursive: true });
    kept.push(target);
  }
  return kept;
}
