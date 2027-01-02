import { openCase as navigateCase } from './open-case';
import { LANGS } from '../../src/i18n/registry';
import { expect, test, type Locator, type Page } from '../support/test';
import { collectPageErrors } from '../support/page-errors';

/** The ids of the other controls that a control's box touches. The figure's button (#3262) is as large as the figure and lies behind: only its
    pencil must stay free. */
const covered = (el: Locator): Promise<string[]> => el.evaluate(node => {
  const b = node.getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>('button, a, [tabindex="0"]')].filter(c => c !== node && c.offsetParent !== null && !c.closest('[hidden]')).filter(c => {
    const pencil = c.id === 'm-figure' && c.querySelector('span')?.getBoundingClientRect();
    if (pencil) return !c.contains(document.elementFromPoint(pencil.left + pencil.width / 2, pencil.top + pencil.height / 2));
    const r = c.getBoundingClientRect();
    return r.width > 0 && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom;
  }).map(c => c.id || c.className);
});
/** True when the text is wider than its own box. Not scrollWidth: the drawn ends of the ribbon count in it. */
const cut = (el: Locator): Promise<boolean> => el.evaluate(node => {
  const range = document.createRange(); range.selectNodeContents(node);
  const text = range.getBoundingClientRect(), box = node.getBoundingClientRect();
  return text.left < box.left - 0.5 || text.right > box.right + 0.5;
});

/** The home and play screens enter with the `.fly` slide (translateX up to 60 px, 0.58 s). Under load a box read lands mid-slide (#1809). */
async function settledBox(el: Locator): Promise<{ x: number; width: number }> {
  return el.evaluate(async node => {
    const running: Animation[] = [];
    for (let n: Element | null = node; n; n = n.parentElement) running.push(...n.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)));
    await Promise.all(running.map(a => a.finished.catch(() => undefined)));
    const r = node.getBoundingClientRect();
    return { x: r.x, width: r.width };
  });
}

/** Title, ribbon word, gold tile and the short time 12 hours before the end, per language. */
const weekendTranslations = [
  ['de', 'Wochenendbonus', 'Wochenende', '×2 Gold', '12h 0m'],
  ['en', 'Weekend Bonus', 'Weekend', '×2 Gold', '12h 0m'],
  ['es', 'Bono de fin de semana', 'Fin de semana', '×2 oro', '12h 0m'],
  ['it', 'Bonus del fine settimana', 'Weekend', '×2 oro', '12h 0m'],
  ['pl', 'Bonus weekendowy', 'Weekend', '×2 złoto', '12h 0m'],
  ['fr', 'Bonus du week-end', 'Week-end', '×2 or', '12h 0min'],
  ['tr', 'Hafta sonu bonusu', 'Hafta sonu', '×2 altın', '12sa 0dk'],
  ['da', 'Weekendbonus', 'Weekend', '×2 guld', '12t 0m'],
] as const;

type Frame = ReturnType<Page['frameLocator']>;
const advance = (frame: Frame, ms: number) => frame.locator('body').evaluate((_, step) => (window as unknown as { __weekendBonusFixture: { advance(ms: number): void } }).__weekendBonusFixture.advance(step), ms);

