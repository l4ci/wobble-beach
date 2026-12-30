import { expect, type Page } from '@playwright/test';

export const phase = (page: Page) => page.evaluate(() => window.__wbDebug!.session().match.phase);

/** Wins the running match: the player's side holds 14 points and the ball lands on the bot's side until the result shows. */
export async function winMatch(page: Page): Promise<void> {
  await expect.poll(() => phase(page), { timeout: 15_000 }).toBe('play');
  await expect.poll(async () => {
    await page.evaluate(() => {
      const m = window.__wbDebug!.session().match;
      if (m.phase !== 'play') return;
      m.score = [14, 0];
      Object.assign(m.ball, { x: 760, y: 480, vx: 0, vy: 5, grounded: false });
    });
    return page.locator('#gameover').evaluate(e => (e as HTMLElement).hidden);
  }, { timeout: 30_000, intervals: [200] }).toBe(false);
}
