import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';
import { expectPx, menuScale } from './scale';
import { BALL_ITEMS } from '../../src/data/balls';
import { COLOR_NAMES, colorLabel } from '../../src/data/colors';
import { ITEMS, baseItemId } from '../../src/data/items';
import { LANGS, loadLang, setLang, t, type Lang } from '../../src/i18n';
import { botDifficultyName } from '../../src/profile/bot-label';
import { QUEST_CATALOGUE } from '../../src/profile/quest-catalogue';
import { itemLabel } from '../../src/ui/item-label';
import { questGoalKey } from '../../src/ui/text-keys';

// Kept apart from quests.spec.ts: this file measures the layout of the library cases at phone and desktop width, quests.spec.ts drives the quest behaviour.
// #3085: desktop shows each quest as one 54px row of the card; at 700px and below the progress moves under the name.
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
  const z = Number.parseFloat(getComputedStyle(row.closest('#menu')!).zoom) || 1;   // rects are in window pixels, computed lengths in the menu's own (#2584)
  const centres = [...first, ...(p.top < n.bottom - 1 ? [p] : [])].map(r => r.top + r.height / 2);
  return {
    need: name.scrollWidth, have: name.clientWidth, lines: Math.round(n.height / (parseFloat(getComputedStyle(name).lineHeight) * z)), font: parseFloat(getComputedStyle(name).fontSize), line: row.getBoundingClientRect().height, spread: Math.max(...centres) - Math.min(...centres),
    outside: [...main.children].some(c => { const r = c.getBoundingClientRect(); return r.right > box.right + 1 || r.left < box.left - 1; }),
    clipped: name.scrollWidth > name.clientWidth || name.scrollHeight > name.clientHeight, ellipsis: getComputedStyle(name).textOverflow, text: name.textContent ?? '', hidden: q('.quest-ico').getAttribute('aria-hidden'),
    under: p.top >= n.bottom - 1, barLeft: bar.getBoundingClientRect().left, nameLeft: n.left, countRight: count.getBoundingClientRect().right, progRight: p.right,
  };
}));

for (const id of ['quests-daily-in-progress-mobile', 'quests-daily-claimable-mobile', 'quests-weekly-credited-mobile', 'quests-custom-long']) {
  test(`desktop: every quest is one row: ${id}`, async ({ page }) => {
    const frame = await open(page, id, '1280x800');
    const facts = await measure(frame), k = await menuScale(frame);
    expect(facts.length).toBeGreaterThan(0);
    for (const f of facts) {
      // The row of the menu style, times the menu factor (#2725).
      expectPx(f.line, 54, k, f.text);
      // Sub-pixel layout can move a centre by up to 1px; more means a part has left the line.
      expect(f.spread).toBeLessThanOrEqual(1);
      expect(f.under, 'progress stays on the line').toBe(false);
      expect(f.outside).toBe(false);
      expect(f.hidden).toBe('true');
    }
  });
}

