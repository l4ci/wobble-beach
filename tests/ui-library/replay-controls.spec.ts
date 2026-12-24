import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { checkReplayControlCenter } from '../support/replay-control-centers';

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`replay visibility icons are centered at ${viewport.width}x${viewport.height}`, async ({ page }, info) => {
    await page.setViewportSize(viewport);
    await openVerifiedFrame(page, 'replay-viewer', 'controls-shown');
    await checkReplayControlCenter(page.locator('#replay-hide'), info, 'shown');
    await page.locator('#replay-hide').click();
    await checkReplayControlCenter(page.locator('#replay-show'), info, 'hidden');
  });

  test(`hidden replay overlay area at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openVerifiedFrame(page, 'replay-viewer', 'paused');
    const bar = page.locator('#m-replay-viewer .control-bar');
    await page.keyboard.press('h');
    const measure = await page.locator('#m-replay-viewer').evaluate(host => {
      const area = (el: Element | null): number => {
        if (!el || el.closest('[hidden]')) return 0;
        const r = el.getBoundingClientRect(); return r.width * r.height;
      };
      const barArea = area(host.querySelector('.control-bar'));
      const showArea = area(host.querySelector('#replay-show'));
      return { barArea, showArea, total: barArea + showArea, viewport: innerWidth * innerHeight,
        visibleControls: [...host.querySelectorAll('button, [role="slider"]')].filter(el => area(el) > 0).length,
        background: getComputedStyle(host).backgroundColor, shadow: getComputedStyle(host).boxShadow };
    });
    await writeFile(test.info().outputPath('overlay-area.json'), JSON.stringify(measure));
    console.log(`replay overlay ${viewport.width}x${viewport.height}: ${JSON.stringify(measure)}`);
    await expect(bar).toBeHidden();
    expect(measure.barArea).toBe(0);
    expect(measure.total).toBe(measure.showArea);
    expect(measure.visibleControls).toBe(1);
    expect(measure.showArea / measure.viewport).toBeLessThan(.03);
    expect(measure.background).toBe('rgba(0, 0, 0, 0)'); expect(measure.shadow).toBe('none');
    await expect(page.locator('#replay-show')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(bar).toBeVisible();
    await expect(page.locator('#replay-hide')).toBeFocused();
  });
}

test('shown and hidden replay states verify directly in the library', async ({ page }) => {
  for (const state of ['controls-shown', 'controls-hidden']) await openVerifiedFrame(page, 'replay-viewer', state);
});

test('show and hide controls have accessible names in all eight languages', async ({ page }) => {
  const names = {
    de: ['Steuerung zeigen', 'Steuerung ausblenden'], en: ['Show controls', 'Hide controls'],
    da: ['Vis betjening', 'Skjul betjening'], es: ['Mostrar controles', 'Ocultar controles'],
    fr: ['Afficher les commandes', 'Masquer les commandes'], it: ['Mostra comandi', 'Nascondi comandi'],
    pl: ['Pokaż sterowanie', 'Ukryj sterowanie'], tr: ['Kontrolleri göster', 'Kontrolleri gizle'],
  };
  let named = 0;
  for (const [locale, [show, hide]] of Object.entries(names)) {
    await openVerifiedFrame(page, 'replay-viewer', 'paused', 'noon', { locale });
    await expect(page.locator('#replay-hide')).toHaveAccessibleName(hide);
    await page.locator('#replay-hide').click();
    await expect(page.locator('#replay-show')).toHaveAccessibleName(show);
    await expect(page.locator('#replay-show')).toHaveAttribute('title', `${show} (H)`);
    named++;
  }
  await writeFile(test.info().outputPath('locale-names.json'), JSON.stringify({ named, total: 8 }));
  console.log(`localized replay show names: ${named}/8`);
});

for (const [width, height, rows] of [[1280, 800, 1], [844, 390, 1], [390, 844, 2], [360, 740, 2], [320, 640, 2]] as const) {
  test(`replay bar at ${width}x${height}: rows, control sizes and a steady timeline`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'replay-viewer', 'paused');
    const measure = () => page.locator('#m-replay-viewer').evaluate(host => {
      const box = (id: string) => { const el = host.querySelector<HTMLElement>(`#${id}`)!; return { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight }; };
      return { back: box('replay-backward'), toggle: box('replay-toggle'), forward: box('replay-forward'), hide: box('replay-hide'), timeline: box('replay-timeline') };
    });
    const paused = await measure();
    // CSS px before the menu factor: the sizes the buttons and the timeline had in the former panel.
    for (const button of [paused.back, paused.toggle, paused.forward, paused.hide]) expect(button.height).toBe(32);
    expect(paused.timeline.height).toBe(44);
    const middle = (box: { top: number; height: number }) => box.top + box.height / 2;
    if (rows === 1) expect(Math.abs(middle(paused.timeline) - middle(paused.toggle))).toBeLessThanOrEqual(1);
    else expect(paused.timeline.top).toBeGreaterThanOrEqual(paused.toggle.top + paused.toggle.height);
    // The close X and its 44 px touch area (6 px around the X) stay clear of the hide button.
    const x = (await page.locator('#replay-close').boundingBox())!, hide = (await page.locator('#replay-hide').boundingBox())!;
    expect(x.x - 6).toBeGreaterThanOrEqual(hide.x + hide.width);
    await page.locator('#replay-toggle').click();
    expect((await measure()).timeline).toEqual(paused.timeline);
  });
}

test('the play and pause labels fit their button in all eight languages', async ({ page }) => {
  for (const locale of ['de', 'en', 'da', 'es', 'fr', 'it', 'pl', 'tr']) {
    await page.setViewportSize({ width: 844, height: 390 });
    await openVerifiedFrame(page, 'replay-viewer', 'paused', 'noon', { locale });
    for (const [width, height] of [[844, 390], [390, 844], [381, 740], [375, 667], [360, 740], [320, 640]]) {
      await page.setViewportSize({ width, height });
      for (let i = 0; i < 2; i++) {
        const [content, room] = await page.locator('#replay-toggle').evaluate(el => [el.scrollWidth, el.clientWidth]);
        expect(content, `${locale} ${width}x${height}`).toBeLessThanOrEqual(room);
        await page.locator('#replay-toggle').click();
      }
    }
  }
});
