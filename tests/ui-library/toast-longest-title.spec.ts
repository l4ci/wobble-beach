// #2690: the action-notice cases show the widest title of the 8 languages, picked by measured width, and show it whole at 320px.
import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

const LANGS = ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da'] as const;

test('Italian has the widest finished-quest and load-failed title of the 8 languages (Fredoka 700 15px)', async ({ page }) => {
  await openVerifiedFrame(page, 'feedback-toast', 'action-merged-toast');
  const widths = await page.evaluate(async langs => {
    const c = document.createElement('canvas').getContext('2d')!;
    c.font = '700 15px Fredoka';
    const out: Record<string, { ready: number; failed: number }> = {};
    for (const lang of langs) {
      const path = `/src/i18n/lang/${lang}/index.ts`;
      const table = (await import(/* @vite-ignore */ path))[lang] as Record<string, string>;
      // Three digits: the largest gold one quest pays is 150; the ranking holds for four and five digits too (every title adds the same).
      out[lang] = { ready: c.measureText(table['quests.ready']!.replace('{n}', '150')).width, failed: c.measureText(table['screens.common.loadFailed']!).width };
    }
    return out;
  }, LANGS);
  for (const key of ['ready', 'failed'] as const) {
    const widest = [...LANGS].sort((a, b) => widths[b]![key] - widths[a]![key])[0];
    expect(widest, `widest ${key} title: ${JSON.stringify(widths)}`).toBe('it');
  }
});

for (const state of ['action-toast', 'action-merged-toast'] as const) {
  test(`${state} shows its whole widest title at 320px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openVerifiedFrame(page, 'feedback-toast', state, 'noon', { holdToasts: true });
    const title = page.locator('#toast .toast-item .tt');
    await expect(title).toHaveText(state === 'action-toast' ? 'Impossibile caricare questa schermata' : /^Missione completata: riscuoti 10 oro/);
    const m = await title.evaluate(el => {
      const item = el.closest('.toast-item')!.getBoundingClientRect(), r = el.getBoundingClientRect();
      return { clipped: el.scrollHeight > el.clientHeight + 1, lines: Math.round(r.height / parseFloat(getComputedStyle(el).lineHeight)), inside: r.bottom <= item.bottom && item.left >= 0 && item.right <= innerWidth };
    });
    expect(m.clipped).toBe(false); expect(m.inside).toBe(true); expect(m.lines).toBeLessThanOrEqual(3);
  });
}

test('the match-not-stored notice shows its whole text at 320px in each language (#2733)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openVerifiedFrame(page, 'feedback-toast', 'match-not-stored-toast', 'noon', { holdToasts: true });
  const shown = await page.locator('#toast .toast-long .tt').evaluate(async (el, langs) => {
    const out: { lang: string; clipped: boolean; inside: boolean; lines: number }[] = [];
    for (const lang of langs) {
      const path = `/src/i18n/lang/${lang}/index.ts`;
      el.textContent = ((await import(/* @vite-ignore */ path))[lang] as Record<string, string>)['screens.menu.openMatchNotStored']!;
      const item = el.closest('.toast-item')!.getBoundingClientRect(), r = el.getBoundingClientRect();
      out.push({ lang, clipped: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1, inside: r.bottom <= item.bottom && item.left >= 0 && item.right <= innerWidth,
        lines: Math.round(r.height / parseFloat(getComputedStyle(el).lineHeight)) });
    }
    return out;
  }, LANGS);
  for (const { lang, lines, ...fit } of shown) {
    expect(fit, lang).toEqual({ clipped: false, inside: true });
    expect(lines, lang).toBeLessThanOrEqual(3);
  }
});
