import { expect, test } from '@playwright/test';
import { bootPage } from './boot-page';
import { PRESETS } from './presets';

// The one browser spec that boots from the read-only migration source `bv.profiles`; every other spec seeds the current schema (seed-save.ts).
test('a save with only the legacy nested profiles migrates on boot @desktop', async ({ page }) => {
  const legacy = { id: 'prof0001', name: 'Volker', color: 'Blau', device: 'auto', ball: 2, country: 'DE', stats: { gold: 77, goldEarned: 77, xp: 400 }, skin: { id: 'bumps', parts: ['sunglasses'] } };
  await bootPage(page, { preset: { 'bv.settings': PRESETS.player['bv.settings'], 'bv.profiles': JSON.stringify([legacy]), 'bv.activeProfile': 'prof0001' } });
  const saved = await page.evaluate(() => ({
    identities: JSON.parse(localStorage.getItem('bv.identities')!) as { id: string; name: string; inventory: string[] }[],
    stats: JSON.parse(localStorage.getItem('bv.stats.prof0001')!) as { gold: number; xp: number },
    nested: localStorage.getItem('bv.profiles'),
  }));
  expect(saved.identities.map(p => p.name)).toEqual(['Volker']);
  expect(saved.identities[0].inventory).toContain('color:Blau');
  expect(saved.stats).toMatchObject({ gold: 77, xp: 400 });
  expect(saved.nested).toBe(JSON.stringify([legacy]));
});
