import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Playwright scheduling', () => {
  it.each([
    ['visual', () => import('../../../playwright.config')],
    ['engines', () => import('../../engines/playwright.config')],
  ] as const)('%s runs independent tests with two workers by default', async (_suite, loadConfig) => {
    vi.stubEnv('PW_WORKERS', undefined);
    for (const name of ['PORT', 'SIGNAL_PORT', 'ROTA_PORT_BASE', 'ROTA_PORT_BLOCK']) {
      vi.stubEnv(name, undefined);
    }
    vi.resetModules();

    const { default: config } = await loadConfig();

    expect(config.workers).toBe(2);
    expect(config.fullyParallel).toBe(true);
  });
});
