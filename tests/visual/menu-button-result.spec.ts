import { expect, test } from '../support/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { finishAnimations, setViewport, startMatch, tick } from './scenarios';

// #3098: the last point changes neither the look nor the place of the menu button; the gear joins on its left. The large window has a menu factor over 1.
for (const [tag, size] of [['@desktop', { width: 1280, height: 800 }], ['@desktop large', { width: 1920, height: 1080 }], ['@mobile', { width: 393, height: 720 }]] as const) {
  test(`the menu button keeps its icon, place and size on the result ${tag}`, async ({ page }) => {
    await seedPage(page, { preset: PRESETS.twoPlayers, clock: 'deterministic' });
    await page.goto('/dist/index.html?wbdebug=1');
    await page.evaluate(() => window.__tick(5));
    await setViewport(page, size);
    await startMatch(page, '2p');
    await tick(page, 100);
    const button = page.locator('#menubtn');
    const look = async () => {
      await expect(button.locator('.mb-burger')).toBeVisible();
      await expect(button.locator('.mb-text')).toBeHidden();
      await expect(button).toHaveAccessibleName(/^(Menü|Menu)/);
      return (await button.boundingBox())!;
    };
    const inMatch = await look();
    await page.evaluate(() => {
      window.__wbDebug!.setScore([14, 0]);
      const over = document.getElementById('gameover')!;
      for (let i = 0; i < 40 && over.hidden; i++) window.__tick(100);
    });
    await expect(page.locator('#gameover')).toBeVisible();
    expect(await look()).toEqual(inMatch);
    const gear = (await page.locator('#settings-button').boundingBox())!;
    expect(gear.x + gear.width, 'the gear is left of the button').toBeLessThan(inMatch.x);
    await button.click();
    await expect(page.locator('#m-pause')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#gameover')).toBeVisible();
    expect(await look()).toEqual(inMatch);
    await page.click('#go-exit');
    await expect(button).toBeHidden();
  });
}

// #3259: a focused button of the result board does only its own click; a gamepad reaches the same buttons.
test('the result board: keys press the focused button only, a gamepad walks its buttons @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.twoPlayers, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await startMatch(page, '2p');
  await tick(page, 100);
  await page.evaluate(() => {
    window.__wbDebug!.setScore([14, 0]);
    const over = document.getElementById('gameover')!;
    for (let i = 0; i < 40 && over.hidden; i++) window.__tick(100);
  });
  const board = page.locator('#gameover'), facts = board.locator('.go-facts-toggle');
  await expect(board).toBeVisible();
  for (const key of ['Enter', 'Space']) {
    await facts.focus();
    const open = await facts.getAttribute('aria-expanded');
    await page.keyboard.press(key);
    await page.evaluate(() => window.__tick(5));
    await expect(facts).toHaveAttribute('aria-expanded', open === 'true' ? 'false' : 'true');
    await expect(board).toBeVisible();
  }
  // A pad with no focus yet: A only takes the primary, the d-pad walks the buttons, A presses the focused one.
  const press = (button: number) => page.evaluate(b => {
    const state = (pressed: number) => [{ index: 0, id: 'pad', mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === pressed })) }];
    let now = state(-1);
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => now });
    window.__tick(2); now = state(b); window.__tick(2); now = state(-1); window.__tick(2);
  }, button);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await press(0);
  await expect(page.locator('#go-new')).toBeFocused();
  await expect(board).toBeVisible();
  for (let i = 0; i < 4 && !await facts.evaluate(el => el === document.activeElement); i++) await press(13);
  await expect(facts).toBeFocused();
  const open = await facts.getAttribute('aria-expanded');
  await press(0);
  await expect(facts).toHaveAttribute('aria-expanded', open === 'true' ? 'false' : 'true');
  await page.locator('#go-exit').focus();
  await page.keyboard.press('Enter');
  await page.evaluate(() => window.__tick(5));
  await expect(board).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();
  expect(await page.evaluate(() => window.__wbDebug!.session().match.phase), 'Leave starts no new match').not.toMatch(/serve|play/);
});

// #3259: the open match facts with two reward cards and a notice, upright and sideways: nothing lies on anything.
for (const [width, height] of [[393, 680], [844, 390]] as const) {
  test(`the result board keeps open facts, two reward cards and a notice apart at ${width}x${height} @desktop`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await seedPage(page, { preset: PRESETS.twoProfiles, clock: 'deterministic' });
    await page.goto('/dist/index.html?wbdebug=1');
    await page.evaluate(() => window.__tick(5));
    await startMatch(page, '2p');
    await tick(page, 100);
    await page.evaluate(() => {
      window.__wbDebug!.setScore([14, 0]);
      const over = document.getElementById('gameover')!;
      for (let i = 0; i < 40 && over.hidden; i++) window.__tick(100);
    });
    await expect(page.locator('#gameover .award')).toHaveCount(2);
    await page.locator('#gameover .go-facts-toggle').click();
    await page.evaluate(() => {
      const stack = document.getElementById('toast')!, item = document.createElement('button');
      for (const old of stack.querySelectorAll('.toast-item')) old.remove();
      item.type = 'button'; item.className = 'toast-item achtoast probe';
      item.innerHTML = '<span class="toast-copy"><span class="tt">Erster Sieg</span><span class="ts">Volker · Siege · 1</span><span class="ts tn">Belohnung bereit: 20 Gold</span></span>';
      stack.append(item); stack.hidden = false; stack.classList.add('show');
      window.__tick(2);
    });
    await finishAnimations(page);
    // The click scrolled to the facts; a notice stops at the body's top edge, so the layout is read from the top.
    await page.evaluate(() => { document.querySelector('#gameover .board-body')!.scrollTop = 0; window.__tick(2); });
    await finishAnimations(page);
    const m = await page.evaluate(() => {
      const body = document.querySelector('#gameover .board-body')!, view = body.getBoundingClientRect();
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
      // What the scrolling body clips is not on show.
      const parts = [...body.querySelectorAll('.go-score, .award, .go-facts'), document.querySelector('#toast .probe')!]
        .map(el => { const b = box(el); return { name: el.className, ...b, top: Math.max(b.top, view.top), bottom: Math.min(b.bottom, view.bottom) }; })
        .filter(b => b.bottom > b.top);
      const covered: string[] = [];
      parts.forEach((a, i) => parts.slice(i + 1).forEach(b => { if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) covered.push(`${a.name} / ${b.name}`); }));
      body.scrollTop = body.scrollHeight;
      const stats = box(body.querySelector('.go-stats')!), foot = box(document.querySelector('#gameover .board-foot')!);
      return { covered, statsReached: stats.bottom <= view.bottom + 1, footInView: foot.bottom <= innerHeight, wide: body.scrollWidth - body.clientWidth };
    });
    expect(m).toEqual({ covered: [], statsReached: true, footInView: true, wide: 0 });
    await page.evaluate(() => { document.querySelector('#gameover .board-body')!.scrollTop = 0; window.__tick(2); });
    await page.screenshot({ path: test.info().outputPath('facts-open.png') });
  });
}
