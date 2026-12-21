import type { FullConfig } from '@playwright/test';
import { basename } from 'node:path';
import { acquireBrowserSlots, browserSlotBudget, browserSlotDir } from './browser-slots';

/**
 * Playwright globalSetup: hold this run's browser workers in the machine-wide pool until the run ends (#2754).
 * A train's run draws on the reservation its gate or affected-specs runner keeps (WB_BROWSER_RESERVATION).
 * Playwright starts the webServer before globalSetup, so a waiting run already holds its static server port.
 */
export default async function browserSlotsSetup(config: FullConfig, env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): Promise<() => void> {
  const budget = browserSlotBudget(env);
  if (budget === 0) return () => undefined;
  const suite = ['engines', 'ui-library', 'accounts'].find(name => config.configFile?.replaceAll('\\', '/').includes(`tests/${name}/`)) ?? 'visual';
  return acquireBrowserSlots(config.workers, {
    dir: browserSlotDir(env, cwd),
    budget,
    label: `${suite} in ${basename(cwd)}`,
    reservation: env.WB_BROWSER_RESERVATION || undefined,
  });
}
