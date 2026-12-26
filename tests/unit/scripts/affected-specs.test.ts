import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { COMMON_TOKEN_SPECS, MANUAL_SPECS, NEVER_BY_TOKEN, PATH_RULES, TOKEN_RULE_CAP, bySuite, changedLines, isTokenSource, lineTokens, manualLines, reasonLines, selectSpecs, shellQuote, tokensOf } from '../../../scripts/affected-specs-lib.mjs';

type Spec = { path: string; text: string };
const spec = (path: string, text = ''): Spec => ({ path, text });
const diffOf = (file: string, ...body: string[]) => [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, '@@ -1,1 +1,1 @@', ...body].join('\n');
const paths = (r: { selected: { path: string }[] }) => r.selected.map(s => s.path);

describe('rule a: a changed spec file selects itself', () => {
  it('selects changed specs of the four suites, not other tests or specs that are gone', () => {
    const specs = [spec('tests/visual/a.spec.ts'), spec('tests/ui-library/b.spec.ts'), spec('tests/accounts/c.spec.ts'), spec('tests/engines/d.spec.ts')];
    const r = selectSpecs({ changed: ['tests/visual/a.spec.ts', 'tests/accounts/c.spec.ts', 'tests/unit/x.test.ts', 'tests/visual/gone.spec.ts'], diff: '', specs });
    expect(paths(r)).toEqual(['tests/visual/a.spec.ts', 'tests/accounts/c.spec.ts']);
    expect(r.selected[0].reasons[0].rule).toBe('changed spec');
  });
});

describe('rule b: path rules', () => {
  it('selects every engine spec for a change under src/game, and nothing for other paths', () => {
    const specs = [spec('tests/engines/loop.spec.ts'), spec('tests/engines/online-app.spec.ts'), spec('tests/visual/x.spec.ts')];
    expect(paths(selectSpecs({ changed: ['src/game/loop.ts'], diff: '', specs }))).toEqual(['tests/engines/loop.spec.ts', 'tests/engines/online-app.spec.ts']);
    expect(paths(selectSpecs({ changed: ['src/gamer/x.ts', 'src/sim/a.ts'], diff: '', specs }))).toEqual([]);
  });

  it('keeps the rules in one table', () => {
    expect(PATH_RULES.map(r => r.name)).toEqual(['game-loop']);
  });

  it('is never capped', () => {
    const specs = Array.from({ length: TOKEN_RULE_CAP + 10 }, (_, i) => spec(`tests/engines/s${String(i).padStart(2, '0')}.spec.ts`));
    expect(selectSpecs({ changed: ['src/game/state.ts'], diff: '', specs }).selected).toHaveLength(TOKEN_RULE_CAP + 10);
  });
});

