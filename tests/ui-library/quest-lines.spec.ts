import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';
import { expectPx } from './scale';
import { BALL_ITEMS } from '../../src/data/balls';
import { COLOR_NAMES, colorLabel } from '../../src/data/colors';
import { ITEMS, baseItemId } from '../../src/data/items';
import { LANGS, loadLang, setLang, t, type Lang } from '../../src/i18n';
import { botDifficultyName } from '../../src/profile/bot-label';
import { QUEST_CATALOGUE } from '../../src/profile/quest-catalogue';
import { itemLabel } from '../../src/ui/item-label';
import { questGoalKey } from '../../src/ui/text-keys';

// Kept apart from quests.spec.ts: this file measures the layout of the library cases at phone and desktop width, quests.spec.ts drives the quest behaviour.
// #1128: desktop shows each quest on one 36px line; at 700px and below the progress moves under the name.
async function open(page: Page, id: string, viewport: string, locale?: Lang) {
  await navigateCase(page, id, { query: `&verify=on&viewport=${viewport}${locale ? `&locale=${locale}` : ''}` });
  await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
  return page.frameLocator('iframe[title="Production UI preview"]');
}

type Facts = { need: number; have: number; lines: number; font: number; line: number; spread: number; outside: boolean; clipped: boolean; ellipsis: string; text: string; hidden: string | null; under: boolean; barLeft: number; nameLeft: number; countRight: number; progRight: number };
const measure = (frame: ReturnType<Page['frameLocator']>): Promise<Facts[]> => frame.locator('.quest-line').evaluateAll(rows => rows.map(row => {
  const q = <T extends HTMLElement>(s: string) => row.querySelector<T>(s)!, main = q('.quest-main'), name = q('.quest-name'), prog = q('.quest-prog'), bar = q('.quest-progress'), count = q('.quest-count');
  const box = main.getBoundingClientRect(), n = name.getBoundingClientRect(), p = prog.getBoundingClientRect();
  // Icon, name, gold and help always share the first line; on desktop the progress block does too.
  const first = [...main.children].filter(c => c !== prog).map(c => c.getBoundingClientRect());
  const centres = [...first, ...(p.top < n.bottom - 1 ? [p] : [])].map(r => r.top + r.height / 2);
  return {
    need: name.scrollWidth, have: name.clientWidth, lines: Math.round(n.height / parseFloat(getComputedStyle(name).lineHeight)), font: parseFloat(getComputedStyle(name).fontSize), line: row.getBoundingClientRect().height, spread: Math.max(...centres) - Math.min(...centres),
    outside: [...main.children].some(c => { const r = c.getBoundingClientRect(); return r.right > box.right + 1 || r.left < box.left - 1; }),
    clipped: name.scrollWidth > name.clientWidth || name.scrollHeight > name.clientHeight, ellipsis: getComputedStyle(name).textOverflow, text: name.textContent ?? '', hidden: q('.quest-ico').getAttribute('aria-hidden'),
    under: p.top >= n.bottom - 1, barLeft: bar.getBoundingClientRect().left, nameLeft: n.left, countRight: count.getBoundingClientRect().right, progRight: p.right,
  };
}));

for (const id of ['quests-daily-in-progress-mobile', 'quests-daily-claimable-mobile', 'quests-weekly-credited-mobile', 'quests-custom-long']) {
  test(`desktop: every quest is one line: ${id}`, async ({ page }) => {
    const facts = await measure(await open(page, id, '1280x800'));
    expect(facts.length).toBeGreaterThan(0);
    for (const f of facts) {
      // #1575: the 36px line of #1128, scaled by 1.3 at 1280px.
      expect(f.line, f.text).toBeCloseTo(36 * 1.3, 0);
      // Sub-pixel layout can move a centre by up to 1px; more means a part has left the line.
      expect(f.spread).toBeLessThanOrEqual(1);
      expect(f.under, 'progress stays on the line').toBe(false);
      expect(f.outside).toBe(false);
      expect(f.hidden).toBe('true');
    }
  });
}

