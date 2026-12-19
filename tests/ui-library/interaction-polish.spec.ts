import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '@playwright/test';
import { menuScale, expectPx } from './scale';

async function open(page: Page, id: string) {
  return navigateCase(page, id, { query: '&verify=off&view=whole' });
}

test.describe('interaction polish', () => {
  test.use({ hasTouch: true });

  test('small controls paint 32px high and the touch target covers the painted box (#1114, #2014)', async ({ page }) => {
    for (const [id, selector, size] of [['help-tip', '.helpbtn', 32], ['tournament-setup', '.chip.rm', null]] as const) {
      const frame = await open(page, id);
      const control = frame.locator(selector).first();
      await expect(control).toBeVisible();
      await frame.locator('body').evaluate(async () => {
        await document.fonts.ready;
        for (const animation of document.getAnimations()) animation.finish();
      });
      await control.scrollIntoViewIfNeeded();
      const measured = await control.evaluate(el => {
        const r = el.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
        const hits = (x: number, y: number) => { const hit = document.elementFromPoint(x, y); return hit === el || el.contains(hit); };
        let width = 0, height = 0;
        for (let offset = -200; offset < 200; offset++) {
          if (hits(cx + offset + .5, cy)) width++;
          if (hits(cx, cy + offset + .5)) height++;
        }
        return { width: r.width, height: r.height, hitWidth: width, hitHeight: height,
            paintedWidth: Math.ceil(r.right) - Math.floor(r.left), paintedHeight: Math.ceil(r.bottom) - Math.floor(r.top),
          };
      });
      console.log(`${selector}: ${JSON.stringify(measured)}`);
      if (size !== null) { expect(measured.width).toBe(size); expect(measured.height).toBe(size); }
      else expectPx(measured.height, 32, await menuScale(frame), 'chip height');   // measured at 1280x800: 38.390625 for 32 x 1.2 (0.01 px)
      // Rasterized bounds cover every intersected CSS pixel; compare the pixel-sampled hit count in the same space.
      // The existing 1px rounding allowance still applies. Since #2014 a coarse pointer extends the hit area with an invisible
      // pseudo-element, up to 44 px (tests/ui-library/touch-hit-areas.spec.ts checks reach and overlap); it never shrinks.
      const k = await menuScale(frame);
      for (const [hit, painted] of [[measured.hitWidth, measured.paintedWidth], [measured.hitHeight, measured.paintedHeight]]) {
        expect(hit).toBeGreaterThanOrEqual(painted - 1);
        // Above factor 1 the extender (its --hit-b border is 3 menu px) overshoots the border the browser snapped to whole window pixels:
        // measured 125 hits for 123 painted at 1280x800, 0.6 px a side, so one more pixel than the existing allowance.
        expect(hit).toBeLessThanOrEqual(Math.max(painted, 44 * k) + (k === 1 ? 1 : 2));
      }
      const before = await frame.locator(selector).count();
      const box = (await control.boundingBox())!;
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      if (id === 'help-tip') await expect(control).toHaveAttribute('aria-expanded', 'true');
      else await expect(frame.locator(selector)).toHaveCount(before - 1);
    }
  });

  test('compact controls: every control is 32px high and neighbours keep an 8px gap (#1114)', async ({ page }) => {
    const frame = await open(page, 'controls-compact');
    const rows = await frame.locator('#library-specimen').evaluate(root => [...root.querySelectorAll('[data-state]')].map(cell => {
      const controls = [...cell.querySelectorAll('.btn, .chip, .helpbtn, .pclose, .swt, input, select')];
      const tabrow = cell.querySelector('.tabrow');
      const boxes = [...controls, ...(tabrow ? [tabrow] : [])].map(el => { const r = el.getBoundingClientRect(); return { cls: el.className || `${el.tagName} ${(el as HTMLInputElement).type ?? ''}`, h: r.height, x: r.x, w: r.width, scrollW: (el as HTMLElement).scrollWidth, clientW: (el as HTMLElement).clientWidth }; });
      return { state: (cell as HTMLElement).dataset.state, boxes };
    }));
    for (const row of rows) {
      for (const box of row.boxes) expect(box.h, `${row.state} ${box.cls}`).toBe(32);
      const sorted = [...row.boxes].sort((a, b) => a.x - b.x);
      for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.x - (sorted[i - 1]!.x + sorted[i - 1]!.w), `${row.state} gap`).toBeGreaterThanOrEqual(7.5);
    }
    // The box is border + padding + widest label, nothing from the system theme. A native select adds an inner
    // start padding and an arrow area, and on macOS the start padding changes with the connected display.
    // Only the selects that size to their content; select-long and select-320 have a set width.
    const fits = await frame.locator('#library-specimen select:not([style*="width"])').evaluateAll(els => els.map(el => {
      const sel = el as HTMLSelectElement, cs = getComputedStyle(sel), probe = document.createElement('span');
      probe.style.cssText = `position:absolute;white-space:pre;font:${cs.font};letter-spacing:${cs.letterSpacing}`;
      document.body.append(probe);
      const label = Math.max(...[...sel.options].map(o => { probe.textContent = o.text; return probe.getBoundingClientRect().width; }));
      probe.remove();
      const edge = ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight'].reduce((s, p) => s + parseFloat(cs[p as 'paddingLeft']), 0);
      return { w: sel.getBoundingClientRect().width, expected: edge + label };
    }));
    expect(fits).toHaveLength(2);
    for (const f of fits) expect(Math.abs(f.w - f.expected), JSON.stringify(f)).toBeLessThanOrEqual(1);
    // Selects draw their own arrow: no system appearance, text never runs under the chevron.
    const selects = await frame.locator('#library-specimen select').evaluateAll(els => els.map(el => {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return { appearance: cs.getPropertyValue('appearance'), image: cs.backgroundImage.startsWith('url('), padRight: parseFloat(cs.paddingRight), font: parseFloat(cs.fontSize), h: r.height, w: r.width };
    }));
    expect(selects).toHaveLength(4);
    for (const sel of selects) {
      expect(sel.appearance).toBe('none');
      expect(sel.image).toBe(true);
      expect(sel.padRight).toBeGreaterThanOrEqual(32);
      expect(sel.font).toBeGreaterThanOrEqual(13);
      expect(sel.h).toBe(32);
    }
    expect(selects[3]!.w).toBeLessThanOrEqual(320);
    // The long German label wraps or stays inside its button, never past it.
    const long = rows.find(r => r.state === 'long-label')!.boxes[0]!;
    expect(long.scrollW).toBeLessThanOrEqual(long.clientW + 1);
  });

  test('changing balances, awards and settings readouts use tabular figures', async ({ page }) => {
    for (const [id, selector] of [['wardrobe-seasonal', '.ov-head .gold-chip b'], ['game-over-awards', '.award .plus, .award .lvnum, .award .awline'], ['foundation-range-number', 'input[type=number]']] as const) {
      const frame = await open(page, id);
      const values = frame.locator(selector);
      expect(await values.count()).toBeGreaterThan(0);
      for (const value of await values.all()) await expect(value).toHaveCSS('font-variant-numeric', 'tabular-nums');
    }
  });

  test('reduced motion stops logo loops and interactive transitions', async ({ page }) => {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await page.emulateMedia({ reducedMotion });
      let frame = await open(page, 'home-profile');
      for (const selector of ['.logo .L', '.logo-ball', '.logo-ball .core']) {
        const names = await frame.locator(selector).evaluateAll(els => els.map(el => getComputedStyle(el).animationName));
        expect(names.length).toBeGreaterThan(0);
        expect(names.every(name => name === 'none')).toBe(reducedMotion === 'reduce');
      }
      for (const selector of ['.home-go', '.home-nav-side > button', '.home-quick button', '.home-icon']) {
        const times = await frame.locator(selector).evaluateAll(els => els.map(el => getComputedStyle(el).transitionDuration));
        expect(times.length).toBeGreaterThan(0);
        expect(times.every(time => time === '0s')).toBe(reducedMotion === 'reduce');
      }
      frame = await open(page, 'foundation-motion');
      const slot = frame.locator('.reaction-slot').first();
      if (reducedMotion === 'reduce') await expect(slot).toHaveCSS('transition-duration', '0s');
      else await expect(slot).not.toHaveCSS('transition-duration', '0s');
    }
  });

  test('reduced motion leaves no infinite animation running on home; the Play icon bobs otherwise (#2017)', async ({ page }) => {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await page.emulateMedia({ reducedMotion });
      const frame = await open(page, 'home-profile');
      await expect(frame.locator('.home-go .go-icon')).toBeVisible();
      const loops = await frame.locator('body').evaluate(() => document.getAnimations()
        .filter(a => a.playState === 'running' && a.effect?.getComputedTiming().iterations === Infinity)
        .map(a => `${(a.effect as KeyframeEffect).target?.getAttribute('class') ?? '?'}:${(a as CSSAnimation).animationName}`));
      if (reducedMotion === 'reduce') expect(loops).toEqual([]);
      else expect(loops.some(loop => loop.includes('go-icon') && loop.endsWith(':go-bob'))).toBe(true);
    }
  });

  test('cartoon surfaces retain their active fill and the search indicator buttons sink on press', async ({ page }) => {
    let frame = await open(page, 'chips-basic');
    const chip = frame.locator('.chip:not(.on):not(:disabled)').first();
    await chip.hover();
    await page.mouse.down();
    await expect(chip).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await page.mouse.up();

    frame = await open(page, 'tilt-hud');
    const overlay = frame.locator('#tiltperm');
    await overlay.hover(); await page.mouse.down();
    await expect(overlay).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.25)');
    await page.mouse.up();

    // #1719: the X and Play sit flat inside the pill; a press moves them 2px down and keeps their fill.
    frame = await open(page, 'online-quick-bar');
    const cancel = frame.locator('#oq-cancel');
    await cancel.hover(); await page.mouse.down();
    await expect(cancel).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 2)');
    // This describe uses touch capability: the mouse-only hover tint must stay absent (#1895).
    await expect(cancel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await page.mouse.up();
  });

  test('wardrobe showcase keeps keyboard focus on rebuilt chips and selected tiles', async ({ page }) => {
    const frame = await open(page, 'wardrobe-seasonal');
    const chip = frame.locator('#inv-cats [data-chip="seasons"]');
    await chip.focus(); await page.keyboard.press('Enter');
    await expect(chip).toHaveAttribute('aria-selected', 'true');
    await expect(chip).toBeFocused();
    const tile = frame.locator('#inv-grid .inv-main[data-part="ball:present"]');
    await tile.focus(); await page.keyboard.press('Enter');
    await expect(frame.locator('#inv-foot')).toBeVisible();
    await expect(frame.locator('#inv-buy')).toBeEnabled();
    await expect(frame.locator('#inv-foot .item-foot-name')).toContainText('Geschenk');
    await expect(tile).toBeFocused();
  });
});