describe('rule c: tokens of the diff', () => {
  it('selects a spec that still names an id removed on a - line (a rename)', () => {
    const diff = diffOf('src/ui/screens/home.ts', '-  <button id="btn-quick-play">Play</button>', '+  <button id="btn-play-now">Play</button>');
    const specs = [spec('tests/visual/home.spec.ts', "await page.click('#btn-quick-play');"), spec('tests/visual/other.spec.ts', "await page.click('#btn-else');")];
    const r = selectSpecs({ changed: ['src/ui/screens/home.ts'], diff, specs });
    expect(paths(r)).toEqual(['tests/visual/home.spec.ts']);
    expect(r.selected[0].reasons[0]).toEqual({ rule: 'token', tokens: ['btn-quick-play'] });
  });

  it('finds ids, classes, data attributes, i18n keys and visible text', () => {
    expect(lineTokens('<div id="hud-score" class="pill pill--gold" data-slot="left" data-fit>')).toEqual(expect.arrayContaining(['hud-score', 'pill--gold', 'data-slot', 'left', 'data-fit']));
    expect(lineTokens("el.textContent = t('menu.setup.mainMenu');")).toContain('menu.setup.mainMenu');
    expect(lineTokens("title: 'Choose your side'")).toContain('Choose your side');
    expect(lineTokens("document.querySelector('#score-board .team-name')")).toEqual(expect.arrayContaining(['score-board', 'team-name']));
    expect(lineTokens('.stage-banner:hover, #stage-title { color: red }', true)).toEqual(expect.arrayContaining(['stage-banner', 'stage-title']));
  });

  it('ignores tokens shorter than four characters, imports and comment lines', () => {
    const diff = diffOf('src/ui/a.ts', "-import { x } from './legacy-name';", "-// the 'old-comment' label", "-const a = 'abc';", "+const b = 'abcd';");
    expect(tokensOf(diff)).toEqual(['abcd']);
  });

  it('skips test files, refs, lock files and markdown', () => {
    const diff = [diffOf('tests/unit/a.test.ts', "+const a = 'unit-only';"), diffOf('tests/visual/__refs__/x.png', "+'ref-only'"), diffOf('pnpm-lock.yaml', "+'lock-only'"), diffOf('docs/a.md', "+'doc-only'"), diffOf('src/ui/b.ts', "+const k = 'real-token';")].join('\n');
    expect(tokensOf(diff)).toEqual(['real-token']);
  });

  it('matches words, not parts of a longer name', () => {
    const diff = diffOf('src/ui/a.ts', "+const el = 'menu-bar';");
    const specs = [spec('tests/visual/a.spec.ts', "page.locator('.menu-bar-item')"), spec('tests/visual/b.spec.ts', "page.locator('.menu-bar')")];
    expect(paths(selectSpecs({ changed: ['src/ui/a.ts'], diff, specs }))).toEqual(['tests/visual/b.spec.ts']);
  });

  it('drops a token that more than the common limit of spec files name', () => {
    const diff = diffOf('src/ui/a.ts', "+x('popular-id'); x('rare-id');");
    const many = Array.from({ length: COMMON_TOKEN_SPECS + 1 }, (_, i) => spec(`tests/ui-library/m${i}.spec.ts`, 'popular-id'));
    const edge = Array.from({ length: COMMON_TOKEN_SPECS }, (_, i) => spec(`tests/visual/e${i}.spec.ts`, 'rare-id'));
    expect(paths(selectSpecs({ changed: ['src/ui/a.ts'], diff, specs: [...many, ...edge] }))).toEqual(edge.map(s => s.path));
  });

  it('selects nothing for an empty diff and an empty change', () => {
    expect(selectSpecs({ changed: [], diff: '', specs: [spec('tests/visual/a.spec.ts', 'anything-here')] })).toEqual({ selected: [], manual: [], dropped: 0 });
  });
});

describe('rule c: only files a spec can observe give tokens', () => {
  const specs = [spec('tests/accounts/accounts.spec.ts', "await page.goto('/accounts'); expect(HEAD).toBe('HEAD');"), spec('tests/visual/home.spec.ts', "await page.click('#btn-quick-play');")];

  it('selects nothing by token for a tool script and a config file', () => {
    const diff = diffOf('scripts/foo.mjs', "+const accounts = run('git', ['HEAD']);", "+const css = '.css';") + diffOf('.rota/config.json', '+  "accounts": "HEAD"');
    const r = selectSpecs({ changed: ['scripts/foo.mjs', '.rota/config.json'], diff, specs });
    expect(tokensOf(diff)).toEqual([]);
    expect(paths(r)).toEqual([]);
  });

  it('still selects by token for a source file', () => {
    const diff = diffOf('src/ui/x.ts', '-  <button id="btn-quick-play">Play</button>');
    expect(paths(selectSpecs({ changed: ['src/ui/x.ts'], diff, specs }))).toEqual(['tests/visual/home.spec.ts']);
  });

  it('accepts shipped directories and refuses tool directories', () => {
    for (const p of ['src/a.ts', 'src/styles/a.css', 'packages/shared/src/a.ts', 'packages/server/src/a.ts', 'tools/ui-library/a.ts', 'index.html', 'public/404.html']) expect(isTokenSource(p), p).toBe(true);
    for (const p of ['scripts/a.mjs', '.rota/config.json', 'package.json', 'build/seo-files.ts', 'packages/server/test/a.ts', 'deploy/a.json', 'docs/a.md']) expect(isTokenSource(p), p).toBe(false);
  });

  it('drops a bare file extension and a path as token', () => {
    expect(tokensOf(diffOf('src/a.ts', "+import_('./helpers/menu-list');", "+const ext = '.css'; const dir = '../x/y';"))).toEqual([]);
  });
});