// #1575: from 1280px the quest screen grows its lines with the viewport: 1.3 times the phone size at 1280px, up to 1.6 times at 1920px and wider.
// Font sizes are read in window pixels: a computed size is in the menu's own lengths, so it is multiplied by the menu zoom (#2584).
type Scale = { z: number; name: number; count: number; bar: number; gold: number; help: number; tab: number; reset: number; width: number };
const scaleOf = (frame: ReturnType<Page['frameLocator']>): Promise<Scale> => frame.locator('#m-quests-screen').evaluate(card => {
  const z = Number.parseFloat(getComputedStyle(card.closest('#menu')!).zoom) || 1;
  const font = (s: string) => parseFloat(getComputedStyle(card.querySelector(s)!).fontSize) * z, height = (s: string) => card.querySelector(s)!.getBoundingClientRect().height;
  return { z, name: font('.quest-name'), count: font('.quest-count'), bar: height('.quest-progress'), gold: font('.quest-gold'), help: height('.quest-help .helpbtn'), tab: font('[data-quest-tabs] [role=tab]'), reset: font('.quest-reset'), width: card.closest('.cardwrap')!.getBoundingClientRect().width };
});
// Today's sizes (the phone and small desktop size): name 15px, numbers 12.5px, bar 6px, gold 13px, help button 32px, tabs 15px, reset line 13px.
const BASE: Scale = { z: 1, name: 15, count: 12.5, bar: 6, gold: 13, help: 32, tab: 15, reset: 13, width: 720 };
test('desktop: the quest screen scales its rows with the viewport up to 1920px', async ({ page }) => {
  await page.setViewportSize({ width: 2700, height: 1600 });
  const at: Record<string, Scale> = {};
  for (const viewport of ['1280x800', '1920x1080', '2560x1440']) at[viewport] = await scaleOf(await open(page, 'quests-daily-in-progress-mobile', viewport));
  for (const key of ['name', 'count', 'bar', 'gold', 'help', 'reset'] as const) {
    expect(at['1280x800']![key], `${key} at 1280px is clearly larger than today`).toBeGreaterThanOrEqual(BASE[key] * 1.25);
    expect(at['1920x1080']![key], `${key} grows from 1280px to 1920px`).toBeGreaterThan(at['1280x800']![key]);
    expect(at['2560x1440']![key], `${key} stops growing at 1920px`).toBeCloseTo(at['1920x1080']![key], 1);
  }
  expect(at['1920x1080']!.name, 'name at the limit').toBeCloseTo(24, 1);
  // The tabs keep the shared control size of the achievement popup (quests.spec.ts compares the two).
  for (const viewport of Object.keys(at)) expectPx(at[viewport]!.tab, BASE.tab, at[viewport]!.z, `tabs at ${viewport}`);
  expect(at['1920x1080']!.width, 'the card grows with the rows').toBeGreaterThan(at['1280x800']!.width);
});
// AC-3: the refusal of a claim grows with the lines: the save-failed text and the disabled offline claim button.
test('desktop: the refusal of a claim scales with the lines', async ({ page }) => {
  await page.setViewportSize({ width: 2100, height: 1300 });
  for (const [viewport, unit] of [['900x600', 1], ['1280x800', 1.3], ['1920x1080', 1.6]] as const) {
    const error = await open(page, 'quests-error-retry', viewport);
    await expect(page.locator('#viewport')).toHaveValue(viewport);
    expect(await error.locator('#m-quests-screen .quest-error p').evaluate(el => parseFloat(getComputedStyle(el).fontSize) * (Number.parseFloat(getComputedStyle(el.closest('#menu')!).zoom) || 1)), `error text at ${viewport}`).toBeCloseTo(16 * unit, 1);
    const offline = await open(page, 'quests-claim-offline', viewport);
    await expect(page.locator('#viewport')).toHaveValue(viewport);
    const claim = offline.locator('#m-quests-screen button.ach-claim:disabled').first();
    expect(await claim.evaluate(el => el.getBoundingClientRect().height), `offline claim at ${viewport}`).toBeCloseTo(32 * unit, 1);
    expect(await claim.evaluate(el => parseFloat(getComputedStyle(el).fontSize) * (Number.parseFloat(getComputedStyle(el.closest('#menu')!).zoom) || 1)), `offline claim text at ${viewport}`).toBeCloseTo(15 * unit, 1);
  }
});
test('small desktop 900x600 keeps today\'s sizes', async ({ page }) => {
  const at = await scaleOf(await open(page, 'quests-daily-in-progress-mobile', '900x600'));
  for (const key of ['name', 'count', 'bar', 'gold', 'help', 'tab', 'reset'] as const) expect(at[key], key).toBeCloseTo(BASE[key], 1);
});

