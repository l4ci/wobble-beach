// Evidence of a failed test run that survives the scratch tree (#1218). The merge gate runs the suites in a
// scratch tree it deletes afterwards, so Playwright's output (traces, error context, pixel diffs) was lost with
// it. tests/support/keep-failure-reporter.ts copies a failed run's output folders with `keepFolder`; gate.mjs
// copies the step logs it alone has the same way.
//
// The keep root may be a folder someone else owns (`GATE_KEEP_DIR=/tmp`), so this code writes only into its own
// subfolder `wobble-gate-keep/` and deletes only folders it made itself: an exact name, a marker file inside.
import { cpSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { BROWSER } from './gate-lib.mjs';

/** How many kept folders stay in the keep root; older ones go when a new one is copied. */
export const KEEP_LIMIT = 10;
/** The only folder inside `$GATE_KEEP_DIR` (or the temp dir) this code writes into or prunes. */
export const KEEP_SUBDIR = 'wobble-gate-keep';
/** Every kept folder holds this file; a folder without it is never deleted. */
export const KEEP_MARKER = '.wobble-gate-keep';
/** The labels of kept folders: one per Playwright step of the gate (each config names its own), plus the gate script's step logs. */
export const KEEP_NAMES = [...BROWSER, 'gate-logs'];

const KEPT = new RegExp(`^(${KEEP_NAMES.join('|')})-(\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-\\d{3}Z)$`);
const repoRoot = resolve(import.meta.dirname, '..');

/** The folder kept folders go under: `$GATE_KEEP_DIR`, else the system temp dir (the subfolder is added by `keepFolder`). */
export function keepBase(env = process.env) {
  return env.GATE_KEEP_DIR || tmpdir();
}

/** Why `base` may not hold kept folders, or null. A root, the home folder or the repository would invite damage. */
export function refusal(base) {
  const dir = resolve(base);
  if (dir === resolve('/')) return 'it is the file system root';
  if (dir === resolve(homedir())) return 'it is the home folder';
  if (dir === repoRoot) return 'it is the repository root';
  return null;
}

/** True for a folder this code made: a real directory (not a link), pattern name, marker file inside. */
function isKept(root, name) {
  if (!KEPT.test(name)) return false;
  try {
    if (!lstatSync(join(root, name)).isDirectory()) return false;
    return lstatSync(join(root, name, KEEP_MARKER)).isFile();
  } catch { return false; }
}

/** Keeps the newest `limit` kept folders of `root` (by the timestamp in the name) and removes the rest. Nothing else is touched. */
export function pruneKept(root, limit = KEEP_LIMIT) {
  const stamp = name => KEPT.exec(name)[2];
  const kept = readdirSync(root).filter(name => isKept(root, name))
    .sort((a, b) => stamp(b).localeCompare(stamp(a)) || b.localeCompare(a));   // newest first; the ISO stamp sorts as text
  for (const name of kept.slice(limit)) rmSync(join(root, name), { recursive: true, force: true });
}

/**
 * Copies the folders `srcs` to `<base>/wobble-gate-keep/<name>-<timestamp>` (one folder: its content; several: each
 * under its own name) and prunes to `limit`. Returns the new path, or null when nothing was kept: no source folder
 * exists, or `base` is refused (a line says why; nothing throws for that). Links are copied as links, broken ones too.
 */
export function keepFolder({ srcs, name, base = keepBase(), limit = KEEP_LIMIT, now = new Date() }) {
  if (!KEEP_NAMES.includes(name)) throw new Error(`keepFolder: unknown name "${name}"`);
  const why = refusal(base);
  if (why) { console.log(`not keeping the output of the failed run: GATE_KEEP_DIR ${base} is not allowed, ${why}`); return null; }
  const present = srcs.filter(src => { try { return lstatSync(src).isDirectory(); } catch { return false; } });
  if (!present.length) return null;
  const root = join(base, KEEP_SUBDIR);
  const dest = join(root, `${name}-${now.toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(dest, { recursive: true });
  for (const src of present) {
    cpSync(src, present.length === 1 ? dest : join(dest, basename(src)), { recursive: true, dereference: false, verbatimSymlinks: true });
  }
  writeFileSync(join(dest, KEEP_MARKER), 'made by scripts/gate-keep.mjs; folders without this file are never pruned\n');
  pruneKept(root, limit);
  return dest;
}

