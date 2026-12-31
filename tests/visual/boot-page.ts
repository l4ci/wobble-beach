import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { BOOT_TIMEOUT_MS, waitForBuildBoot } from './wait-for-state';

export interface SeedOptions {
  preset: Record<string, string>;
  clear?: boolean;
  once?: { storage: 'session' | 'local'; key: string; value?: string };
  missing?: string;
  now?: boolean;
  clock?: 'deterministic' | Date;
}

/** Register a preset before navigation, or apply it to the current document with `now`. */
export async function seedPage<Arg = undefined>(page: Page, options: SeedOptions, afterSeed?: (arg: Arg) => void, arg?: Arg): Promise<void> {
  // Keep the guard, writes and custom setup in one init script. Playwright does not
  // guarantee the execution order of separate addInitScript registrations.
  const seed = ({ preset, clear, once, missing }: SeedOptions) => {
    // Init scripts run on `about:blank` too, which a spec opens between two boots: it has no storage, and reading it throws (#3162).
    if (window.origin === 'null') return false;
    const storage = once?.storage === 'local' ? localStorage : sessionStorage;
    if (once && storage.getItem(once.key)) return false;
    if (missing && localStorage.getItem(missing)) return false;
    if (clear) localStorage.clear();
    if (once) storage.setItem(once.key, once.value ?? '1');
    // The profile save (identities, active id, stats) seeds a fresh device only: once the app wrote its own, a reload keeps it,
    // as it did when presets held the read-only migration source `bv.profiles` instead (see seed-save.ts).
    const hasSave = localStorage.getItem('bv.identities') !== null;
    const isProfileSave = (key: string) => key === 'bv.identities' || key === 'bv.activeProfile' || key.startsWith('bv.stats.');
    for (const [key, value] of Object.entries(preset)) if (!(hasSave && isProfileSave(key))) localStorage.setItem(key, value);
    return true;
  };
  let content = `if ((${seed.toString()})(${JSON.stringify(options)})) {`;
  if (afterSeed) content += `(${afterSeed.toString()})(${JSON.stringify(arg) ?? 'undefined'});`;
  content += '}';
  // The clock still installs on every document, even when a reload keeps its save.
  if (options.clock === 'deterministic') content += '\n' + await readFile(join(import.meta.dirname, 'determinism.js'), 'utf8');
  else if (options.clock) await page.clock.setFixedTime(options.clock);
  if (options.now) await page.evaluate(content);
  else await page.addInitScript({ content });
}

export async function bootPage(page: Page, options: SeedOptions & {
  url?: string;
  timeout?: number;
  pins?: { daytime?: Parameters<NonNullable<Window['__wbDebug']>['pinDaytime']>[0]; season?: Parameters<NonNullable<Window['__wbDebug']>['pinSeason']>[0]; ticks?: number };
}): Promise<void> {
  await seedPage(page, options);
  await page.goto(options.url ?? '/dist/index.html?wbdebug=1');
  if (options.clock === 'deterministic') await waitForBuildBoot(page, options.timeout ?? BOOT_TIMEOUT_MS);
  else await page.locator('#boot-loading').waitFor({ state: 'detached' });
  if (options.pins) {
    if (options.pins.daytime !== undefined) await page.evaluate(daytime => window.__wbDebug!.pinDaytime(daytime), options.pins.daytime);
    if (options.pins.season !== undefined) await page.evaluate(season => window.__wbDebug!.pinSeason(season), options.pins.season);
    if (options.pins.ticks !== undefined) await page.evaluate(ticks => window.__tick(ticks), options.pins.ticks);
  }
}
