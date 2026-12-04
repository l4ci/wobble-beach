import { expect, test } from '@playwright/test';
import { INTERACTION_CONTROLS } from '../../tools/ui-library/cases/interaction.decl';

const atoms = INTERACTION_CONTROLS.filter(([name]) => ['button', 'chip', 'tab', 'dropdown', 'help'].includes(name));

for (const [name, , selector] of atoms) {
  test(`#1942 ${name}: interaction states render alone on white sheets side by side`, async ({ page }) => {
    await page.goto(`/tools/ui-library/index.html?case=interaction-${name}`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    await expect(page.locator('#expectations li[data-status="pass"]')).toHaveCount(3);
    await expect(page.locator('#preview iframe')).toHaveCount(3);
    const tops: number[] = [];
    for (const state of ['rest', 'hover', 'pressed']) {
      const cell = page.locator(`#preview figure[data-state="${state}"]`);
      await expect(cell.locator('figcaption')).toHaveText(state);
      await expect(cell.locator('iframe')).toHaveAttribute('src', /sheet=white/);
      await expect(cell.locator('iframe')).toHaveAttribute('width', '360');
      tops.push((await cell.boundingBox())!.y);
      const frame = cell.frameLocator('iframe');
      await expect(frame.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(frame.locator('#m-title')).toBeHidden();
      await expect(frame.locator('#cardwrap')).toHaveCSS('border-top-width', '0px');
      const painted = await frame.locator('#c').evaluate((canvas: HTMLCanvasElement) =>
        canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some(byte => byte !== 0));
      expect(painted, `${state}: no scene is painted`).toBe(false);
      const visible = await frame.locator(selector).evaluateAll(elements => elements.filter(element => element.checkVisibility()).length);
      expect(visible, `${state}: only the inspected control is shown`).toBe(1);
      if (name === 'help') {
        if (state === 'rest') await expect(frame.locator('[role="tooltip"]')).toBeHidden();
        else await expect(frame.locator('[role="tooltip"]')).toBeVisible();
      }
    }
    expect(new Set(tops).size, 'the three state sheets share a row').toBe(1);
  });
}
