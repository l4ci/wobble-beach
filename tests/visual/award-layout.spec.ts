import { seedPage } from './boot-page';
import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { contrast, parseColor, type Rgb } from '../support/contrast';
import { QUEST_READY_NOTICE, SCENARIOS, finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

// Portrait phone, and phone landscape (#1578 AC-4): the low height must keep the footer buttons clear of the cards.
for (const [W, H] of [[390, 664], [844, 390]] as const) for (const profiles of [1, 2]) for (const lang of ['de', 'en'] as const) {
  test(`result board holds stats, cards and buttons (${profiles} profiles, ${lang}${W > H ? `, landscape ${W}x${H}` : ''}) @mobile`, async ({ page }, info) => {
    await page.setViewportSize({ width: W, height: H });
    const scenario = SCENARIOS.find(s => s.name === (profiles === 2 ? 'game-over-mobile-2p' : 'game-over-mobile'))!;
    const preset = { ...PRESETS[scenario.preset] };
    preset['bv.settings'] = JSON.stringify({ ...JSON.parse(preset['bv.settings']), lang });
    await seedPage(page, { preset, clock: 'deterministic' });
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
    // #2647: the notice of the scenario (the finished quest) has its own row under the score. It covers no score,
    // stats line, reward card or button, and the buttons keep their place when it leaves.
    await expect(page.locator('#toast .toast-item'), 'the scenario shows one notice on the board').toHaveCount(1);
    // Which notice: the finished quest in every engine, never the first-win notice that is due 600 ms later.
    await expect(page.locator('#toast .toast-item .tt')).toHaveText([QUEST_READY_NOTICE]);
    const measureNotice = () => page.evaluate(() => {
      const rect = (el: Element) => el.getBoundingClientRect();
      const item = document.querySelector('#toast .toast-item'), toast = item && !document.getElementById('toast')!.hidden ? rect(item) : null;
      const body = rect(document.querySelector('#gameover .board-body')!), row = document.querySelector<HTMLElement>('#gameover .go-notice')!;
      // What the scrolling body clips is not on show: only the visible part of a line counts.
      const covered = toast ? [...document.querySelectorAll('#gameover :is(.go-score, .go-note:not([hidden]), .go-stats, .award), #gameover .board-foot button')].filter(el => {
        const r = rect(el), inBody = !!el.closest('.board-body');
        const top = inBody ? Math.max(r.top, body.top) : r.top, bottom = inBody ? Math.min(r.bottom, body.bottom) : r.bottom;
        return bottom > top && toast.top < bottom - 0.5 && toast.bottom > top + 0.5 && toast.left < r.right && toast.right > r.left;
      }).map(el => el.id || el.className) : [];
      return { covered, toast: toast && { top: toast.top, bottom: toast.bottom }, rowHidden: row.hidden, row: { top: rect(row).top, bottom: rect(row).bottom },
        buttons: [...document.querySelectorAll('#gameover .board-foot button')].map(el => rect(el).top) };
    });
    const withNotice = await measureNotice();
    expect(withNotice.covered, 'the notice covers no result line, reward card or button').toEqual([]);
    expect(withNotice.rowHidden).toBe(false);
    expect(withNotice.toast!.top).toBeGreaterThanOrEqual(withNotice.row.top - 2);
    expect(withNotice.toast!.bottom).toBeLessThanOrEqual(withNotice.row.bottom + 2);
    // Small level lines on the light reward card: 4.5:1 against the card over the darker of the two panel tones.
    const levelLines = await page.locator('#gameover .award .awline:is(.levelup, .levelgold, .levelitem)').evaluateAll(nodes => nodes.map(el => ({
      color: getComputedStyle(el).color, card: getComputedStyle(el.closest('.award')!).backgroundColor,
      panel: getComputedStyle(document.documentElement).getPropertyValue('--panel-shade').trim(),
    })));
    expect(levelLines.length, 'the scenario shows a level-up line').toBeGreaterThan(0);
    for (const line of levelLines) {
      const panel = [1, 3, 5].map(i => parseInt(line.panel.slice(i, i + 2), 16)) as unknown as Rgb;
      expect(contrast(parseColor(line.color), parseColor(line.card, panel)), `level line ${line.color} on ${line.card} over ${line.panel}`).toBeGreaterThanOrEqual(4.5);
    }
    // The notice leaves (its reading time, a tap): the row closes and the buttons have not moved.
    await page.evaluate(() => { document.getElementById('toast')!.hidden = true; window.__tick(2); });
    const without = await measureNotice();
    expect(without.rowHidden).toBe(true);
    expect(without.buttons.length).toBe(withNotice.buttons.length);
    without.buttons.forEach((top, i) => expect(Math.abs(top - withNotice.buttons[i]!), 'button keeps its place when the notice leaves').toBeLessThanOrEqual(2));
    await page.locator('#go-exit').tap();
    await page.evaluate(() => window.__tick(2));
    await expect(page.locator('#gameover')).toBeHidden();
    await expect(page.locator('#m-playbig')).toBeVisible();
  });
}
