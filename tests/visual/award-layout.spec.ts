import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { PRESETS } from './presets';
import { SCENARIOS, finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

// Portrait phone, and phone landscape (#1578 AC-4): the low height must keep the footer buttons clear of the cards.
for (const [W, H] of [[390, 664], [844, 390]] as const) for (const profiles of [1, 2]) for (const lang of ['de', 'en'] as const) {
  test(`result board holds stats, cards and buttons (${profiles} profiles, ${lang}${W > H ? `, landscape ${W}x${H}` : ''}) @mobile`, async ({ page }, info) => {
    await page.setViewportSize({ width: W, height: H });
    const scenario = SCENARIOS.find(s => s.name === (profiles === 2 ? 'game-over-mobile-2p' : 'game-over-mobile'))!;
    const preset = { ...PRESETS[scenario.preset] };
    preset['bv.settings'] = JSON.stringify({ ...JSON.parse(preset['bv.settings']), lang });
    await page.addInitScript(preset => { Object.assign(window, { __preset: preset }); }, preset);
    await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
    await page.goto('/dist/index.html?wbdebug=1');
    await waitForBuildBoot(page, info.timeout);
    await page.evaluate(() => { window.__wbDebug!.pinDaytime('noon'); window.__wbDebug!.pinSeason(null); window.__tick(5); });
    await scenario.run(page);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(['500 16px Fredoka', '600 16px Fredoka', '700 16px Fredoka', '64px "Luckiest Guy"'].map(f => document.fonts.load(f)));
    });
    await finishAnimations(page);
    // #1204 T6: the result is a board over the court. The court's painted stats lie under it, so the board repeats them
    // in one line; cards and buttons stay inside the board, the buttons in its footer below the cards.
    const box = await page.evaluate(() => {
      const rect = (el: Element) => el.getBoundingClientRect();
      const board = document.querySelector('#gameover .board')!, body = document.querySelector('#gameover .board-body')!;
      const cards = [...document.querySelectorAll('#gameover .award')].map(rect);
      const buttons = [...document.querySelectorAll<HTMLButtonElement>('#gameover .board-foot button')].map(el => {
        const r = rect(el), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { top: r.top, bottom: r.bottom, reachable: at === el || el.contains(at) };
      });
      // A scrolling body clips its cards at its own bottom edge: the visible card bottom is the lower of the two.
      const visibleCardBottom = Math.min(rect(body).bottom, Math.max(...cards.map(r => r.bottom)));
      return { board: rect(board), bodyScrolls: body.scrollHeight > body.clientHeight + 1, cardBottom: visibleCardBottom, buttons,
        stats: document.querySelector('#gameover .go-stats')?.textContent ?? '' };
    });
    console.log(`MEASURE ${info.project.name} ${W}x${H} ${profiles}p ${lang}: board=${box.board.top}..${box.board.bottom}, bodyScrolls=${box.bodyScrolls}`);
    expect(box.stats).toContain(lang === 'de' ? 'Längster Ballwechsel' : 'Longest rally');
    expect(box.board.left).toBeGreaterThanOrEqual(0); expect(box.board.right).toBeLessThanOrEqual(W);
    expect(box.board.bottom).toBeLessThanOrEqual(H);
    await expect(page.locator('#gameover .award')).toHaveCount(profiles);
    await expect(page.locator('#gameover .goldparts, #gameover .streakbonus, #gameover .xpline')).toHaveCount(0);
    await expect(page.locator('#gameover .award .lvpill .xpbar')).toHaveCount(profiles);
    expect(box.buttons.length).toBeGreaterThan(0);
    for (const button of box.buttons) {
      expect(button.top - box.cardBottom, `visible card to button gap (body scrolls: ${box.bodyScrolls})`).toBeGreaterThanOrEqual(8);
      expect(button.bottom).toBeLessThanOrEqual(H); expect(button.reachable).toBe(true);
    }
    const clipped = await page.locator('#gameover .award').evaluateAll(nodes => nodes.some(el => el.scrollWidth > el.clientWidth));
    expect(clipped, 'reward blocks fit their columns').toBe(false);
    await page.screenshot({ path: info.outputPath('result-layout.png') });
    await page.locator('#go-exit').tap();
    await page.evaluate(() => window.__tick(2));
    await expect(page.locator('#gameover')).toBeHidden();
    await expect(page.locator('#m-playbig')).toBeVisible();
  });
}
