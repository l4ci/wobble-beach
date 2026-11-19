// Evidence of a failed test run that survives the scratch tree (#1218). The merge gate runs the suites in a
// scratch tree it deletes afterwards, so Playwright's output (traces, error context, pixel diffs) was lost with
// it. tests/support/keep-failure-reporter.ts copies a failed run's output folder with `keepFolder`; gate.mjs
// copies the step logs it alone has the same way.
import { cpSync, lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** How many kept folders stay in the keep root; older ones go when a new one is copied. */
export const KEEP_LIMIT = 10;

/** Where kept folders go: `$GATE_KEEP_DIR`, else a folder in the system temp dir. */
export function keepRoot(env = process.env) {
  return env.GATE_KEEP_DIR || join(tmpdir(), 'wobble-gate-keep');
}

/** Keeps the newest `limit` folders of `root` (by modification time) and removes the rest. Links are never followed. */
export function pruneKept(root, limit = KEEP_LIMIT) {
  const folders = [];
  for (const name of readdirSync(root)) {
    const stat = lstatSync(join(root, name));   // lstat: a link, even a broken one, is not a folder to follow
    if (stat.isDirectory()) folders.push({ name, mtime: stat.mtimeMs });
  }
  folders.sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? 1 : -1));
  for (const { name } of folders.slice(limit)) rmSync(join(root, name), { recursive: true, force: true });
}

/**
 * Copies `src` to `<root>/<name>-<timestamp>` and prunes the root to `limit` folders. Returns the new path,
 * or null when `src` does not exist (nothing to keep). Links inside `src` are copied as links, broken ones too.
 */
export function keepFolder({ src, name, root = keepRoot(), limit = KEEP_LIMIT, now = new Date() }) {
  try { if (!lstatSync(src).isDirectory()) return null; } catch { return null; }
  const dest = join(root, `${name}-${now.toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(root, { recursive: true });
  cpSync(src, dest, { recursive: true, dereference: false, verbatimSymlinks: true });
  pruneKept(root, limit);
  return dest;
}
