import { describe, expect, it } from 'vitest';

/**
 * A failed gate run keeps Playwright's output folder (#1218), but a trace only exists when the config records one:
 * the accounts failure of #1226 left an error context and a screenshot, so its cause was inferred (#1228).
 * `retain-on-failure` writes the trace to the output folder only for a failing test; no config sets retries.
 * The accounts config records the light form (actions and network timings), which keeps the run time.
 */
describe('accounts Playwright config', () => {
  it('records a light trace for a failing test and sets no retries', async () => {
    const config = (await import('../../accounts/playwright.config')).default;
    expect(config.use?.trace).toEqual({ mode: 'retain-on-failure', screenshots: false, snapshots: false, sources: false });
    expect(config.retries ?? 0).toBe(0);
  });
});
