// Pure logic of scripts/affected-specs.mjs: which spec files a change makes stale. No I/O here, so
// tests/unit/scripts/affected-specs.test.ts can cover it. The CLI reads git and the spec files and passes them in.
//
// Why: most red full gates came from a spec that names a selector, a visible text or a count a PR changed, and that
// nobody ran before merge. The rules below find those files; the small merge tier (rota `test.small`) runs them in full.

import { posix } from 'node:path';

/** The suites with spec files, in run order (the gate step names of scripts/gate-lib.mjs). */
export const SUITES = ['visual', 'engines', 'ui-library', 'accounts'];

/** Where a suite's spec files live. */
export const SUITE_DIRS = { visual: 'tests/visual', engines: 'tests/engines', 'ui-library': 'tests/ui-library', accounts: 'tests/accounts' };

/** A token that occurs in more than this many spec files is no signal (a common word or class) and selects nothing. */
export const COMMON_TOKEN_SPECS = 8;
/** Shortest token that can select a spec. */
export const MIN_TOKEN_LENGTH = 4;
/** Most spec files the token rule selects (the other rules are never capped). */
export const TOKEN_RULE_CAP = 15;
/** Most tokens printed per spec as the reason. */
export const REASON_TOKENS = 3;

/**
 * Path rules: a changed file that matches selects the spec files of one suite. One table, so more can be added.
 *   test     path of a changed file
 *   suite    the suite whose spec files are all selected
 */
export const PATH_RULES = [
  // The match loop runs in the engine harness (tests/engines drives src/game through the real loop).
  { name: 'game-loop', test: p => p.startsWith('src/game/'), suite: 'engines' },
];

/**
 * Spec files the token rule never selects (only rule a does). tests/visual/compare.spec.ts is the whole pixel catalogue
 * (hundreds of scenarios, the longest file of the gate): the small tier accepts the pixel risk, the full gate on `main` covers it.
 * Rule a still runs it when the PR changes it.
 */
export const NEVER_BY_TOKEN = ['tests/visual/compare.spec.ts'];

/**
 * Manual measurements: minutes of wall-clock time each, so the engines config registers them only while their variable is set
 * (tests/engines/playwright.config.ts reads this table). Asked for one of them without it, Playwright exits 1 with "No tests found",
 * so whatever rule picks such a file, it goes to `manual` and is reported as not run.
 */
export const MANUAL_SPECS = [
  { path: 'tests/engines/online-stalls.spec.ts', env: 'WB_STALLS' },
  { path: 'tests/engines/online-experience.spec.ts', env: 'WB_EXPERIENCE' },
  { path: 'tests/engines/online-watch.spec.ts', env: 'WB_WATCH' },
  { path: 'tests/engines/network-gap.spec.ts', env: 'WB_NETWORK_GAP' },
];
/** The manual specs that `env` leaves switched off. */
export const manualOff = env => MANUAL_SPECS.filter(m => !env[m.env]);

const isSpec = p => /^tests\/(visual|engines|ui-library|accounts)\/(?:.+\/)?[^/]+\.spec\.ts$/.test(p);
export const suiteOf = p => SUITES.find(s => p.startsWith(`${SUITE_DIRS[s]}/`)) ?? null;
export const isSpecFile = isSpec;

/**
 * A changed file whose diff can name something a spec reads: what the browser or the server ships (source, styles,
 * templates, the wire contract, the catalogue). Not tests, refs, locks, docs, and not tool scripts, config or `.rota/`:
 * no spec observes those, so their words ("accounts", "utf8", ".css") only select specs by chance.
 *   src/                    the game, its styles and the i18n catalogues
 *   packages/shared/src/    wire contract and shared text, bundled into the client and the server
 *   packages/server/src/    what the account specs drive
 *   tools/ui-library/       the catalogue the ui-library specs open
 *   index.html, public/     the shell page and static pages (404, privacy, imprint)
 * build/ is left out: it generates files at build time, no spec reads its source text.
 */