describe('rule d: the pixel catalogue is never selected by a token', () => {
  it('names compare.spec.ts as the exception, and selects it only when changed itself', () => {
    expect(NEVER_BY_TOKEN).toEqual(['tests/visual/compare.spec.ts']);
    const diff = diffOf('src/ui/a.ts', "+const k = 'pixel-token';");
    const specs = [spec('tests/visual/compare.spec.ts', 'pixel-token'), spec('tests/visual/other.spec.ts', 'pixel-token')];
    expect(paths(selectSpecs({ changed: ['src/ui/a.ts'], diff, specs }))).toEqual(['tests/visual/other.spec.ts']);
    expect(paths(selectSpecs({ changed: ['tests/visual/compare.spec.ts'], diff: '', specs }))).toEqual(['tests/visual/compare.spec.ts']);
  });
});

describe('rule e: the cap of the token rule', () => {
  const total = TOKEN_RULE_CAP + 3;

  it('keeps the specs with the most token hits and reports the rest as dropped', () => {
    // Spec i names tokens uniq-0..uniq-(i % 3): the last specs of the list name the most tokens.
    const specs = Array.from({ length: total }, (_, i) => spec(`tests/ui-library/s${String(i).padStart(2, '0')}.spec.ts`, [0, 1, 2].filter(k => k <= i % 3).map(k => `hit-${k}-${i}`).join(' ') + ' shared-0 shared-1'));
    const diff = diffOf('src/ui/a.ts', ...specs.flatMap((_, i) => [0, 1, 2].filter(k => k <= i % 3).map(k => `+x('hit-${k}-${i}');`)));
    const r = selectSpecs({ changed: ['src/ui/a.ts'], diff, specs });
    expect(r.selected).toHaveLength(TOKEN_RULE_CAP);
    expect(r.dropped).toBe(3);
    // The three dropped ones are the ones with a single hit and the last paths.
    const kept = new Set(paths(r));
    const dropped = specs.filter(s => !kept.has(s.path));
    expect(dropped.every(s => Number(/s(\d+)/.exec(s.path)![1]) % 3 === 0)).toBe(true);
  });

  it('counts only the token rule: specs of rule a and b stay on top of the cap', () => {
    // 'tok-one' is named by more than the common limit, so use distinct tokens per spec.
    const own = Array.from({ length: total }, (_, i) => spec(`tests/visual/v${String(i).padStart(2, '0')}.spec.ts`, `uniq-${i}`));
    const lines = own.map((_, i) => `+x('uniq-${i}');`);
    const engine = [spec('tests/engines/e1.spec.ts'), spec('tests/engines/e2.spec.ts')];
    const r = selectSpecs({ changed: ['src/ui/a.ts', 'src/game/loop.ts', 'tests/visual/v00.spec.ts'], diff: diffOf('src/ui/a.ts', ...lines), specs: [...own, ...engine] });
    expect(r.selected).toHaveLength(TOKEN_RULE_CAP + 2 + 1);
    expect(r.dropped).toBe(total - 1 - TOKEN_RULE_CAP);
    expect(paths(r)).toEqual(expect.arrayContaining(['tests/engines/e1.spec.ts', 'tests/engines/e2.spec.ts', 'tests/visual/v00.spec.ts']));
  });
});

describe('rule f: a manual spec is reported as not run while its variable is unset', () => {
  const MANUAL = [
    { path: 'tests/engines/online-stalls.spec.ts', env: 'WB_STALLS' },
    { path: 'tests/engines/online-experience.spec.ts', env: 'WB_EXPERIENCE' },
    { path: 'tests/engines/online-watch.spec.ts', env: 'WB_WATCH' },
    { path: 'tests/engines/network-gap.spec.ts', env: 'WB_NETWORK_GAP' },
  ];
  const specs = [...MANUAL.map(m => spec(m.path)), spec('tests/engines/loop.spec.ts')];

  for (const { path, env } of MANUAL) {
    it(`leaves a changed ${path} out of the run and names ${env}`, () => {
      const r = selectSpecs({ changed: [path], diff: '', specs, env: {} });
      expect(paths(r)).toEqual([]);
      expect(r.manual).toEqual([{ path, env }]);
      expect(manualLines(r.manual)).toEqual([`${path}: NOT RUN, manual measurement (set ${env}=1 to run it)`]);
    });

    it(`runs a changed ${path} when ${env} is set`, () => {
      const r = selectSpecs({ changed: [path], diff: '', specs, env: { [env]: '1' } });
      expect(paths(r)).toEqual([path]);
      expect(r.manual).toEqual([]);
    });
  }

  it('keeps the other engine specs of a src/game change and reports both manual ones', () => {
    const r = selectSpecs({ changed: ['src/game/loop.ts'], diff: '', specs, env: {} });
    expect(paths(r)).toEqual(['tests/engines/loop.spec.ts']);
    expect(r.manual.map(m => m.path).sort()).toEqual(MANUAL.map(m => m.path).sort());
  });

  it('is the list the engines config ignores, and every file on it exists', async () => {
    expect(MANUAL_SPECS).toEqual(MANUAL);
    for (const { path } of MANUAL) expect(existsSync(path), path).toBe(true);
    for (const { env } of MANUAL) vi.stubEnv(env, '');
    try {
      const { default: config } = await import('../../engines/playwright.config');
      const globs = MANUAL.map(m => `**/${m.path}`);
      expect(config.testIgnore).toEqual(globs);
      expect(config.projects!.find(p => p.name === 'webkit')!.testIgnore).toEqual(expect.arrayContaining(globs));
    } finally { vi.unstubAllEnvs(); }
  });
});

