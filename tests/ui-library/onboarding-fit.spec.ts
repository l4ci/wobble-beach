import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

for (const size of [{ width: 844, height: 390 }, { width: 740, height: 360 }]) {
  test(`onboarding start buttons fit without scrolling at ${size.width}x${size.height} (#2015)`, async ({ page }) => {
    await page.setViewportSize(size);
    await openVerifiedFrame(page, 'onboarding', 'start');
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    const metrics = await page.locator('#m-onboard').evaluate(card => {
      const clip = card.getBoundingClientRect();
      return {
        scrollTop: card.scrollTop, clientHeight: card.clientHeight, scrollHeight: card.scrollHeight,
        clipTop: clip.top, clipBottom: clip.bottom,
        buttons: ['ob-new', 'ob-login'].map(id => {
          const box = document.getElementById(id)!.getBoundingClientRect();
          return { id, top: box.top, bottom: box.bottom, left: box.left, right: box.right };
        }),
      };
    });
    console.log(`START-FIT ${size.width}x${size.height} ${JSON.stringify(metrics)}`);
    await expect(page.locator('#m-onboard')).toHaveAccessibleName('Wobble Beach');
    await expect(page.getByRole('heading', { name: 'Wobble Beach', level: 1 })).toHaveCount(1);
    expect(metrics.scrollTop).toBe(0);
    for (const button of metrics.buttons) {
      expect.soft(button.top, `${button.id} top`).toBeGreaterThanOrEqual(Math.max(0, metrics.clipTop));
      expect.soft(button.bottom, `${button.id} bottom`).toBeLessThanOrEqual(Math.min(size.height, metrics.clipBottom));
      expect.soft(button.left).toBeGreaterThanOrEqual(0);
      expect.soft(button.right).toBeLessThanOrEqual(size.width);
    }
  });
}
