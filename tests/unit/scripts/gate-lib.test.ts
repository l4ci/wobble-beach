import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { BROWSER, GATE_STEPS, PORT_BLOCKS, PORT_SPAN, PRODUCTION_BUILD_DIR, RULES, SHARED_BUILDS, STEPS, TYPICAL_SECONDS, chainOf, gateGroups, portPlan, selectSteps, serialOrder, smallTierGaps, scheduleGate, summaryLines, withIsolatedProductionBuild, withoutSharedBuilds } from '../../../scripts/gate-lib.mjs';
import { PATH_RULES, specsImporting } from '../../../scripts/affected-specs-lib.mjs';
import { readTestModules } from '../../../scripts/affected-specs-files.mjs';
import { KEEP_NAMES } from '../../../scripts/gate-keep.mjs';
import { ASSET_SLOTS } from '../../assets/asset-port.mjs';

describe('the step table', () => {
  it('derives the step lists in the order they had as literals', () => {
    expect(STEPS).toEqual(['check', 'visual', 'engines', 'ui-library', 'accounts', 'assets', 'deploy']);
    expect(BROWSER).toEqual(['visual', 'engines', 'ui-library', 'accounts']);
    expect(PORT_BLOCKS).toEqual({ visual: [0, 5], engines: [5, 5], 'ui-library': [10, 5], accounts: [15, 1], assets: [16, 12] });
    expect(PORT_SPAN).toBe(28);
    expect([...KEEP_NAMES].sort()).toEqual(['accounts', 'engines', 'gate-logs', 'ui-library', 'visual']);
  });

  it('reserves one port per asset test file', () => {
    expect(PORT_BLOCKS.assets![1]).toBe(ASSET_SLOTS.length);
  });

  it('gives every asset test file that boots a browser its own port slot', () => {
    // `pnpm test:assets` runs these files side by side; helper scripts (`*.mjs`) get the port of the test that spawns them.
    const dir = new URL('../../assets/', import.meta.url);
    const slots: string[] = [];
    for (const file of readdirSync(dir).filter(f => f.endsWith('.test.mjs'))) {
      const text = readFileSync(new URL(file, dir), 'utf8');
      const boots = text.match(/bootAssetBrowser\([^)]*/g) ?? [];
      for (const call of boots) expect(call, `${file}: pass { port: assetPort('<slot>') }`).toMatch(/port: assetPort\('/);
      const used = [...new Set([...text.matchAll(/assetPort\('([^']+)'\)/g)].map(m => m[1]!))];
      if (boots.length || text.includes('spawnSync(')) expect(used, `${file}: one slot of its own`).toHaveLength(1);
      slots.push(...used);
    }
    expect(slots.sort()).toEqual([...ASSET_SLOTS].sort());
  });

  it('names only known steps in the path rules and the step needs', () => {
    expect(RULES.flatMap(r => r.steps).filter(s => !STEPS.includes(s))).toEqual([]);
    const groupNames = ['build-dist', 'build-cloud', ...STEPS];
    expect(GATE_STEPS.flatMap(s => [...(s.needs ?? []), ...(s.after ?? []), ...(s.portsOf ? [s.portsOf] : [])]).filter(n => !groupNames.includes(n))).toEqual([]);
    expect(new Set(STEPS).size).toBe(STEPS.length);
  });

  it('names a Playwright config label for every browser step', () => {
    const root = new URL('../../../', import.meta.url);
    const configs = ['playwright.config.ts', 'tests/ui-library/playwright.config.ts', 'tests/engines/playwright.config.ts', 'tests/accounts/playwright.config.ts'];
    const labels = configs.map(f => /keep-failure-reporter\.ts', \{ name: '([^']+)' \}/.exec(readFileSync(new URL(f, root), 'utf8'))?.[1]);
    expect(labels.sort()).toEqual([...BROWSER].sort());
  });
});

describe('gateGroups', () => {
  const scripts: Record<string, string> = {
    check: 'pnpm typecheck && pnpm build && pnpm test', 'test:visual': 'pnpm build:test && playwright test', 'test:engines': 'pnpm build:cloud:test && playwright test -c e',
    'check:ui-library': 'x', 'test:ui-library': 'x', 'test:accounts': 'x', 'test:assets': 'x', 'test:deploy': 'x',
  };
  const script = (name: string) => { const s = scripts[name]; if (!s) throw new Error(`gone: ${name}`); return s; };

  it('builds the full gate as the hand-written groups did', () => {
    const ports = portPlan({ PORT: '4173' })!;
    expect(gateGroups(STEPS, script, ports)).toEqual([
      { name: 'build-dist', commands: ['pnpm build:test'], needs: [], after: [], env: {} },
      { name: 'build-cloud', commands: ['pnpm build:cloud:test'], needs: [], after: [], env: {} },
      { name: 'visual', commands: ['playwright test'], needs: ['build-dist', 'build-cloud'], after: [], env: { PORT: '4173' } },
      { name: 'engines', commands: ['playwright test -c e'], needs: ['build-dist', 'build-cloud'], after: [], env: { PORT: '4178' } },
      { name: 'check', commands: ['pnpm typecheck', `VITE_API_ORIGIN=/api pnpm build --outDir ${PRODUCTION_BUILD_DIR}`, `node scripts/check-size-budget.mjs --dist ${PRODUCTION_BUILD_DIR}`, 'pnpm test'], needs: [], after: [], env: {} },
      { name: 'ui-library', commands: ['pnpm check:ui-library', 'pnpm test:ui-library'], needs: [], after: [], env: { PORT: '4183' } },
      { name: 'accounts', commands: ['pnpm test:accounts'], needs: [], after: [], env: { PORT: '4188' } },
      { name: 'assets', commands: ['pnpm test:assets'], needs: [], after: [], env: { ROTA_PORT_BASE: '4189' } },
      { name: 'deploy', commands: ['pnpm test:deploy'], needs: ['build-dist'], after: ['accounts'], env: { PORT: '4188' } },
    ]);
  });

  it('drops the cloud build and an `after` step that does not run, and runs without ports', () => {
    const groups = gateGroups(['check', 'deploy'], script, null);
    expect(groups.map(g => g.name)).toEqual(['build-dist', 'check', 'deploy']);
    expect(groups.find(g => g.name === 'deploy')).toMatchObject({ needs: ['build-dist'], after: [], env: {} });
  });

  it('fails when a script of any step is gone, even one that does not run', () => {
    const { 'test:deploy': _gone, ...rest } = scripts;
    expect(() => gateGroups(['check'], name => { const s = rest[name]; if (!s) throw new Error(`gone: ${name}`); return s; }, null)).toThrow(/test:deploy/);
  });
});

describe('selectSteps', () => {
  it('runs only check for text files', () => {
    expect(selectSteps(['docs/deploy.md', 'AGENTS.md', '.rota/KNOWLEDGE.md']).steps).toEqual(['check']);
  });

  it('runs check and accounts for server-only changes, engines too for the source the harness builds', () => {
    expect(selectSteps(['packages/server/migrations/001.sql', 'packages/server/test/app.test.ts']).steps).toEqual(['check', 'accounts']);
    expect(selectSteps(['packages/server/src/app.ts']).steps).toEqual(['check', 'engines', 'accounts']);
  });

  it('runs engines and visual for sim, game and net code', () => {
    for (const path of ['src/sim/match.ts', 'src/game/loop.ts', 'src/net/lockstep.ts']) {
      expect(selectSteps([path]).steps).toEqual(['check', 'visual', 'engines']);
    }
  });

  it('runs the visual job for render, ui and fx code and for the visual specs', () => {
    for (const path of ['src/render/skins/x.ts', 'src/ui/screens/inventory.ts', 'src/fx/gimmicks.ts', 'tests/visual/smoke.spec.ts']) {
      expect(selectSteps([path]).steps).toContain('visual');
    }
  });

  it('runs the deploy test for the Caddyfile, the language registry, the build entries and the language catalogue', () => {
    for (const path of ['deploy/Caddyfile', 'deploy/Dockerfile.web', 'tests/deploy/language-entries.mjs', 'packages/shared/src/languages.ts', 'build/language-entries.ts']) {
      expect(selectSteps([path]).steps).toEqual(['check', 'accounts', 'deploy']);
    }
    expect(selectSteps(['src/i18n/lang/de/meta.ts']).steps).toContain('deploy');
    expect(selectSteps(['packages/server/src/app.ts']).steps).not.toContain('deploy');
  });

  it('runs only check for unit tests, the engine harness only for its files', () => {
    expect(selectSteps(['tests/unit/sim/rng.test.ts']).steps).toEqual(['check']);
    expect(selectSteps(['tests/engines/online-app.spec.ts']).steps).toEqual(['check', 'engines']);
  });

  it('unions the steps of mixed changes', () => {
    expect(selectSteps(['docs/a.md', 'tests/assets/eyes.test.mjs', 'packages/server/migrations/001.sql']).steps).toEqual(['check', 'accounts', 'assets']);
  });

  it('fails safe: an unknown path, a dependency change or no files run everything', () => {
    for (const files of [['somewhere/new.ts'], ['package.json'], ['pnpm-lock.yaml'], ['src/sim/a.ts', 'packages/shared/x.ts'], ['.github/workflows/ci.yml'], []]) {
      expect(selectSteps(files).steps).toEqual(STEPS);
    }
  });

  it('does not let a path trick a rule: only the directory prefix counts', () => {
    expect(selectSteps(['src/simulator/x.ts']).steps).toEqual(STEPS);
    expect(selectSteps(['docsx/a.ts']).steps).toEqual(STEPS);
    expect(selectSteps(['packages/server-extra/a.ts']).steps).toEqual(STEPS);
  });
});

describe('rota small tier', () => {
  const root = new URL('../../../', import.meta.url);
  const { riskyPaths, smallPaths } = (JSON.parse(readFileSync(new URL('.rota/config.json', root), 'utf8')) as { change: { riskyPaths: string[]; smallPaths: string[] } }).change;
  const { specs, helpers } = readTestModules('.');
  const repo = { smallGlobs: smallPaths, selects: (p: string) => specsImporting([p], specs, helpers).length > 0 };
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);

  it('classes every file the gate sends to engines or visual as risky, unless its rule says why not', () => {
    const probes = ['src/sim/new.ts', 'src/net/new.ts', 'packages/server/src/new.ts'];
    expect(smallTierGaps([...tracked, ...probes], riskyPaths, RULES, repo)).toEqual([]);
  });

  it('names a new helper that no spec imports and no rule explains', () => {
    expect(smallTierGaps(['tests/support/new-helper.js', 'tests/support/cloud-api.ts'], riskyPaths, RULES, repo)).toEqual(['tests/support/new-helper.js']);
  });

  it('lets src/game wait for the full gate on main, with the engine harness run by affected-specs.mjs in the small tier', () => {
    expect(smallTierGaps(['src/game/new.ts'], riskyPaths, RULES, repo)).toEqual([]);
    expect(riskyPaths.some(glob => matchesGlob('src/game/new.ts', glob))).toBe(false);
    expect(RULES.find(r => r.test('src/game/new.ts'))!.small).toMatch(/affected-specs\.mjs/);
    // The reason holds only while the script itself selects the engine specs for it, and its own files are risky.
    expect(PATH_RULES.some(r => r.test('src/game/new.ts') && r.suite === 'engines')).toBe(true);
    for (const file of ['scripts/affected-specs.mjs', 'scripts/affected-specs-lib.mjs']) expect(riskyPaths.some(glob => matchesGlob(file, glob)), file).toBe(true);
  });

  it('reports a path class the rules send to engines that no risky glob covers', () => {
    const rules = [{ name: 'online', test: (p: string) => p.startsWith('src/online/'), steps: ['engines'] }];
    expect(smallTierGaps(['src/online/a.ts', 'src/other/b.ts'], ['src/sim/**'], rules, { ...repo, smallGlobs: [] })).toEqual(['src/online/a.ts']);
    expect(smallTierGaps(['src/online/a.ts'], ['src/online/**'], rules, { ...repo, smallGlobs: [] })).toEqual([]);
    expect(smallTierGaps(['src/online/a.ts'], [], [{ ...rules[0], small: 'accepted' }], { ...repo, smallGlobs: [] })).toEqual([]);
  });

  it('reports a small path that no rule matches and no spec selection covers', () => {
    const tier = { smallGlobs: ['tests/**', 'src/**'], selects: (p: string) => p === 'tests/support/imported.ts' };
    const files = ['tests/support/imported.ts', 'tests/support/served.js', 'src/new-area/a.ts', 'src/new-area/risky.ts', 'package.json'];
    expect(smallTierGaps(files, ['src/new-area/risky.ts'], RULES, tier)).toEqual(['tests/support/served.js', 'src/new-area/a.ts']);
  });

  it('gives every browser rule without a reason for the small tier a risky glob', () => {
    for (const rule of RULES.filter(r => !r.small && r.steps.some(s => s === 'engines' || s === 'visual'))) {
      expect(tracked.some(f => RULES.find(r => r.test(f)) === rule), rule.name).toBe(true);
    }
  });

  it('names every risky glob in AGENTS.md', () => {
    const agents = readFileSync(new URL('AGENTS.md', root), 'utf8');
    expect(riskyPaths.filter(glob => !agents.includes(`\`${glob}\``))).toEqual([]);
  });
});

describe('script chains', () => {
  it('drops only the shared builds', () => {
    expect(chainOf('pnpm build && pnpm build:cloud && playwright test')).toEqual(['pnpm build', 'pnpm build:cloud', 'playwright test']);
    expect(withoutSharedBuilds('pnpm build && pnpm build:cloud && playwright test')).toEqual(['playwright test']);
    expect(withoutSharedBuilds('vite build --config tests/engines/vite.config.ts && playwright test -c tests/engines/playwright.config.ts'))
      .toHaveLength(2);
  });

  it('keeps every command of the current scripts but the builds', () => {
    const scripts = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).scripts as Record<string, string>;
    for (const name of ['check', 'test:visual', 'test:engines']) {
      const all = chainOf(scripts[name]), kept = withoutSharedBuilds(scripts[name]);
      expect(kept.length, name).toBeGreaterThan(0);
      expect(all.filter(c => !kept.includes(c)).every(c => SHARED_BUILDS.includes(c)), name).toBe(true);
    }
    expect(withoutSharedBuilds(scripts.check)).toContain('pnpm test');
    expect(withoutSharedBuilds(scripts['test:visual'])).toContain('playwright test');
  });

  it('keeps the production build of check, written outside dist', () => {
    const scripts = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).scripts as Record<string, string>;
    expect(withIsolatedProductionBuild('pnpm build && pnpm build:cloud:test && playwright test'))
      .toEqual([`VITE_API_ORIGIN=/api pnpm build --outDir ${PRODUCTION_BUILD_DIR}`, `node scripts/check-size-budget.mjs --dist ${PRODUCTION_BUILD_DIR}`, 'playwright test']);
    const check = withIsolatedProductionBuild(scripts.check);
    expect(check).toContain(`VITE_API_ORIGIN=/api pnpm build --outDir ${PRODUCTION_BUILD_DIR}`);
    expect(check.filter(c => SHARED_BUILDS.includes(c))).toEqual([]);
    expect(PRODUCTION_BUILD_DIR).not.toMatch(/^dist/);
  });

  it('checks the size budget immediately after the existing production build', () => {
    expect(withIsolatedProductionBuild('pnpm test && pnpm build && pnpm lint')).toEqual([
      'pnpm test',
      `VITE_API_ORIGIN=/api pnpm build --outDir ${PRODUCTION_BUILD_DIR}`,
      `node scripts/check-size-budget.mjs --dist ${PRODUCTION_BUILD_DIR}`,
      'pnpm lint',
    ]);
  });
});

describe('portPlan', () => {
  it('gives each browser step its own ports, none shared', () => {
    const plan = portPlan({})!;
    expect(plan.base).toBe(4173);
    expect(new Set(plan.ports).size).toBe(plan.ports.length);
    expect(plan.steps.visual).toEqual({ PORT: '4173' });
    expect(plan.steps.engines).toEqual({ PORT: '4178' });
    expect(plan.steps.assets).toEqual({ ROTA_PORT_BASE: '4189' });
  });

  it('starts at the allocated base and refuses a block that is too small', () => {
    expect(portPlan({ ROTA_PORT_BASE: '30000', ROTA_PORT_BLOCK: '28' })!.steps.accounts).toEqual({ PORT: '30015' });
    expect(portPlan({ ROTA_PORT_BASE: '30000', ROTA_PORT_BLOCK: '27' })).toBeNull();
    expect(portPlan({ PORT: '65530' })).toBeNull();
  });
});

describe('summaryLines', () => {
  it('keeps only the lines that carry test counts', () => {
    const log = ['noise', '  1491 passed (8.3m)', '  3 skipped', '     Tests  4526 passed (4526)', 'ℹ tests 8', 'more noise'].join('\n');
    expect(summaryLines(log)).toEqual(['1491 passed (8.3m)', '3 skipped', 'Tests  4526 passed (4526)', 'ℹ tests 8']);
  });
});

describe('gate --plan step order', () => {
  const root = new URL('../../../', import.meta.url);
  /** The group names `pnpm gate --plan` lists, in the order it prints them. */
  const planned = (args: string[], env: Record<string, string>): string[] => {
    const { ROTA_PORT_BASE: _base, ROTA_PORT_BLOCK: _block, PORT: _port, ...rest } = process.env;
    const out = execFileSync(process.execPath, ['scripts/gate.mjs', '--plan', ...args], { cwd: root, encoding: 'utf8', env: { ...rest, ...env } });
    return out.split('\n').filter(l => /^ {2}\S/.test(l)).map(l => l.trim().split(/[ :]/)[0]!);
  };

  it('runs a serial gate shortest step first: builds, then the short suites, visual last; deploy after accounts', () => {
    expect(planned(['--serial'], {})).toEqual(['build-dist', 'build-cloud', 'assets', 'check', 'accounts', 'deploy', 'engines', 'ui-library', 'visual']);
  });

  it('keeps the declared order for a parallel gate', () => {
    expect(planned(['--jobs', '2'], { PORT: '4173' })).toEqual(['build-dist', 'build-cloud', 'visual', 'engines', 'check', 'ui-library', 'accounts', 'assets', 'deploy']);
  });
});

describe('the changed files of both scripts', () => {
  it('holds both paths of a renamed file and the untracked files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-changed-'));
    try {
      const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
      const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { cwd: dir, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'ignore'] });
      const write = (path: string, text: string) => { mkdirSync(join(dir, path, '..'), { recursive: true }); writeFileSync(join(dir, path), text); };
      cpSync('scripts', join(dir, 'scripts'), { recursive: true });
      cpSync('package.json', join(dir, 'package.json'));
      for (const suite of ['visual', 'engines', 'ui-library', 'accounts']) write(`tests/${suite}/a.spec.ts`, '');
      write('src/game/rules.ts', 'export const rules = 1;\n'.repeat(20));
      run('git', 'init', '-q');
      run('git', 'add', '.');
      run('git', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'base');
      mkdirSync(join(dir, 'docs'));
      run('git', 'mv', 'src/game/rules.ts', 'docs/rules.ts');
      // The old path alone asks for the engine harness; the new one is a text path.
      expect(run(process.execPath, 'scripts/gate.mjs', '--plan', '--changed', '--base', 'HEAD')).toContain('gate: steps check, visual, engines;');
      const selected = () => (JSON.parse(run(process.execPath, 'scripts/affected-specs.mjs', '--json', '--base', 'HEAD')) as { selected: { path: string }[] }).selected.map(s => s.path);
      expect(selected()).toEqual(['tests/engines/a.spec.ts']);
      write('tests/accounts/new.spec.ts', '');
      expect(selected()).toEqual(['tests/engines/a.spec.ts', 'tests/accounts/new.spec.ts']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('serialOrder', () => {
  const group = (name: string, needs: string[] = [], after: string[] = []) => ({ name, needs, after });
  const names = (groups: { name: string }[]) => groups.map(g => g.name);

  it('starts the shortest ready group, waits for needs, keeps the declared order on ties and runs unknown groups last', () => {
    const groups = [group('slow'), group('new'), group('short', ['slow']), group('b'), group('a')];
    expect(names(serialOrder(groups, { slow: 50, short: 1, a: 10, b: 10 }))).toEqual(['b', 'a', 'slow', 'short', 'new']);
  });

  it('refuses a need that is no group', () => {
    expect(() => serialOrder([group('deploy', ['gone'])], {})).toThrow(/no order for deploy/);
  });

  it('has a typical time for every gate group', () => {
    expect(Object.keys(TYPICAL_SECONDS).sort()).toEqual(['build-cloud', 'build-dist', ...STEPS].sort());
  });
});

describe('scheduleGate', () => {
  type Fake = { name: string; needs: string[]; after: string[]; away?: boolean; lost?: string };
  const step = (name: string, needs: string[] = [], more: Partial<Fake> = {}): Fake => ({ name, needs, after: [], ...more });
  /** Drives the schedule as the gate does, with steps that only report green or red: the start order and what never started. */
  const play = (groups: Fake[], red: string[], concurrency = 1) => {
    const results = new Map<string, { ok: boolean }>(), running = new Set<string>(), started: string[] = [];
    for (;;) {
      const next = scheduleGate({ groups, results, running, concurrency });
      if (next.finished) return { started, notRun: Object.fromEntries(next.notRun) };
      for (const g of next.start) { running.add(g.name); started.push(g.name); }
      const [first] = running;
      running.delete(first!); results.set(first!, { ok: !red.includes(first!) });
    }
  };
  const gate = [step('build'), step('small', ['build']), step('check'), step('deploy', ['build'], { after: ['small'] }), step('big', ['build'])];

  it('starts every step after a red one, in the given order, also one that only follows it on the same ports', () => {
    expect(play(gate, ['small', 'check'])).toEqual({ started: ['build', 'small', 'check', 'deploy', 'big'], notRun: {} });
    expect(play(gate, ['small'], 3)).toEqual({ started: ['build', 'check', 'small', 'big', 'deploy'], notRun: {} });
  });

  it('does not run the steps whose need failed or did not run, and names that need', () => {
    expect(play([...gate, step('later', ['big'])], ['build'])).toEqual({
      started: ['build', 'check'],
      notRun: { small: 'needs build, which failed', deploy: 'needs build, which failed', big: 'needs build, which failed', later: 'needs big, which did not run' },
    });
  });

  it('is not finished while the second machine has a step, and says when that one did not finish there and cannot run here', () => {
    const away = step('big-away', ['build'], { away: true });
    const input = { groups: [step('build'), away], results: new Map([['build', { ok: false }]]), running: new Set<string>(), concurrency: 2 };
    expect(scheduleGate(input)).toMatchObject({ start: [], finished: false });
    away.away = false; away.lost = 'box: it does not answer';
    const next = scheduleGate(input);
    expect(next.finished).toBe(true);
    expect(next.notRun.get('big-away')).toBe('needs build, which failed; it did not finish on box: it does not answer');
  });

  it('is finished once the second machine has reported its steps', () => {
    const groups = [step('big-away', [], { away: true })];
    expect(scheduleGate({ groups, results: new Map([['big-away', { ok: false }]]), running: new Set<string>(), concurrency: 1 }).finished).toBe(true);
  });

  it('runs a step that came back from the second machine after a red step', () => {
    const groups = [step('big'), step('big-away', [], { after: ['big'], lost: 'box: silent' })];
    expect(play(groups, ['big'])).toEqual({ started: ['big', 'big-away'], notRun: {} });
  });
});