// #1575 AC-4: at the smallest and the largest desktop size the tabs and the longest regular and Custom-rules names fit in every language.
for (const viewport of ['1280x800', '1920x1080']) {
  test(`desktop ${viewport}: tabs and long names fit in all 8 languages`, async ({ page }) => {
    await page.setViewportSize({ width: 2100, height: 1300 });
    for (const locale of LANGS) {
      for (const id of ['quests-normal-names', 'quests-custom-long']) {
        const frame = await open(page, id, viewport, locale);
        await expect(page.locator('#viewport'), 'the catalog took the viewport').toHaveValue(viewport);
        for (const f of await measure(frame)) {
          expect(f.outside, `${locale} ${id}: ${f.text}`).toBe(false);
          expect(f.spread, `${locale} ${id}: ${f.text} stays on its line`).toBeLessThanOrEqual(1);
          expect(f.under, `${locale} ${id}: progress stays on the line`).toBe(false);
          // As on phones (#1377): a long name wraps to two lines, then shrinks to 12px, and only then ends in the ellipsis.
          expect(f.lines, `${locale} ${id}: ${f.text}`).toBeLessThanOrEqual(2);
          if (id === 'quests-normal-names') expect(f.clipped, `${locale}: ${f.text} is cut at ${f.font}px`).toBe(false);
          else if (f.clipped) expect(f.font, `${locale} ${id}: ${f.text} cut before it shrank`).toBe(12);
        }
        const tabs = await frame.locator('#m-quests-screen [data-quest-tabs] [role=tab]').evaluateAll(els => els.map(el => {
          const range = document.createRange(); range.selectNodeContents(el);
          const row = el.closest('.tabrow')!.getBoundingClientRect(), card = el.closest('.cv')!.getBoundingClientRect(), box = el.getBoundingClientRect();
          return { text: el.textContent, fits: el.scrollWidth <= el.clientWidth && range.getBoundingClientRect().width <= box.width + 0.25, inside: box.left >= row.left - 0.5 && box.right <= row.right + 0.5 && row.left >= card.left && row.right <= card.right };
        }));
        expect(tabs, `${locale} ${id}`).toHaveLength(2);
        for (const tab of tabs) expect(tab, `${locale} ${id}`).toMatchObject({ fits: true, inside: true });
      }
    }
  });
}

for (const viewport of ['390x844', '320x568']) {
  for (const id of ['quests-daily-in-progress-mobile', 'quests-daily-claimable-mobile', 'quests-weekly-credited-mobile', 'quests-custom-long']) {
    test(`phone ${viewport}: progress sits under the name: ${id}`, async ({ page }) => {
      const facts = await measure(await open(page, id, viewport));
      expect(facts.length).toBeGreaterThan(0);
      for (const f of facts) {
        expect(f.under, `${f.text}: progress is the second line`).toBe(true);
        expect(Math.abs(f.barLeft - f.nameLeft) <= 1 || f.barLeft > f.nameLeft, 'the bar starts at the name, not under the icon').toBe(true);
        expect(f.countRight, 'numbers end at the right end of the bar').toBeCloseTo(f.progRight, 0);
        expect(f.spread).toBeLessThanOrEqual(1);
        expect(f.outside).toBe(false);
        expect(f.hidden).toBe('true');
        expect(f.ellipsis).toBe('ellipsis');
      }
    });
  }
  test(`phone ${viewport}: the names of normal quests at the viewport width`, async ({ page }) => {
    const frame = await open(page, 'quests-normal-names', viewport);
    const facts = await measure(frame);
    expect(facts.map(f => f.text)).toEqual(['Punkte erzielen', 'Mit Taucherbrille mit Schnorchel spielen', 'Schmetterbälle schlagen']);
    // #1377 (maintainer decision, replacing #1128's one-line rule on phones): a long name wraps to two lines and shrinks to 12px
    // before an ellipsis cuts it. "Punkte erzielen" is the control that stays one line at full size.
    expect(facts[0]!.lines, 'Punkte erzielen stays one line').toBe(1);
    expect(facts[0]!.font, 'Punkte erzielen keeps its size').toBe(15);
    expect(facts[1]!.lines, `${facts[1]!.text} wraps`).toBe(2);
    for (const f of facts) {
      expect(f.lines, f.text).toBeLessThanOrEqual(2);
      expect(f.font, f.text).toBeGreaterThanOrEqual(12);
      expect(f.outside, f.text).toBe(false);
      // At 390px every name fits; at 320px a name may end in the ellipsis, but only once it is down to 12px.
      if (viewport === '390x844') expect(f.clipped, `${f.text}: cut at ${f.font}px`).toBe(false);
      else if (f.clipped) expect(f.font, `${f.text}: cut before it shrank to 12px`).toBe(12);
    }
    // A cut name stays complete for assistive technology: the text node and the title both hold it.
    const titles = await frame.locator('.quest-name').evaluateAll(els => els.map(el => [el.textContent, el.getAttribute('title')]));
    for (const [text, title] of titles) expect(title).toBe(text);
  });
}

