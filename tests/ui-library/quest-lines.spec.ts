import { expect, test, type Page } from '@playwright/test';
import { BALL_ITEMS } from '../../src/data/balls';
import { COLOR_NAMES, colorLabel } from '../../src/data/colors';
import { ITEMS } from '../../src/data/items';
import { LANGS, loadLang, setLang, t, type Lang } from '../../src/i18n';
import { botDifficultyName } from '../../src/profile/bot-label';
import { QUEST_CATALOGUE } from '../../src/profile/quest-catalogue';
import { itemLabel } from '../../src/ui/item-label';
import { questGoalKey } from '../../src/ui/text-keys';

// Kept apart from quests.spec.ts: this file measures the layout of the library cases at phone and desktop width, quests.spec.ts drives the quest behaviour.
// #1128: desktop shows each quest on one 36px line; at 700px and below the progress moves under the name.
async function open(page: Page, id: string, viewport: string, locale?: Lang) {
  await page.goto(`/tools/ui-library/index.html?case=${id}&verify=on&viewport=${viewport}${locale ? `&locale=${locale}` : ''}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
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
  test(`desktop: every quest is one 36px line: ${id}`, async ({ page }) => {
    const facts = await measure(await open(page, id, '1280x800'));
    expect(facts.length).toBeGreaterThan(0);
    for (const f of facts) {
      expect(f.line, f.text).toBe(36);
      // Sub-pixel layout can move a centre by up to 1px; more means a part has left the line.
      expect(f.spread).toBeLessThanOrEqual(1);
      expect(f.under, 'progress stays on the line').toBe(false);
      expect(f.outside).toBe(false);
      expect(f.hidden).toBe('true');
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
    expect(facts.map(f => f.text)).toEqual(['Punkte erzielen', 'Mit Taucherbrille mit Schnorchel (Rot) spielen', 'Schmetterbälle schlagen']);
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
    D04: [0, 1, 2].map(botDifficultyName), D05: COLOR_NAMES.map(colorLabel), D06: ITEMS.map(i => itemLabel(i.id)), D07: BALL_ITEMS.map(b => itemLabel(b.id)),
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
