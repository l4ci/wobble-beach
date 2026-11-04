import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Playwright scheduling', () => {
  it.each([
    ['visual', 3, () => import('../../../playwright.config')],
    ['engines', 4, () => import('../../engines/playwright.config')],
  ] as const)('%s runs independent tests with %i workers by default', async (_suite, workers, loadConfig) => {
    vi.stubEnv('PW_WORKERS', undefined);
    for (const name of ['PORT', 'SIGNAL_PORT', 'ROTA_PORT_BASE', 'ROTA_PORT_BLOCK']) {
      vi.stubEnv(name, undefined);
    }
    vi.resetModules();

    const { default: config } = await loadConfig();

    expect(config.workers).toBe(workers);
    expect(config.fullyParallel).toBe(true);
  });

  it('runs rendered free-flight timing once after the concurrent engine projects', async () => {
    const { default: config } = await import('../../engines/playwright.config');
    const projects = config.projects ?? [];
    const title = '260 rendered free flight and local input stay responsive through short ordered bursts';
    const matches = (pattern: RegExp | RegExp[] | undefined, value: string, fallback: boolean) =>
      pattern === undefined ? fallback : [pattern].flat().some(expression => expression.test(value));
    const selected = projects.filter(project => {
      if (project.testIgnore instanceof RegExp && project.testIgnore.test('online-app.spec.ts')) return false;
      const fullTitle = `${project.name} online-app.spec.ts ${title}`;
      return matches(project.grep, fullTitle, true) && !matches(project.grepInvert, fullTitle, false);
    });

    expect(selected.map(project => project.name)).toEqual(['chromium-timing']);
    const timing = selected[0];
    expect(timing.testMatch).toBe('online-app.spec.ts');
    expect(timing.dependencies).toEqual(['chromium', 'webkit']);
    expect(timing.fullyParallel).toBe(false);
    expect(timing.use).toEqual(projects.find(project => project.name === 'chromium')?.use);
    expect(matches(timing.grep, `${title} extra`, true)).toBe(false);
    expect(matches(timing.grep, '260 bounded rollback is visible through a profiled real WebRTC channel', true)).toBe(false);
  });
});
