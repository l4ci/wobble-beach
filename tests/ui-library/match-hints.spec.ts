import { expect, test, type Page } from '@playwright/test';
import { LANGS } from '../../packages/shared/src/languages';
import { openVerifiedFrame } from './verified-frame';

// #3158: no help text of a match covers another one on a phone, in any language.
test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } });

const PHONES = [{ width: 320, height: 568 }, { width: 360, height: 740 }, { width: 390, height: 844 }, { width: 412, height: 915 }, { width: 568, height: 320 }, { width: 667, height: 375 }, { width: 844, height: 390 }, { width: 932, height: 430 }];
const HINTS = ['#hintL', '#hintR', '#hintP1', '#hintP2', '#rotate-hint', '#help'];

/** Visible hints, and each pair that overlaps or hint that leaves the screen. */
async function inspect(page: Page): Promise<{ shown: string[]; faults: string[] }> {
  return page.evaluate(selectors => {
    const boxes = selectors.flatMap(selector => {
      const el = document.querySelector(selector);
      return el?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ? [{ selector, box: el.getBoundingClientRect() }] : [];
    });
    const faults = boxes.filter(({ box }) => box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight)
      .map(({ selector, box }) => `${selector} leaves the screen (${Math.round(box.left)}..${Math.round(box.right)})`);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
      if (a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom) faults.push(`${a.selector} covers ${b.selector}`);
    }));
    return { shown: boxes.map(b => b.selector), faults };
  }, HINTS);
}

for (const locale of LANGS) {
  test(`${locale}: each step shows one hint, clear of the others and on the screen`, async ({ page }) => {
    for (const [state, shown] of [['pictures', ['#hintL', '#hintR']], ['turn-phone', ['#rotate-hint']], ['help-line', ['#help']]] as const) {
      await openVerifiedFrame(page, 'match-hints', state, 'noon', { locale });
      for (const size of PHONES) {
        await page.setViewportSize(size);
        expect(await inspect(page), `${state} ${size.width}x${size.height}`).toEqual({ shown, faults: [] });
      }
    }
  });

  test(`${locale}: the pictures of every control and touch layout stay apart`, async ({ page }) => {
    await openVerifiedFrame(page, 'match-hints', 'pictures', 'noon', { locale });
    const faults: string[] = [];
    for (const size of PHONES) {
      await page.setViewportSize(size);
      for (const control of ['touch', 'auto', 'gamepad', 'tilt', 'wasd', 'arrows', 'mouse']) for (const layout of ['', 'fixedctl', 'tj-stick', 'fixedctl tj-stick']) for (const held of ['', 'held']) {
        const classes = `${control} ${layout} ${held}`;
        await page.locator('#ctrlhint').evaluate(async (el, [device, extra]) => {
          const load = (path: string) => import(path);
          const [{ keyLegend }, { DEFAULT_BINDINGS }, { applyI18n }] = await Promise.all(['ui/screens/control-hint', 'config/bindings', 'ui/i18n-dom'].map(file => load(`/src/${file}.ts`)));
          const legend = keyLegend(device, DEFAULT_BINDINGS);
          el.querySelector('#hintL .kbonly')!.innerHTML = legend.left; el.querySelector('#hintR .kbonly')!.innerHTML = legend.right;
          applyI18n(el);
          const own = ({ touch: 'dev-touch', auto: '', gamepad: 'pad', tilt: 'tilt' } as Record<string, string>)[device] ?? 'dev-kb';
          el.setAttribute('class', `on ${own} ${extra}`);
        }, [control, `${layout} ${held}`] as const);
        const result = await inspect(page);
        expect(result.shown, classes).not.toContain('#help');
        faults.push(...result.faults.map(fault => `${size.width}x${size.height} ${classes}: ${fault}`));
      }
    }
    expect(faults).toEqual([]);
  });

  test(`${locale}: the legends of two people stay apart`, async ({ page }) => {
    await openVerifiedFrame(page, 'control-hint', 'two-mixed', 'noon', { locale });
    for (const size of PHONES) {
      await page.setViewportSize(size);
      const { shown, faults } = await inspect(page);
      expect(shown).toEqual(expect.arrayContaining(['#hintP1', '#hintP2']));
      expect(faults.filter(fault => fault.includes('#hintP')), `${size.width}x${size.height}`).toEqual([]);
    }
  });
}