describe('rule g: a changed test helper selects the specs that import it', () => {
  const specs = [
    spec('tests/visual/direct.spec.ts', "import { reply } from '../support/cloud-api';"),
    spec('tests/accounts/through.spec.ts', "import {\n  boot,\n} from '../visual/boot';"),
    spec('tests/ui-library/lazy.spec.ts', "const m = await import('../support/cloud-api.ts');"),
    spec('tests/visual/named-only.spec.ts', "import { x } from '../support/cloud-api-v2'; // tests/support/cloud-api.ts"),
    spec('tests/engines/online-stalls.spec.ts', "import '../support/cloud-api';"),
  ];
  const helpers = [
    { path: 'tests/visual/boot.ts', text: "export { reply } from './mid';" },
    // The two import each other: the walk must end.
    { path: 'tests/visual/mid.ts', text: "import { boot } from './boot'; import { reply } from '../support/cloud-api';" },
    { path: 'tests/support/cloud-api.ts', text: '' },
    { path: 'tests/support/alone.ts', text: '' },
  ];

  it('selects direct importers and importers through other helpers, in any suite', () => {
    const r = selectSpecs({ changed: ['tests/support/cloud-api.ts'], diff: '', specs, helpers });
    expect(paths(r)).toEqual(['tests/visual/direct.spec.ts', 'tests/ui-library/lazy.spec.ts', 'tests/accounts/through.spec.ts']);
    expect(r.selected[0].reasons).toEqual([{ rule: 'changed helper', tokens: [] }]);
    expect(r.manual).toEqual([{ path: 'tests/engines/online-stalls.spec.ts', env: 'WB_STALLS' }]);
  });

  it('selects nothing for a helper no spec imports', () => {
    expect(paths(selectSpecs({ changed: ['tests/support/alone.ts'], diff: '', specs, helpers }))).toEqual([]);
  });

  it('selects every spec of this repo that imports tests/support/cloud-api.ts', () => {
    const importers = readdirSync('tests', { recursive: true }).map(f => `tests/${String(f).replaceAll('\\', '/')}`)
      .filter(f => /^tests\/(visual|engines|ui-library|accounts)\/[^_].*\.spec\.ts$/.test(f) && /from '[^']*support\/cloud-api'/.test(readFileSync(f, 'utf8')));
    expect(importers.length).toBeGreaterThan(0);
    const out = execFileSync(process.execPath, ['scripts/affected-specs.mjs', '--json', '--base', 'HEAD', 'tests/support/cloud-api.ts'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    expect(paths(JSON.parse(out))).toEqual(expect.arrayContaining(importers));
  });
});

describe('output helpers', () => {
  it('groups paths by suite in run order and explains each spec', () => {
    const specs = [spec('tests/ui-library/u.spec.ts', 'seen-id'), spec('tests/visual/v.spec.ts', 'seen-id')];
    const r = selectSpecs({ changed: ['src/ui/a.ts'], diff: diffOf('src/ui/a.ts', "+x('seen-id');"), specs });
    expect(bySuite(r.selected)).toEqual([{ suite: 'visual', files: ['tests/visual/v.spec.ts'] }, { suite: 'ui-library', files: ['tests/ui-library/u.spec.ts'] }]);
    expect(reasonLines(r.selected)[0]).toBe('tests/visual/v.spec.ts  [token]  tokens: "seen-id"');
    expect(changedLines(diffOf('src/ui/a.ts', "+x('seen-id');"))).toEqual([{ file: 'src/ui/a.ts', text: "x('seen-id');", removed: false }]);
    expect(shellQuote("a b'c")).toBe("'a b'\\''c'");
  });
});