for (const [locale, title, ribbon, gold, time] of weekendTranslations) {
  test(`Weekend Bonus translations in ${locale}`, async ({ page }) => {
    for (const id of ['home-active', 'summary-with']) {
      // The narrowest phone: the long words must fit there (#2992 AC-2).
      await navigateCase(page, `weekend-bonus-${id}`, { query: `&locale=${locale}&viewport=320x568` });
      await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
      const frame = page.frameLocator('iframe[title="Production UI preview"]');
      if (id === 'summary-with') {
        await expect(frame.locator('.awline.weekend b')).toHaveText(title);
        continue;
      }
      const medal = frame.locator('.weekend-bonus');
      await expect(medal.locator('.wk-x2')).toHaveText('×2');
      const box = await settledBox(medal);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(box.width).toBeGreaterThanOrEqual(44);
      await expect.poll(() => covered(medal)).toEqual([]);
      {
        const word = medal.locator('.wk-ribbon');
        await expect(word).toHaveText(ribbon);
        await expect.poll(() => cut(word), 'the ribbon holds its word').toBe(false);
        // An end stands 11 px out of the ribbon, less where the medal is drawn smaller beside a wide wobble (#3308).
        const ends = await word.evaluate(el => { const r = el.getBoundingClientRect(), out = 11 * r.width / (el as HTMLElement).offsetWidth; return [r.left - out, innerWidth - r.right - out]; });
        expect(Math.min(...ends), 'both ribbon ends are on the screen').toBeGreaterThanOrEqual(0);
      }
      await medal.click();
      const pop = frame.locator('.weekend-pop');
      await expect(pop.locator('h1')).toHaveText(title);
      await expect.poll(() => cut(pop.locator('h1')), 'the title is whole').toBe(false);
      await expect(pop.locator('[data-weekend-xp]')).toHaveText('×2 XP');
      await expect(pop.locator('[data-weekend-gold]')).toHaveText(gold);
      await expect(pop.locator('[data-weekend-countdown]')).toHaveText(time);
      await pop.screenshot({ path: test.info().outputPath(`${id}-${locale}.png`) });
    }
  });
}

// #2989 AC-2: the event strip keeps its name and the short time on one line each on the narrowest phone.
for (const locale of LANGS) {
  test(`home event strip: name and short time are whole at 320x568 (${locale})`, async ({ page }) => {
    await navigateCase(page, 'home-event', { query: `&locale=${locale}&viewport=320x568&verify=off` });
    const chip = page.frameLocator('iframe[title="Production UI preview"]').locator('#m-event');
    await expect(chip.locator('.time-left svg')).toBeVisible();
    // Every event name of the language with the longest times.
    const facts = await chip.evaluate(async el => {
      const [{ EVENT_PRESETS_V3 }, { t }, { eventTimeLeft }] = await Promise.all(['/packages/shared/src/protocol/index.ts', '/src/i18n/index.ts', '/src/ui/components/weekly-event-entry.ts'].map(path => import(path)));
      const name = el.querySelector<HTMLElement>('#m-event-name')!, time = el.querySelector<HTMLElement>('#m-event-time')!, line = time.closest('small')!;
      const cutNames = (EVENT_PRESETS_V3 as { nameKey: string }[]).map(p => { name.textContent = t(p.nameKey); return name.scrollWidth > name.clientWidth ? name.textContent : null; }).filter(Boolean);
      const cutTimes = [6 * 1440 + 23 * 60, 23 * 60 + 59, 59].map(minutes => { time.textContent = eventTimeLeft(minutes * 60000, 0); return line.scrollWidth > line.clientWidth || line.getClientRects().length > 1 ? time.textContent : null; }).filter(Boolean);
      return { cutNames, cutTimes };
    });
    expect(facts).toEqual({ cutNames: [], cutTimes: [] });
  });
}

