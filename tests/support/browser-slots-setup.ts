import type { FullConfig } from '@playwright/test';
import { basename } from 'node:path';
import { acquireBrowserSlots, browserSlotBudget, browserSlotDir } from './browser-slots';

/** Playwright globalSetup: hold this run's browser workers in the machine-wide pool until the run ends (#2754). */
export default async function browserSlotsSetup(config: FullConfig): Promise<() => void> {
  const budget = browserSlotBudget(process.env);
  if (budget === 0) return () => undefined;
  const suite = ['engines', 'ui-library', 'accounts'].find(name => config.configFile?.includes(`tests/${name}/`)) ?? 'visual';
  return acquireBrowserSlots(config.workers, {
    dir: browserSlotDir(process.env, process.cwd()),
    budget,
    label: `${suite} in ${basename(process.cwd())}`,
  });
}