export function isTokenSource(path) {
  if (/^tests\//.test(path) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(path)) return false;
  if (/(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(path) || /\.lock$/.test(path)) return false;
  if (/\.md$/.test(path)) return false;
  if (!/^(src\/|packages\/shared\/src\/|packages\/server\/src\/|tools\/ui-library\/|public\/|index\.html$)/.test(path)) return false;
  return /\.(ts|tsx|js|mjs|css|html|json)$/.test(path);
}

/**
 * Added and removed lines per file of a unified diff (`git diff --no-renames`). Only files `isTokenSource` accepts;
 * import lines and pure comment lines are dropped (they name no UI).
 */
export function changedLines(diffText) {
  const lines = [];
  let file = null;
  for (const line of diffText.split('\n')) {
    const head = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (head) { file = head[2]; continue; }
    if (file === null || !isTokenSource(file)) continue;
    if (!/^[+-]/.test(line) || /^(\+\+\+|---)( |$)/.test(line)) continue;
    const text = line.slice(1);
    if (/^\s*(\/\/|\/\*|\*|<!--)/.test(text) || /^\s*(import\b|export\b.*\bfrom\b)/.test(text)) continue;
    lines.push({ file, text, removed: line[0] === '-' });
  }
  return lines;
}

const STRING = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;

/** The contents of the string literals on one line (single, double and backtick quotes). */
export function stringLiterals(text) {
  return [...text.matchAll(STRING)].map(m => m[1] ?? m[2] ?? m[3]);
}

const word = '[A-Za-z_][\\w-]*';

/**
 * The tokens a spec could name that one changed line carries: element ids, class names, `data-*` attribute names and
 * values, i18n keys and whole visible-text literals. Shorter than MIN_TOKEN_LENGTH are dropped later by `tokensOf`.
 * `css`: the file is a stylesheet, so `.name` and `#name` in a selector are classes and ids.
 */
export function lineTokens(text, css = false) {
  const out = new Set();
  // Markup, anywhere on the line (also inside a multi-line template literal, where no quote opens on this line).
  for (const m of text.matchAll(/\bid=\\?["']([^"'\\]+)/g)) out.add(m[1]);
  for (const m of text.matchAll(/\bclass(?:Name)?=\\?["']([^"'\\]+)/g)) for (const c of m[1].split(/\s+/)) out.add(c);
  for (const m of text.matchAll(/\b(data-[a-z][\w-]*)(?:=\\?["']([^"'\\]*))?/g)) { out.add(m[1]); if (m[2]) out.add(m[2]); }
  if (css) for (const m of text.matchAll(new RegExp(`[.#](${word})`, 'g'))) out.add(m[1]);
  for (const lit of stringLiterals(text)) {
    const value = lit.trim();
    if (!/[A-Za-z]/.test(value)) continue;
    out.add(value);                                              // key or visible text, whole
    if (/^[\w./-]+$/.test(value) && /^\.{0,2}\//.test(value)) continue;
    // Selectors and attribute names inside a literal: '#menu .play-btn', '[data-screen="home"]', 'class="a b"', classList.add('x').
    for (const m of value.matchAll(new RegExp(`[.#](${word})`, 'g'))) out.add(m[1]);
    for (const m of value.matchAll(/\b(data-[a-z][\w-]*)(?:=\\?["']?([^"'\]\s]*))?/g)) { out.add(m[1]); if (m[2]) out.add(m[2]); }
    for (const m of value.matchAll(/\bid=["']?([^"'\s>]+)/g)) out.add(m[1]);
    for (const m of value.matchAll(/\bclass=["']?([^"'>]+)/g)) for (const c of m[1].split(/\s+/)) out.add(c);
  }
  return [...out].map(t => t.trim()).filter(Boolean);
}

/** Distinct tokens of the diff's changed lines (added and removed), long enough to be a signal. */
export function tokensOf(diffText) {
  const tokens = new Set();
  for (const { file, text } of changedLines(diffText)) {
    for (const t of lineTokens(text, file.endsWith('.css'))) {
      // A bare file extension (`.css`) or a path (`./x`, `../y/z`) names no UI.
      if (t.length >= MIN_TOKEN_LENGTH && !/^\.[\w-]+$/.test(t) && !/^\.{0,2}\/[\w./-]*$/.test(t)) tokens.add(t);
    }
  }
  return [...tokens];
}

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Does the spec text name the token? A word match: `menu` does not hit `menu-item`. */
function names(text, token, pattern) {
  return text.includes(token) && pattern.test(text);
}
const boundary = token => new RegExp(`(?<![\\w-])${escape(token)}(?![\\w-])`);

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])(\.[^'"]+)\1/g;
/** The paths a module's relative imports can mean: as written, or without the extension. */
function importsOf({ path, text }) {
  return [...text.matchAll(IMPORT)].flatMap(m => {
    const target = posix.join(posix.dirname(path), m[2]);
    return [target, `${target}.ts`, `${target}.js`, `${target}.mjs`];
  });
}

/** Paths of the specs that import one of the changed files, directly or through another of `helpers`. */
export function specsImporting(changed, specs, helpers) {
  const importers = new Map();
  for (const file of [...specs, ...helpers]) for (const target of importsOf(file)) importers.set(target, [...(importers.get(target) ?? []), file.path]);
  const reached = new Set(changed);
  // A Set also visits what is added while it is walked.
  for (const path of reached) for (const importer of importers.get(path) ?? []) reached.add(importer);
  return specs.map(s => s.path).filter(p => reached.has(p) && !changed.includes(p));
}

/**
 * The spec files a change makes stale.
 *   changed  repo-relative changed paths
 *   diff     `git diff --no-renames <base> -- <changed>` text
 *   specs    every spec file as `{ path, text }`
 *   helpers  the other modules under tests/, same shape: the specs reach a changed helper through them
 *   env      environment of the run, decides which MANUAL_SPECS are off
 * Returns `{ selected: [{ path, suite, reasons: [{ rule, tokens }] }], manual: [{ path, env }], dropped }`, in suite then path order.
 * `manual`: files a rule picked that cannot run because their variable is unset; they are not in `selected`.
 * Rule a: a changed spec file. Rule b: PATH_RULES. Rule c: tokens of the diff, with the common cut (COMMON_TOKEN_SPECS),
 * the never-by-token files (NEVER_BY_TOKEN) and the cap (TOKEN_RULE_CAP, most token hits first).
 * Rule g: a changed module under tests/ selects the specs that import it. Only rule c is capped.
 */
export function selectSpecs({ changed, diff, specs, helpers = [], env = {} }) {
  const known = new Map(specs.map(s => [s.path, s]));
  const picked = new Map();
  const add = (path, reason) => {
    const entry = picked.get(path) ?? { path, suite: suiteOf(path), reasons: [] };
    entry.reasons.push(reason);
    picked.set(path, entry);
  };
  // a
  for (const path of changed) if (isSpec(path) && known.has(path)) add(path, { rule: 'changed spec', tokens: [] });
  // b
  for (const rule of PATH_RULES) {
    if (!changed.some(rule.test)) continue;
    for (const s of specs) if (suiteOf(s.path) === rule.suite) add(s.path, { rule: rule.name, tokens: [] });
  }
  // g
  for (const path of specsImporting(changed.filter(p => p.startsWith('tests/')), specs, helpers)) add(path, { rule: 'changed helper', tokens: [] });
  // c
  const hits = new Map();
  for (const token of tokensOf(diff)) {
    const pattern = boundary(token);
    const naming = specs.filter(s => names(s.text, token, pattern));
    if (naming.length === 0 || naming.length > COMMON_TOKEN_SPECS) continue;
    for (const s of naming) {
      if (NEVER_BY_TOKEN.includes(s.path)) continue;
      hits.set(s.path, [...(hits.get(s.path) ?? []), token]);
    }
  }
  const viaToken = [...hits.entries()].filter(([path]) => !picked.has(path));
  const ranked = viaToken.sort((x, y) => y[1].length - x[1].length || (x[0] < y[0] ? -1 : 1));
  for (const [path, tokens] of ranked.slice(0, TOKEN_RULE_CAP)) add(path, { rule: 'token', tokens });
  // A spec that another rule picked also shows the tokens that name it.
  for (const [path, tokens] of hits) if (picked.has(path) && !picked.get(path).reasons.some(r => r.rule === 'token')) add(path, { rule: 'token', tokens });
  const manual = manualOff(env).filter(m => picked.delete(m.path));
  const order = path => SUITES.indexOf(suiteOf(path)) * 1e6;
  const selected = [...picked.values()].sort((x, y) => order(x.path) - order(y.path) || (x.path < y.path ? -1 : 1));
  return { selected, manual, dropped: Math.max(0, ranked.length - TOKEN_RULE_CAP) };
}

/** Selected paths grouped by suite, in SUITES order, suites without a file left out. */
export function bySuite(selected) {
  return SUITES.map(suite => ({ suite, files: selected.filter(s => s.suite === suite).map(s => s.path) })).filter(g => g.files.length > 0);
}

/** One line per spec for the explanation on stderr: `path  rule[, rule]  (tokens: a, b, c)`. */
export function reasonLines(selected) {
  return selected.map(({ path, reasons }) => {
    const rules = [...new Set(reasons.map(r => r.rule))].join(', ');
    const tokens = reasons.flatMap(r => r.tokens).slice(0, REASON_TOKENS);
    return `${path}  [${rules}]${tokens.length ? `  tokens: ${tokens.map(t => JSON.stringify(t)).join(', ')}` : ''}`;
  });
}

/** One line per manual spec that was picked but stays out of the run. */
export const manualLines = manual => manual.map(({ path, env }) => `${path}: NOT RUN, manual measurement (set ${env}=1 to run it)`);

/** `'file with space'` for a shell. */
export const shellQuote = s => `'${s.replace(/'/g, `'\\''`)}'`;