// #2725: the quest screen has no desktop sizes of its own; like every menu screen it takes the menu factor (#2584).
// Font sizes are read in window pixels: a computed size is in the menu's own lengths, so it is multiplied by the menu zoom.
type Scale = { width: number; name: number; count: number; bar: number; gold: number; help: number; tab: number; reset: number };
const scaleOf = (frame: ReturnType<Page['frameLocator']>): Promise<Scale> => frame.locator('#m-quests-screen').evaluate(card => {
  const z = Number.parseFloat(getComputedStyle(card.closest('#menu')!).zoom) || 1;
  const font = (s: string) => parseFloat(getComputedStyle(card.querySelector(s)!).fontSize) * z, height = (s: string) => card.querySelector(s)!.getBoundingClientRect().height;
  return { width: card.closest('#cardwrap')!.getBoundingClientRect().width, tab: font('[role=tab]'), name: font('.quest-name'), count: font('.quest-count'), bar: height('.quest-progress'), gold: font('.quest-gold'), help: height('.quest-help .helpbtn'), reset: font('.quest-reset') };
});
// The sizes at factor 1: name 16px, numbers 12.5px, bar 6px, gold 13px, help button 40px, tabs 15px, reset line 13px, card 720px.
const BASE = { name: 16, count: 12.5, bar: 6, gold: 13, help: 40, tab: 15, reset: 13, width: 720 } as const;
test('desktop: the quest screen takes the menu factor and matches the achievements tab', async ({ page }) => {
  await page.setViewportSize({ width: 2700, height: 1600 });
  for (const [viewport, factor] of [['1280x800', 1.2], ['1920x1080', 1.48], ['2560x1440', 1.8]] as const) {
    const other = await (await open(page, 'stats-achievements', viewport)).locator('#m-quests-screen').evaluate(card => {
      const claim = card.querySelector('.ach-claim')!, z = Number.parseFloat(getComputedStyle(card.closest('#menu')!).zoom) || 1;
      return { width: card.closest('#cardwrap')!.getBoundingClientRect().width, name: parseFloat(getComputedStyle(claim).fontSize) * z, help: claim.getBoundingClientRect().height };
    });
    const frame = await open(page, 'quests-daily-in-progress-mobile', viewport);
    const at = await scaleOf(frame);
    expect(await menuScale(frame), `factor at ${viewport}`).toBeCloseTo(factor, 3);
    for (const key of Object.keys(BASE) as (keyof typeof BASE)[]) expect.soft(at[key], `${key} at ${viewport}`).toBeCloseTo(BASE[key] * factor, 1);
    for (const key of ['width', 'name', 'help'] as const) expect.soft(at[key], `${key} at ${viewport} against the achievements tab`).toBeCloseTo(other[key], 1);
  }
});
test('quest rows are whole and clear of each other on the smallest phone and the largest window', async ({ page }) => {
  await page.setViewportSize({ width: 2700, height: 1600 });
  for (const viewport of ['320x568', '2560x1440']) for (const id of ['quests-daily-claimable-mobile', 'quests-custom-long', 'quests-event-open']) {
    const frame = await open(page, id, viewport);
    const rows = await frame.locator('.quest-line').evaluateAll(els => els.map(el => {
      const main = el.querySelector('.quest-main')!, box = main.getBoundingClientRect(), row = el.getBoundingClientRect(), card = el.closest('.cv')!.getBoundingClientRect();
      return { top: row.top, bottom: row.bottom, inCard: row.left >= card.left && row.right <= card.right,
        inside: [...main.children].every(part => { const r = part.getBoundingClientRect(); return r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5 && r.left >= box.left - 0.5 && r.right <= box.right + 0.5; }) };
    }));
    expect(rows.length, `${id} at ${viewport}`).toBeGreaterThan(0);
    rows.forEach((row, i) => {
      expect(row, `${id} at ${viewport}, row ${i}`).toMatchObject({ inCard: true, inside: true });
      if (i) expect(row.top, `${id} at ${viewport}, row ${i} starts below row ${i - 1}`).toBeGreaterThanOrEqual(rows[i - 1]!.bottom - 0.5);
    });
  }
});
// The refusal of a claim takes the same factor: the save-failed text and the disabled offline claim button.
test('desktop: the refusal of a claim scales with the lines', async ({ page }) => {
  await page.setViewportSize({ width: 2100, height: 1300 });
  for (const [viewport, unit] of [['900x600', 1], ['1280x800', 1.2], ['1920x1080', 1.48]] as const) {
    const error = await open(page, 'quests-error-retry', viewport);
    await expect(page.locator('#viewport')).toHaveValue(viewport);
    expect(await error.locator('#m-quests-screen .quest-error p').evaluate(el => parseFloat(getComputedStyle(el).fontSize) * (Number.parseFloat(getComputedStyle(el.closest('#menu')!).zoom) || 1)), `error text at ${viewport}`).toBeCloseTo(16 * unit, 1);
    const offline = await open(page, 'quests-claim-offline', viewport);
    await expect(page.locator('#viewport')).toHaveValue(viewport);
    const claim = offline.locator('#m-quests-screen button.ach-claim:disabled').first();
    expect(await claim.evaluate(el => el.getBoundingClientRect().height), `offline claim at ${viewport}`).toBeCloseTo(40 * unit, 1);
    expect(await claim.evaluate(el => parseFloat(getComputedStyle(el).fontSize) * (Number.parseFloat(getComputedStyle(el.closest('#menu')!).zoom) || 1)), `offline claim text at ${viewport}`).toBeCloseTo(15 * unit, 1);
  }
});
test('small desktop 900x600 keeps today\'s sizes', async ({ page }) => {
  const at = await scaleOf(await open(page, 'quests-daily-in-progress-mobile', '900x600'));
  for (const key of Object.keys(BASE) as (keyof typeof BASE)[]) expect(at[key], key).toBeCloseTo(BASE[key], 1);
});
test('the deadline of an event quest is 12px times the menu factor, smaller than the quest name', async ({ page }) => {
  await page.setViewportSize({ width: 2100, height: 1300 });
  for (const [viewport, factor] of [['390x844', 1], ['900x600', 1], ['1920x1080', 1.48]] as const) {
    const frame = await open(page, 'quests-event-open', viewport);
    const size = (selector: string) => frame.locator(`#m-quests-screen ${selector}`).first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    const deadline = await size('.quest-event-ends');
    expect(deadline * await menuScale(frame), viewport).toBeCloseTo(12 * factor, 1);
    expect(deadline, `${viewport}: smaller than the quest name`).toBeLessThan(await size('.quest-name'));
  }
});

