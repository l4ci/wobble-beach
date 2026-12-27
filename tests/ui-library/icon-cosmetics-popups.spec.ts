import { expect, test, type Locator } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

async function assertIconBoxAndPaint(glyph: Locator): Promise<void> {
  await expect(glyph).toBeVisible();
  const size = await glyph.boundingBox();
  expect(size).not.toBeNull();
  expect(size?.width).toBeGreaterThanOrEqual(10);
  expect(size?.height).toBeGreaterThanOrEqual(10);
  const paint = await glyph.evaluate(el => {
    const shape = el.querySelector('path') ?? el.querySelector('rect,circle,ellipse,polygon,polyline,line');
    return { stroke: shape ? getComputedStyle(shape).stroke : null, textInk: getComputedStyle(el.parentElement!).color };
  });
  expect(paint.stroke).toBe(paint.textInk);
}

const cases = [
  ['wardrobe-categories', 'chip-order', '#inv-cats .ci svg'],
  ['wardrobe-categories', 'second-row-order', ':is(#inv-subcats, #inv-cats) .ci svg'],
  ['wardrobe-colors', 'price:Pink', '.inv-lock svg'],
  ['wardrobe-random-ball', 'random-ball', '.inv-dice svg'],
  ['wardrobe-variant-bar', 'bar-level-lock', '#inv-vbar small svg'],
  ['wardrobe-new', 'new-first', '#inv-cats .ci svg'],
  ['game-over-awards', 'streak', '.awline.streak svg'],
  ...['text', 'achievement', 'warning', 'purchase', 'purchase-set', 'quest', 'rarity', 'level-required', 'needs-connection', 'stale-quote', 'out-of-season', 'not-booked', 'result-not-saved'].map(kind => ['feedback-toast', `${kind}-toast`, '#toast .ic svg']),
];
for (const width of [1280, 390]) for (const daytime of ['noon', 'night'] as const) {
  for (const [id, state, selector] of cases) test(`${id} ${state} ${width} ${daytime}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await openVerifiedFrame(page, id, state, daytime, { holdToasts: id === 'feedback-toast' });
    const glyphs = page.locator(selector);
    expect(await glyphs.count()).toBeGreaterThan(0);
    for (const glyph of await glyphs.all()) {
      if (selector === '.inv-lock svg') await expect(glyph).toHaveAccessibleName('gesperrt');
      else await expect(glyph).toHaveAttribute('aria-hidden', 'true');
      await assertIconBoxAndPaint(glyph);
      if (id === 'feedback-toast' && state === 'text-toast') await expect(glyph.locator('circle').first()).toHaveCSS('fill', 'rgb(143, 208, 255)');
    }
    const content = page.locator(id === 'feedback-toast' ? '#toast' : id === 'game-over-awards' ? '#gameover' : '#m-inventory');
    expect(await content.innerText()).not.toMatch(/\p{Extended_Pictographic}/u);
    if (id === 'feedback-toast') {
      await expect(page.locator('#toast .toast-item')).toHaveAccessibleName(/Schließen/);
    }
    await page.screenshot({ path: test.info().outputPath(`${id}-${state}-${width}-${daytime}.png`) });
  });
}

test('rendered verification survives later fixture events', async ({ page }) => {
  await openVerifiedFrame(page, 'feedback-toast', 'achievement-toast');
  await page.evaluate(() => new Promise<void>(resolve => {
    const receive = (event: MessageEvent) => {
      if (event.data?.event?.name !== 'later') return;
      window.removeEventListener('message', receive); resolve();
    };
    window.addEventListener('message', receive);
    window.postMessage({ channel: 'wb-ui-library', type: 'event', event: { name: 'later' } }, location.origin);
  }));
  await expect.poll(() => page.evaluate(() => Reflect.get(window, '__iconPreview')?.type)).toBe('rendered');
});

test('held toast geometry survives its reading deadline for every icon variant', async ({ page }) => {
  await page.clock.install();
  await openVerifiedFrame(page, 'feedback-toast', 'text-toast', 'noon', { holdToasts: true });
  for (const kind of ['text', 'achievement', 'warning', 'purchase', 'purchase-set', 'quest']) {
    await page.locator(`button[data-toast="${kind}"]`).click();
    // Deliberately cross the real queue's ordinary deadline before reading any geometry.
    await page.clock.fastForward(4001);
    const glyph = page.locator('#toast .ic svg');
    await assertIconBoxAndPaint(glyph);
    if (kind === 'text') await expect(glyph.locator('circle').first()).toHaveCSS('fill', 'rgb(143, 208, 255)');
  }
  await page.locator('button[data-toast-release]').click();
  await page.clock.fastForward(4001);
  await expect(page.locator('#toast .toast-item')).toHaveCount(0);
});

test('resolved icon strokes detect a wrong paint while information fill stays fixed', async ({ page }) => {
  await openVerifiedFrame(page, 'feedback-toast', 'text-toast', 'noon', { holdToasts: true });
  const glyph = page.locator('#toast .ic svg');
  await glyph.evaluate(el => { (el.parentElement as HTMLElement).style.color = 'rgb(91, 41, 137)'; });
  await assertIconBoxAndPaint(glyph);
  await expect(glyph.locator('circle').first()).toHaveCSS('fill', 'rgb(143, 208, 255)');
  await glyph.evaluate(el => { (el as SVGElement).style.stroke = 'rgb(255, 0, 0)'; });
  await expect(assertIconBoxAndPaint(glyph)).rejects.toThrow();
  await glyph.evaluate(el => { (el as SVGElement).style.removeProperty('stroke'); });
  await assertIconBoxAndPaint(glyph);
});

test('foundation icons show the canonical settings cog without a stale emoji variant', async ({ page }) => {
  await openVerifiedFrame(page, 'foundation-icons', 'settings-cog');
  await expect(page.locator('#settings-button svg')).toBeVisible();
  await expect(page.locator('#library-specimen .ic')).toHaveCount(0);
});

test('inherited-ink-dark icon takes the surface text colour as its stroke at the specimen size', async ({ page }) => {
  await openVerifiedFrame(page, 'foundation-icons', 'inherited-ink-dark', 'noon');
  const glyph = page.locator('#library-specimen .ink-dark svg[aria-hidden="true"]');
  const facts = await glyph.evaluate(el => {
    const shape = el.querySelector('path,rect,circle,ellipse,polygon,polyline,line')!;
    return { stroke: getComputedStyle(shape).stroke, ink: getComputedStyle(el.parentElement!).color, width: el.getBoundingClientRect().width };
  });
  expect(facts.ink).toBe('rgb(255, 247, 224)');
  expect(facts.stroke).toBe(facts.ink);
  expect(facts.width).toBe(24);
});
