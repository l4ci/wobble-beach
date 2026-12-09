import type { Page } from '@playwright/test';

/** Picks a language in the settings dropdown (#c-lang). */
export async function pickLang(page: Page, name: string): Promise<void> {
  await page.click('#settings-tab-general'); // the language lives on the General tab
  await page.locator('#c-lang .dd-btn').click();
  await page.locator('#c-lang').getByRole('option', { name, exact: true }).click();
}

const LABELS = [['de', 'German / Deutsch', 'Deutsch'], ['en', 'English', 'English'], ['es', 'Spanish / Español', 'Español'], ['it', 'Italian / Italiano', 'Italiano'],
  ['pl', 'Polish / Polski', 'Polski'], ['fr', 'French / Français', 'Français'], ['tr', 'Turkish / Türkçe', 'Türkçe'], ['da', 'Danish / Dansk', 'Dansk']] as const;

/** The eight picker labels while `active` is the UI language: English and native name, the active language in its own name only (#2163). */
export const languageOptions = (active: string): string[] => LABELS.map(([code, both, own]) => code === active ? own : both);
