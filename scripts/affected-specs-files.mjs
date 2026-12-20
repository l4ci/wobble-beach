// What scripts/affected-specs.mjs and scripts/gate.mjs read from git and the test tree. The selection itself is pure: affected-specs-lib.mjs, gate-lib.mjs.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { isSpecFile } from './affected-specs-lib.mjs';

/** Changed paths against the merge base with `base`: committed, uncommitted and untracked, both paths of a renamed file. Throws when git fails. */
export function changedFiles(root, base) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\n').filter(Boolean);
  const [mergeBase] = git('merge-base', 'HEAD', base);
  return [...new Set([...git('diff', '--no-renames', '--name-only', mergeBase), ...git('ls-files', '--others', '--exclude-standard')])];
}

/** The spec files and every other module under tests/ (unit tests left out), as `{ path, text }`. */
export function readTestModules(root) {
  const specs = [], helpers = [];
  for (const rel of readdirSync(`${root}/tests`, { recursive: true })) {
    const path = `tests/${String(rel).replaceAll('\\', '/')}`;
    if (!/\.[cm]?[jt]s$/.test(path) || /\.test\.|\/(node_modules|__out__)\//.test(path)) continue;
    (isSpecFile(path) ? specs : helpers).push({ path, text: readFileSync(`${root}/${path}`, 'utf8') });
  }
  return { specs, helpers };
}