// At the smallest and the largest menu factor above 1 the tabs and the longest regular and Custom-rules names fit in every language.
for (const viewport of ['1280x800', '2560x1440']) {
  test(`desktop ${viewport}: tabs and long names fit in all 8 languages`, async ({ page }) => {
    await page.setViewportSize({ width: 2700, height: 1600 });
    for (const locale of LANGS) {
      for (const id of ['quests-normal-names', 'quests-custom-long']) {
        const frame = await open(page, id, viewport, locale);
        await expect(page.locator('#viewport'), 'the catalog took the viewport').toHaveValue(viewport);
        for (const f of await measure(frame)) {
          expect(f.outside, `${locale} ${id}: ${f.text}`).toBe(false);
          expect(f.spread, `${locale} ${id}: ${f.text} stays on its line`).toBeLessThanOrEqual(1);
          expect(f.under, `${locale} ${id}: progress stays on the line`).toBe(false);
          // A name stays on one line above 700px: a long one shrinks to 12px and only then ends in the ellipsis (#1377; only phones wrap it).
          expect(f.lines, `${locale} ${id}: ${f.text}`).toBe(1);
          if (id === 'quests-normal-names') expect(f.clipped, `${locale}: ${f.text} is cut at ${f.font}px`).toBe(false);
          else if (f.clipped) expect(f.font, `${locale} ${id}: ${f.text} cut before it shrank`).toBe(12);
        }
        const tabs = await frame.locator('#m-quests-screen #goals-tabs [role=tab]').evaluateAll(els => els.map(el => {
          const range = document.createRange(); range.selectNodeContents(el);
          const row = el.closest('.tabrow')!.getBoundingClientRect(), card = el.closest('.cv')!.getBoundingClientRect(), box = el.getBoundingClientRect();
          return { text: el.textContent, fits: el.scrollWidth <= el.clientWidth && range.getBoundingClientRect().width <= box.width + 0.25, inside: box.left >= row.left - 0.5 && box.right <= row.right + 0.5 && row.left >= card.left && row.right <= card.right };
        }));
        expect(tabs, `${locale} ${id}`).toHaveLength(3);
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
