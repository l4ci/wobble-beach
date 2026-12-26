import type {} from '../../tools/ui-library/match-viewers-fixture';
import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

test('spectators for the players: every declared state is executable', async ({ page }) => {
  for (const state of ['one', 'some', 'full', 'none']) await openVerifiedFrame(page, 'match-viewers', state);
});

const SIZES = [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [568, 320], [667, 375], [844, 390], [768, 1024], [1024, 768], [1280, 800], [1920, 1080]] as const;
// #2895 slice 3: the eye covers neither the score, the names nor a control, and nothing else moves when it comes.
for (const [width, height] of SIZES) for (const gear of [false, true]) {
  test(`spectators for the players: clear of score and controls at ${width}x${height}${gear ? ' with the gear' : ''}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'match-viewers', 'none');
    await page.evaluate(on => new Promise(done => { window.__matchViewersFixture!.gear(on); requestAnimationFrame(() => requestAnimationFrame(done)); }), gear);
    const seen = (viewers: number) => page.evaluate(n => {
      const box = (e: Element) => { const { left, right, top, bottom } = e.getBoundingClientRect(); return { left, right, top, bottom }; };
      window.__matchViewersFixture!.set(n);
      const eye = document.querySelector('#match-viewers .live-count')!, inside = eye.querySelector('b')!;
      return {
        eye: box(eye), number: box(inside), score: window.__matchViewersFixture!.score(),
        others: [...document.querySelectorAll('#app-controls button, #c, #link-status')].map(e => [e.id, box(e)]),
        tap: document.elementFromPoint((box(eye).left + box(eye).right) / 2, (box(eye).top + box(eye).bottom) / 2)?.id,
      };
    }, viewers);
    const none = await seen(0), shown = await Promise.all([1, 12, 100].map(seen));
    for (const at of shown) {
      expect(at.others, 'nothing else moves').toEqual(none.others);
      expect(at.score).toEqual(none.score);
      expect([at.eye.top, Math.round(at.eye.right)], 'one place for every number').toEqual([shown[0]!.eye.top, Math.round(shown[0]!.eye.right)]);
      expect(at.tap, 'a tap goes to the court').toBe('c');
      expect(at.eye.left).toBeGreaterThanOrEqual(0); expect(at.eye.right).toBeLessThanOrEqual(width - 12 + 0.5);
      expect(at.number.left).toBeGreaterThan(at.eye.left); expect(at.number.right).toBeLessThan(at.eye.right);
      const apart = (b: { left: number; right: number; top: number; bottom: number }) => at.eye.right <= b.left || at.eye.left >= b.right || at.eye.bottom + 4 <= b.top || at.eye.top >= b.bottom;
      for (const row of at.score) expect(apart(row), 'clear of the score').toBe(true);
      const controls = at.others.filter(([id]) => id !== 'c').map(([, b]) => b as typeof at.eye).filter(b => b.right > b.left);
      expect(controls.length).toBeGreaterThan(0);
      for (const b of controls) expect(apart(b), 'clear of the controls').toBe(true);
    }
    if (!gear && width >= 390) expect(shown[0]!.eye.top, 'beside the menu button, as in the approved picture').toBe(12);
    await seen(12);
    await page.screenshot({ path: info.outputPath(`match-viewers-${width}${gear ? '-gear' : ''}.png`) });
  });
}
