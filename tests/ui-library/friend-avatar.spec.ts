import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

/**
 * #2493: the small wobble of a friend row stays inside its round frame (`.fr-avatar`), at the frame's size. base.css fixes every
 * canvas over the screen (the court), so a row canvas that does not reset it covers the screen instead.
 */
const LAYOUTS = [{ name: 'phone', width: 360, height: 740 }, { name: 'desktop', width: 1280, height: 800 }] as const;
// The fixture rows with a published look: Ada and Malik on the Friends tab; Bo and Kenji received, Lea sent on the Requests tab;
// Ada, Malik (unplayed friend), Malik and Ada with a status dot (#2327) and Bo (request) in the player-row atom, which draws all its states in one frame.
const STATES = [{ id: 'friends', state: 'friends-list', looks: 2 }, { id: 'friends', state: 'requests', looks: 3 }, { id: 'player-row', state: 'friend', looks: 5 }] as const;

/** Each drawn canvas against the inner box (inside the border) of its frame, in CSS pixels. */
async function lookBoxes(page: Page, looks: number): Promise<{ canvas: number[]; frame: number[] }[]> {
  // The boxes are read after the look parts have loaded and every wobble is drawn.
  await expect(page.locator('.fr-avatar canvas.fr-look[data-ready]')).toHaveCount(looks);
  return page.locator('.fr-avatar canvas.fr-look').evaluateAll(canvases => canvases.map(canvas => {
    const c = canvas.getBoundingClientRect(), frame = canvas.parentElement!, f = frame.getBoundingClientRect(), s = getComputedStyle(frame);
    const bl = parseFloat(s.borderLeftWidth), bt = parseFloat(s.borderTopWidth), br = parseFloat(s.borderRightWidth), bb = parseFloat(s.borderBottomWidth);
    return { canvas: [c.left, c.top, c.right, c.bottom], frame: [f.left + bl, f.top + bt, f.right - br, f.bottom - bb] };
  }));
}

for (const layout of LAYOUTS) {
  for (const { id, state, looks } of STATES) {
    test(`2493 friend row wobble fills its round frame (${id} ${state}, ${layout.name})`, async ({ page }) => {
      await page.setViewportSize({ width: layout.width, height: layout.height });
      await openVerifiedFrame(page, id, state);
      const boxes = await lookBoxes(page, looks);
      for (const [i, { canvas, frame }] of boxes.entries()) {
        canvas.forEach((edge, k) => expect(edge, `look ${i + 1}: canvas edge ${k} on the frame edge`).toBeCloseTo(frame[k]!, 0));
      }
    });
  }
}
