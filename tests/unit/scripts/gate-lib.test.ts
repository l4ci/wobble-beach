import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { chainOf, portPlan, summaryLines, withoutSharedBuilds } from '../../../scripts/gate-lib.mjs';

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
      expect(all.filter(c => !kept.includes(c)).every(c => c === 'pnpm build' || c === 'pnpm build:cloud'), name).toBe(true);
    }
    expect(withoutSharedBuilds(scripts.check)).toContain('pnpm test');
    expect(withoutSharedBuilds(scripts['test:visual'])).toContain('playwright test');
  });
});

describe('portPlan', () => {
  it('gives each browser step its own ports, none shared', () => {
    const plan = portPlan({})!;
    expect(plan.base).toBe(4173);
    expect(new Set(plan.ports).size).toBe(plan.ports.length);
    expect(plan.steps.visual).toEqual({ PORT: '4173' });
    expect(plan.steps.engines).toEqual({ PORT: '4178' });
    expect(plan.steps.assets).toEqual({ ROTA_PORT_BASE: '4186' });
  });

  it('starts at the allocated base and refuses a block that is too small', () => {
    expect(portPlan({ ROTA_PORT_BASE: '30000', ROTA_PORT_BLOCK: '20' })!.steps.accounts).toEqual({ PORT: '30012' });
    expect(portPlan({ ROTA_PORT_BASE: '30000', ROTA_PORT_BLOCK: '10' })).toBeNull();
    expect(portPlan({ PORT: '65530' })).toBeNull();
  });
});

describe('summaryLines', () => {
  it('keeps only the lines that carry test counts', () => {
    const log = ['noise', '  1491 passed (8.3m)', '  3 skipped', '     Tests  4526 passed (4526)', 'ℹ tests 8', 'more noise'].join('\n');
    expect(summaryLines(log)).toEqual(['1491 passed (8.3m)', '3 skipped', 'Tests  4526 passed (4526)', 'ℹ tests 8']);
  });
});
