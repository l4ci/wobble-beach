import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PRODUCTION_BUILD_DIR, SHARED_BUILDS, STEPS, chainOf, portPlan, selectSteps, summaryLines, withIsolatedProductionBuild, withoutSharedBuilds } from '../../../scripts/gate-lib.mjs';

describe('selectSteps', () => {
  it('runs only check for text files', () => {
    expect(selectSteps(['docs/deploy.md', 'AGENTS.md', '.rota/KNOWLEDGE.md']).steps).toEqual(['check']);
  });

  it('runs check and accounts for server-only changes, no visual or engines', () => {
    const { steps } = selectSteps(['packages/server/src/app.ts', 'packages/server/migrations/001.sql']);
    expect(steps).toEqual(['check', 'accounts']);
  });

  it('runs engines and visual for sim, game and net code', () => {
    for (const path of ['src/sim/match.ts', 'src/game/loop.ts', 'src/net/lockstep.ts']) {
      expect(selectSteps([path]).steps).toEqual(['check', 'visual', 'engines']);
    }
  });

  it('runs the visual job for render, ui and fx code and for the visual specs', () => {
    for (const path of ['src/render/skins/x.ts', 'src/ui/screens/shop.ts', 'src/fx/gimmicks.ts', 'tests/visual/smoke.spec.ts']) {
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
    expect(selectSteps(['docs/a.md', 'tests/assets/eyes.test.mjs', 'packages/server/src/app.ts']).steps).toEqual(['check', 'accounts', 'assets']);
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
      .toEqual([`pnpm build --outDir ${PRODUCTION_BUILD_DIR}`, `node scripts/check-size-budget.mjs --dist ${PRODUCTION_BUILD_DIR}`, 'playwright test']);
    const check = withIsolatedProductionBuild(scripts.check);
    expect(check).toContain(`pnpm build --outDir ${PRODUCTION_BUILD_DIR}`);
    expect(check.filter(c => SHARED_BUILDS.includes(c))).toEqual([]);
    expect(PRODUCTION_BUILD_DIR).not.toMatch(/^dist/);
  });

  it('checks the size budget immediately after the existing production build', () => {
    expect(withIsolatedProductionBuild('pnpm test && pnpm build && pnpm lint')).toEqual([
      'pnpm test',
      `pnpm build --outDir ${PRODUCTION_BUILD_DIR}`,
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
    expect(portPlan({ ROTA_PORT_BASE: '30000', ROTA_PORT_BLOCK: '27' })!.steps.accounts).toEqual({ PORT: '30015' });
    expect(portPlan({ ROTA_PORT_BASE: '30000', ROTA_PORT_BLOCK: '24' })).toBeNull();
    expect(portPlan({ PORT: '65530' })).toBeNull();
  });
});

describe('summaryLines', () => {
  it('keeps only the lines that carry test counts', () => {
    const log = ['noise', '  1491 passed (8.3m)', '  3 skipped', '     Tests  4526 passed (4526)', 'ℹ tests 8', 'more noise'].join('\n');
    expect(summaryLines(log)).toEqual(['1491 passed (8.3m)', '3 skipped', 'Tests  4526 passed (4526)', 'ℹ tests 8']);
  });
});
