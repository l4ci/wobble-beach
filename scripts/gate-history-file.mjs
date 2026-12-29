// Where the gate history lives and how a run is appended to it (used by scripts/gate.mjs and scripts/gate-history.mjs).
// The gate usually runs in a scratch tree that is deleted afterwards, so the file sits in the project's stable scratch root
// (`rota git tmp-dir`, the gitignored `.rota/tmp/` of the main checkout) and only falls back to the current tree.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const defaultRun = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 }).trim();

/** `WB_GATE_HISTORY` (an override for tests), else `<rota git tmp-dir>/gate-history.jsonl`, else `tests/visual/__out__/gate-history.jsonl`. */
export function historyPath(root, env = process.env, run = defaultRun) {
  if (env.WB_GATE_HISTORY) return env.WB_GATE_HISTORY;
  try {
    const dir = run('rota', ['git', 'tmp-dir'], root);
    if (dir) return `${dir.replace(/\/$/, '')}/gate-history.jsonl`;
  } catch { /* rota missing or not a rota project */ }
  return `${root}/tests/visual/__out__/gate-history.jsonl`;
}

/** HEAD sha (short), its tree and branch name (or "detached") of the tree; "unknown" when git fails. */
export function gitIdentity(root, run = defaultRun) {
  const git = (...a) => { try { return run('git', a, root); } catch { return ''; } };
  return { sha: git('rev-parse', '--short', 'HEAD') || 'unknown', tree: git('rev-parse', 'HEAD^{tree}') || 'unknown', branch: git('symbolic-ref', '--quiet', '--short', 'HEAD') || 'detached' };
}

/** Appends one record as a JSON line. Never throws: a failure returns the warning text instead. */
export function appendHistory(path, record) {
  try {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify(record)}\n`);
    return null;
  } catch (error) {
    return `gate: could not write the history (${error.message})`;
  }
}