test('phone 320x568: a long Custom-rules name wraps to two lines and stays complete in the DOM', async ({ page }) => {
  const facts = await measure(await open(page, 'quests-custom-long', '320x568'));
  expect(facts.some(f => f.lines === 2)).toBe(true);
  for (const f of facts) {
    expect(f.text.length).toBeGreaterThan(0);
    expect(f.lines, f.text).toBeLessThanOrEqual(2);
    if (f.clipped) expect(f.font, `${f.text}: cut before it shrank to 12px`).toBe(12);
  }
});

/** Every quest name a language can produce: each goal with each name its parameter can take (#1377). */
async function questNames(lang: Lang): Promise<string[]> {
  await loadLang(lang);
  setLang(lang);
  const names: Partial<Record<string, string[]>> = {
    D04: [0, 1, 2].map(botDifficultyName), D05: COLOR_NAMES.map(colorLabel), D06: [...new Set(ITEMS.map(i => baseItemId(i.id)))].map(itemLabel), D07: BALL_ITEMS.map(b => itemLabel(b.id)),
  };
  return QUEST_CATALOGUE.flatMap(d => (names[d.id] ?? ['']).map(name => t(questGoalKey(d.id), { name })));
}

// #1377: the widest name of every language fits the 390px phone row in at most two lines at 12px or more, with no ellipsis.
for (const lang of LANGS) {
  test(`phone 390x844: the widest quest name fits its row (${lang})`, async ({ page }) => {
    const names = await questNames(lang);
    expect(names.length).toBeGreaterThan(100);
    const frame = await open(page, 'quests-normal-names', '390x844', lang);
    const fit = await frame.locator('.quest-name').first().evaluate(async (name, list) => {
      // Measure every candidate at the stylesheet size in an unconstrained copy, then show the widest in the real row.
      const probe = name.cloneNode() as HTMLElement;
      probe.style.cssText = 'position:absolute;visibility:hidden;display:block;width:max-content;max-width:none;white-space:nowrap';
      probe.removeAttribute('data-fit');
      name.parentElement!.append(probe);
      const widths = list.map(text => { probe.textContent = text; return { text, width: probe.getBoundingClientRect().width }; });
      probe.remove();
      const widest = widths.reduce((a, b) => (b.width > a.width ? b : a));
      name.textContent = widest.text;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const css = getComputedStyle(name);
      return { text: widest.text, natural: Math.round(widest.width), cut: name.scrollWidth > name.clientWidth || name.scrollHeight > name.clientHeight, lines: Math.round(name.getBoundingClientRect().height / parseFloat(css.lineHeight)), font: parseFloat(css.fontSize) };
    }, names);
    expect(fit.cut, `${fit.text} (${fit.natural}px at 15px) is cut at ${fit.font}px`).toBe(false);
    expect(fit.lines, fit.text).toBeLessThanOrEqual(2);
    expect(fit.font, fit.text).toBeGreaterThanOrEqual(12);
  });
}
