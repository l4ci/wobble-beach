import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Playwright scheduling', () => {
  it.each([
    ['visual', 2, () => import('../../../playwright.config')],
    ['engines', 2, () => import('../../engines/playwright.config')],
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

  it.each([
    ['visual', () => import('../../../playwright.config')],
    ['engines', () => import('../../engines/playwright.config')],
    ['ui-library', () => import('../../ui-library/playwright.config')],
    ['accounts', () => import('../../accounts/playwright.config')],
  ] as const)('%s takes its browser workers from the machine-wide limit (#2754)', async (_suite, loadConfig) => {
    const { default: config } = await loadConfig();
    expect(String(config.globalSetup)).toMatch(/(^|[/\\])support[/\\]browser-slots-setup\.ts$/);
  });
});
