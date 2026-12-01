// Spike #1796 (throwaway, never merged): measures the quest screen at a 100% and a 130% root font size.
import { writeFile } from 'node:fs/promises';
import { test } from '@playwright/test';
import { SCENARIOS } from './scenarios';
import { buildUrl, openScenario } from './scenario-page';
import { waitForRealFrames } from './wait-for-state';

const SIZES = [{ width: 320, height: 568 }, { width: 1280, height: 800 }];
const ROOTS = ['100%', '130%'];
const NAMES = ['quests-daily-claimable', 'quests-weekly'];
const OUT = process.env.PROBE_OUT ?? 'probe';

for (const name of NAMES) for (const viewport of SIZES) for (const root of ROOTS) {
  test(`probe ${name} ${viewport.width}x${viewport.height} root ${root} @desktop`, async ({ browser }, info) => {
    const s = SCENARIOS.find(x => x.name === name)!;
    const { context, page } = await openScenario(browser, info, s, buildUrl(s), { viewport });

    await page.evaluate(r => { document.documentElement.style.fontSize = r; }, root);
    await page.evaluate(() => document.fonts.ready); await page.evaluate(() => window.__tick(3));
    await waitForRealFrames(page, 6);
    const m = await page.evaluate(() => {
      const screen = document.getElementById('m-quests-screen')!;
      const vw = innerWidth, vh = innerHeight;
      const all = [...screen.querySelectorAll<HTMLElement>('*')].filter(e => e.getClientRects().length);
      const hasText = (e: HTMLElement) => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
      const clipped: string[] = [], outside: string[] = [];
      const label = (e: HTMLElement) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`;
      for (const e of all) {
        const cs = getComputedStyle(e), r = e.getBoundingClientRect();
        if (hasText(e) && !e.classList.contains('sr-only') && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || cs.webkitLineClamp !== 'none')
          && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) clipped.push(label(e));
        if (r.right > vw + 0.5 || r.left < -0.5) outside.push(label(e));
      }
      let scroller: HTMLElement | null = screen, scroll = 0;
      while (scroller) { const o = getComputedStyle(scroller).overflowY; if ((o === 'auto' || o === 'scroll') && scroller.scrollHeight > scroller.clientHeight) { scroll = scroller.scrollHeight - scroller.clientHeight; break; } scroller = scroller.parentElement; }
      const card = (screen.closest('.card') ?? screen.closest('#cardwrap') ?? screen) as HTMLElement;
      const cr = card.getBoundingClientRect();
      const fitted = [...screen.querySelectorAll<HTMLElement>('[data-fit]')].filter(e => e.getAttribute('style')?.includes('font') || e.style.cssText.includes('--')).length;
      const fitSizes = [...screen.querySelectorAll<HTMLElement>('[data-fit]')].filter(e => e.getClientRects().length).map(e => parseFloat(getComputedStyle(e).fontSize));
      const px = (sel: string) => { const e = screen.querySelector<HTMLElement>(sel); return e ? getComputedStyle(e).fontSize : 'n/a'; };
      return {
        rootPx: getComputedStyle(document.documentElement).fontSize, appHeight: document.body.style.getPropertyValue('--app-height'),
        nameFont: px('.quest-name'), goldFont: px('.quest-gold'), footerFont: px('.quest-footer'), tabFont: px('[role=tab]'),
        card: { top: Math.round(cr.top), bottom: Math.round(cr.bottom), width: Math.round(cr.width), fitsH: cr.bottom <= vh + 0.5 && cr.top >= -0.5, fitsW: cr.right <= vw + 0.5 && cr.left >= -0.5 },
        scrollPx: scroll, clipped, outside, fittedLabels: fitted, fitSizes,
      };
    });
    console.log(`PROBE ${name} ${viewport.width}x${viewport.height} ${root} ${info.project.name} ${JSON.stringify(m)}`);
    await writeFile(`${OUT}/${name}-${viewport.width}x${viewport.height}-${root.replace('%', '')}-${info.project.name}.png`, await page.screenshot());
    await context.close();
  });
}
