// Pure logic of scripts/affected-specs.mjs: which spec files a change makes stale. No I/O here, so
// tests/unit/scripts/affected-specs.test.ts can cover it. The CLI reads git and the spec files and passes them in.
//
// Why: most red full gates came from a spec that names a selector, a visible text or a count a PR changed, and that
// nobody ran before merge. The rules below find those files; the small merge tier (rota `test.small`) runs them in full.

import { posix } from 'node:path';
import { RULES } from './gate-lib.mjs';

/** The suites with spec files, in run order (the gate step names of scripts/gate-lib.mjs). */
export const SUITES = ['visual', 'engines', 'ui-library', 'accounts', 'assets', 'deploy'];

/** Where a suite's spec files live. */
export const SUITE_DIRS = { visual: 'tests/visual', engines: 'tests/engines', 'ui-library': 'tests/ui-library', accounts: 'tests/accounts', assets: 'tests/assets', deploy: 'tests/deploy' };

/** Suites that always run whole: their package script names its own files. The selection lists the folder. */
export const WHOLE_SUITES = ['assets', 'deploy'];

/** A token that occurs in more than this many spec files is no signal (a common word or class) and selects nothing. */
export const COMMON_TOKEN_SPECS = 8;
/** Shortest token that can select a spec. */
export const MIN_TOKEN_LENGTH = 4;
/** Most tokens printed per spec as the reason. */
export const REASON_TOKENS = 3;

const specsIn = (suite, ...names) => names.map(n => `tests/${suite}/${n}.spec.ts`);
const ACCOUNTS = specsIn('accounts', 'accounts');
/** Engine specs that drive the built app online. The manual measurements are left out: they never run here. */
const ONLINE_ENGINES = specsIn('engines', 'online-app', 'online-in-step', 'online-return', 'online-tournament', 'team-room', 'webrtc', 'playtest-online',
  'weekly-event-online-app', 'live-watch-app');
const SAVE_VISUAL = specsIn('visual', 'visit-storage', 'guest-two-tabs', 'save-conflict', 'legacy-profiles', 'profile-deletion');
const SYNC_VISUAL = specsIn('visual', 'account-nudge', 'account-pill', 'account-tag', 'guest-two-tabs', 'save-conflict', 'visit-storage', 'profile-deletion', 'profile-menu');
const ONLINE_VISUAL = specsIn('visual', 'online-room-settings', 'open-match', 'live-watch', 'ranked-choice');
const matching = (...patterns) => p => patterns.some(re => re.test(p));

/**
 * Path rules: a changed file that matches selects spec files. One table, so more can be added.
 *   test     path of a changed file
 *   suite    every spec file of this suite is selected, or
 *   specs    the listed spec files (a test checks that each one exists)
 * Changes to logic name nothing a spec reads, so the source folders are mapped to their specs here.
 */