{
  const screen = 'home';
  for (const state of ['active', 'inactive', 'purist']) {
    test(`Weekend Bonus ${screen} ${state}`, async ({ page }) => {
      const errors = collectPageErrors(page);
      await navigateCase(page, `weekend-bonus-${screen}-${state}`, { query: '&locale=en&viewport=390x844&verify=off' });
      const frame = page.frameLocator('iframe[title="Production UI preview"]');
      const badge = frame.locator('.weekend-bonus');
      if (state !== 'active') {
        await expect(badge).toHaveCount(0);
        if (state === 'inactive') {
          // Leave Monday's screen open through Saturday without a navigation/render call.
          await advance(frame, 5 * 24 * 60 * 60 * 1000);
          await expect(badge.locator('.wk-x2')).toHaveText('×2');
        }
        return;
      }
      await expect(badge.locator('.wk-x2')).toHaveText('×2');
      await expect(badge.locator('.wk-pair svg')).toHaveCount(2);
      await expect(badge.locator('.wk-ribbon')).toBeVisible();
      await expect(badge).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(badge).toHaveAccessibleName('Show the Weekend Bonus details');
      const size = await badge.evaluate(el => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]);
      expect(size).toEqual([100, 108]);
      await expect.poll(() => covered(badge), 'the medal covers no other control, once the event strip has moved in').toEqual([]);
      await frame.locator('#menu').screenshot({ path: test.info().outputPath(`weekend-${screen}.png`) });
      const pop = frame.locator('.weekend-pop');
      await expect(pop).toBeHidden();
      // AC-2/AC-3: a click opens the popup with the details; each dismiss path closes it and returns the focus.
      await badge.click();
      await expect(pop).toBeVisible();
      await expect(badge).toHaveAttribute('aria-expanded', 'true');
      await expect(pop.locator('h1')).toHaveText('Weekend Bonus');
      await expect(pop.locator('[data-weekend-gold]')).toHaveText('×2 Gold');
      await expect(pop.locator('[data-weekend-rule]')).toHaveText('Every match, Saturday and Sunday (UTC).');
      await expect(pop.locator('.time-left svg + [data-weekend-countdown]')).toHaveText('12h 0m');
      await frame.locator('#menu').screenshot({ path: test.info().outputPath(`weekend-${screen}-popup.png`) });
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
      await expect(badge).toBeFocused();
      await expect(badge).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('Enter');
      await expect(pop).toBeVisible();
      await pop.locator('.pclose').click();
      await expect(pop).toBeHidden();
      await expect(badge).toBeFocused();
      await page.keyboard.press(' ');
      await expect(pop).toBeVisible();
      await pop.click({ position: { x: 4, y: 4 } });
      await expect(pop).toBeHidden();
      await expect(badge).toBeFocused();
      // The countdown runs while the popup is open.
      await badge.click();
      await advance(frame, 60 * 60 * 1000);
      await expect(pop.locator('[data-weekend-countdown]')).toHaveText('11h 0m');
      // AC-4: the bonus ends with the popup open: badge and popup go, nothing breaks.
      await advance(frame, 11 * 60 * 60 * 1000);
      await expect(badge).toHaveCount(0);
      await expect(frame.locator('.weekend-pop')).toHaveCount(0);
      await expect(frame.locator('#menu [inert]')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }
}
for (const state of ['with', 'without', 'purist']) {
  test(`Weekend Bonus summary ${state}`, async ({ page }) => {
    await navigateCase(page, `weekend-bonus-summary-${state}`, { query: '&locale=en&viewport=390x844&verify=off' });
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await expect(frame.locator('#gameover')).toBeVisible();
    if (state !== 'with') { await expect(frame.locator('.awline.weekend')).toHaveCount(0); return; }
    await expect(frame.locator('.awline.weekend')).toHaveText('Weekend Bonus+100 XP · +20 gold');
    await expect(frame.locator('.awtotals')).toHaveText('+200 XP+40 gold');
    await frame.locator('#gameover').screenshot({ path: test.info().outputPath('weekend-summary.png') });
    const bonus = await frame.locator('.awline.weekend').boundingBox();
    const totals = await frame.locator('.awtotals').boundingBox();
    expect(bonus!.y + bonus!.height).toBeLessThanOrEqual(totals!.y);
  });
}

// #2992 AC-3 and AC-6: the atom and the open popup with and without reduced motion.
test('Weekend medal: the shine runs in every form and stops with reduced motion', async ({ page }) => {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion });
    for (const state of ['home', 'play', 'reduced-motion']) {
      await page.goto(`/tools/ui-library/frame.html?case=weekend-medal&state=${state}&locale=en`);
      const medal = page.locator('#weekend-medal .weekend-bonus');
      await expect(medal).toBeVisible();
      const shines = await medal.evaluate(el => el.getAnimations({ subtree: true }).map(a => (a as CSSAnimation).animationName));
      expect(shines, `${state}, ${reducedMotion}`).toEqual(reducedMotion === 'reduce' ? [] : ['wk-shine']);
      await medal.click();
      await expect(page.locator('#weekend-medal .weekend-pop [data-weekend-countdown]')).toHaveText('12h 0m');
    }
  }
});

test('Weekend Bonus canonical catalog cases verify all states', async ({ page }) => {
  for (const id of ['home-active', 'home-open', 'home-inactive', 'home-purist', 'summary-with', 'summary-without', 'summary-purist'].map(id => `weekend-bonus-${id}`).concat('weekend-medal', 'time-left')) {
    await navigateCase(page, id);
    await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
    await expect(page.locator('#diagnostics')).toHaveText('');
  }
});