export const PATH_RULES = [
  // The match loop runs in the engine harness (tests/engines drives src/game through the real loop).
  { name: 'game-loop', test: p => p.startsWith('src/game/'), suite: 'engines' },
  { name: 'saving', test: matching(/^src\/storage\//, /^src\/app\/persistence\.ts$/), specs: [...SAVE_VISUAL, ...ACCOUNTS] },
  {
    name: 'sync',
    test: matching(/^src\/storage\/(sync|tab-|account-)/, /^src\/app\/(account-|cloud|identity|persistence|save-conflict|server-economy|economy-|result-queue|unsent-result|match-upload|replay-cloud)/,
      /^src\/ui\/(screens\/account|components\/(save-conflict|sole-profile-save|account-line|login-code))/),
    specs: [...SYNC_VISUAL, ...ACCOUNTS],
  },
  {
    name: 'online',
    test: matching(/^src\/net\//, /^src\/config\/net\.ts$/,
      /^src\/app\/(online|live-watch|watched-match|ticket-issuer|local-tickets|tournament-invites|presence|friends|challenges|ranked-mode|room-url|match-upload)/,
      /^src\/ui\/(screens\/(online-|team-room|watch-|ranked-choice)|components\/(online-|live-count|friend-challenge))/),
    specs: [...ONLINE_VISUAL, ...ONLINE_ENGINES, ...ACCOUNTS],
  },
  { name: 'server', test: matching(/^packages\/(server|shared)\/(src|migrations)\//), specs: [...ONLINE_ENGINES, ...ACCOUNTS] },
  // The wire contract and the shared text are bundled into the client too.
  { name: 'shared', test: matching(/^packages\/shared\/src\//), specs: ONLINE_VISUAL },
  {
    name: 'part-images',
    test: matching(/^src\/render\/(skins\/|ball|blob|menu-ball)/, /^src\/data\/(items|colors|balls)\.ts$/, /^src\/ui\/components\/logo\.ts$/, /^docs\/item-images\//,
      /^tests\/assets\//, /^scripts\/(asset-|check-body-parts|check-head-shapes|item-image-paths)/),
    suite: 'assets',
  },
  // The home bar's geometry is measured there; the style's words do not name that file (#3346).
  { name: 'home-styles', test: matching(/^src\/styles\/screens\/(main-menu|home-[a-z-]+)\.css$/), specs: ['tests/ui-library/panel.spec.ts'] },
  // The Caddyfile, the deploy scripts and the language entries: the gate's own rule.
  { name: 'deploy', test: RULES.find(r => r.name === 'deploy').test, suite: 'deploy' },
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

const LITERAL_HOLE = '\0';
/**
 * The repo paths a test module names in its strings (imports, `import()`, `readFileSync`, dev-server URLs), as patterns:
 * `${...}` stands for any text. `/x` is the repo root (the dev server serves it), `./x` is relative to the module.
 */
export function loadedPaths({ path, text }) {
  const out = [];
  for (const line of text.split('\n')) {
    if (/^\s*(\/\/|\/\*|\*)/.test(line)) continue;
    for (const literal of stringLiterals(line)) {
      let value = literal.replace(/\$\{[^}]*\}/g, LITERAL_HOLE).replace(/[?#].*$/, '');
      value = value.startsWith(`${LITERAL_HOLE}/`) ? value.slice(2) : value;
      if (/\s/.test(value) || !/[./]/.test(value)) continue;
      if (value.startsWith('.')) value = posix.join(posix.dirname(path), value);
      value = value.replace(/^\//, '');
      // A pattern that starts with a hole, or a bare top folder, would match nearly any file.
      if (!/^[\w@-][\w.@-]*/.test(value) || /^[\w.-]+\/?$/.test(value) && !/\.\w+$/.test(value)) continue;
      out.push(new RegExp(`^${value.split(LITERAL_HOLE).map(escape).join('.*')}${value.endsWith('/') ? '' : '$'}`));
    }
  }
  return out;
}

/** The names a test can load `file` by: the path, without extension, its folder when it is an index, and the URL of a public file. */
const loadNames = file => [file, file.replace(/\.[cm]?[jt]s$/, ''), file.replace(/\/index\.[cm]?[jt]s$/, ''), file.replace(/^public\//, '')];

/** Spec paths that load one of the removed files by path, directly or through a helper, as `Map(spec -> removed files)`. */
export function specsLoading(removed, specs, helpers) {
  const found = new Map();
  if (removed.length === 0) return found;
  const add = (spec, file) => found.set(spec, [...new Set([...(found.get(spec) ?? []), file])]);
  const known = new Set(specs.map(s => s.path));
  for (const module of [...specs, ...helpers]) {
    const patterns = loadedPaths(module);
    for (const file of removed) {
      if (!patterns.some(re => loadNames(file).some(name => re.test(name)))) continue;
      if (known.has(module.path)) add(module.path, file);
      else for (const spec of specsImporting([module.path], specs, helpers)) add(spec, file);
    }
  }
  return found;
}

/**
 * The spec files a change makes stale.
 *   changed  repo-relative changed paths
 *   removed  those of `changed` that no longer exist (deleted, or the old name of a rename)
 *   diff     `git diff --no-renames <base> -- <changed>` text
 *   specs    every spec file as `{ path, text }`
 *   helpers  the other modules under tests/, same shape: the specs reach a changed helper through them
 *   env      environment of the run, decides which MANUAL_SPECS are off
 * Returns `{ selected: [{ path, suite, reasons: [{ rule, tokens }] }], manual: [{ path, env }], excluded: [{ path, tokens }], common }`,
 * in suite then path order. A suite of WHOLE_SUITES appears as its folder.
 * `manual`: files a rule picked that cannot run because their variable is unset; they are not in `selected`.
 * `excluded`: files that name a changed token but are never selected by one (NEVER_BY_TOKEN).
 * `common`: tokens that more than COMMON_TOKEN_SPECS files name; they select nothing.
 * Rule a: a changed spec file. Rule b: PATH_RULES. Rule g: a changed module under tests/ selects the specs that import it.
 * Rule r: a removed file selects the specs that load it by path. Rule c: tokens of the diff. No rule is capped.
 */
export function selectSpecs({ changed, removed = [], diff, specs, helpers = [], env = {} }) {
  const known = new Map(specs.map(s => [s.path, s]));
  const picked = new Map();
  const add = (path, reason) => {
    const entry = picked.get(path) ?? { path, suite: suiteOf(path.endsWith('/') ? `${path}x` : path), reasons: [] };
    entry.reasons.push(reason);
    picked.set(path, entry);
  };
  // a
  for (const path of changed) if (isSpec(path) && known.has(path)) add(path, { rule: 'changed spec', tokens: [] });
  // b
  for (const rule of PATH_RULES) {
    if (!changed.some(rule.test)) continue;
    const reason = { rule: rule.name, tokens: [] };
    if (WHOLE_SUITES.includes(rule.suite)) add(`${SUITE_DIRS[rule.suite]}/`, reason);
    else for (const s of specs) if (rule.specs ? rule.specs.includes(s.path) : suiteOf(s.path) === rule.suite) add(s.path, reason);
  }
  // g
  for (const path of specsImporting(changed.filter(p => p.startsWith('tests/')), specs, helpers)) add(path, { rule: 'changed helper', tokens: [] });
  // r
  for (const [path, files] of specsLoading(removed, specs, helpers)) add(path, { rule: 'loads removed file', tokens: files });
  // c
  const hits = new Map(), common = [];
  for (const token of tokensOf(diff)) {
    const pattern = boundary(token);
    const naming = specs.filter(s => names(s.text, token, pattern));
    if (naming.length > COMMON_TOKEN_SPECS) common.push(token);
    if (naming.length === 0 || naming.length > COMMON_TOKEN_SPECS) continue;
    for (const s of naming) hits.set(s.path, [...(hits.get(s.path) ?? []), token]);
  }
  const excluded = [];
  for (const [path, tokens] of hits) {
    if (NEVER_BY_TOKEN.includes(path) && !picked.has(path)) excluded.push({ path, tokens });
    // A spec that another rule picked also shows the tokens that name it.
    else add(path, { rule: 'token', tokens });
  }
  const manual = manualOff(env).filter(m => picked.delete(m.path));
  const order = path => SUITES.indexOf(suiteOf(path)) * 1e6;
  const selected = [...picked.values()].sort((x, y) => order(x.path) - order(y.path) || (x.path < y.path ? -1 : 1));
  return { selected, manual, excluded, common };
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

/** What the token rule left out, so that nothing is left out without a word. */
export function leftOutLines({ excluded, common }) {
  const list = tokens => `${tokens.slice(0, REASON_TOKENS).map(t => JSON.stringify(t)).join(', ')}${tokens.length > REASON_TOKENS ? ` and ${tokens.length - REASON_TOKENS} more` : ''}`;
  return [
    ...excluded.map(({ path, tokens }) => `${path}: NOT RUN, names ${list(tokens)}; the pixel catalogue runs only in the full gate`),
    ...(common.length ? [`${common.length} changed word(s) select nothing, more than ${COMMON_TOKEN_SPECS} spec files name each: ${list(common)}`] : []),
  ];
}

/** `'file with space'` for a shell. */
export const shellQuote = s => `'${s.replace(/'/g, `'\\''`)}'`;
