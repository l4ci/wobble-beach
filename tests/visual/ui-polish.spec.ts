import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { PNG } from 'pngjs';
import { finishAnimations } from './scenarios';

async function boot(page: Page) {
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.playerInventory);
  await page.goto('/dist/index.html');
  await page.locator('#m-playbig').waitFor({ state: 'visible' });
  await finishAnimations(page);
}

test.beforeEach(async ({ page }) => boot(page));

test('focused mode cards retain their shape and interrupt hover transitions @desktop', async ({ page }) => {
  await page.click('#m-playbig');
  await finishAnimations(page);
  const card = page.locator('.modebtn[data-mode="bot"]');
  await page.keyboard.press('Tab');
  await card.focus();
  await page.locator('#menu').evaluate(el => el.classList.add('kb'));
  const focused = await card.evaluate(el => {
    const s = getComputedStyle(el);
    return { radius: s.borderRadius, opacity: s.opacity, transition: s.transitionDuration, easing: s.transitionTimingFunction,
      fill: s.animationFillMode };
  });
  console.log('AC-1/3', focused);
  expect.soft(focused.radius).toBe('20px');
  expect.soft(focused.opacity).toBe('1');
  expect.soft(focused.fill).toBe('backwards');
  expect.soft(focused.transition).toBe('0.15s, 0.15s');
  expect.soft(focused.easing).toBe('ease-out, ease-out');
  await card.hover();
  // Set the real CSS transition halfway, then reverse it with a pointer exit.
  const halfway = await card.evaluate(el => {
    const transition = el.getAnimations().find(a => a instanceof CSSTransition && a.transitionProperty === 'transform');
    if (!transition) return null;
    transition.pause(); transition.currentTime = 75;
    return new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
  });
  expect.soft(halfway).not.toBeNull();
  if (halfway !== null) {
    expect(halfway).toBeGreaterThan(-8); expect(halfway).toBeLessThan(0);
    await page.mouse.move(0, 0);
    const reverse = await card.evaluate(el => el.getAnimations().some(a => a instanceof CSSTransition));
    expect(reverse).toBe(true);
  }
});

test('inventory swatches have separate 44px targets and taps reach their edges @desktop @mobile', async ({ page }, info) => {
  await page.click('#m-inv1');
  const dots = page.locator('.inv-dots').filter({ has: page.locator('.inv-sw') }).first();
  await dots.scrollIntoViewIfNeeded();
  const boxes = await dots.locator('.inv-sw').evaluateAll(els => els.map(el => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }));
  console.log('AC-2', boxes);
  expect(boxes.length).toBeGreaterThan(1);
  for (const [i, box] of boxes.entries()) {
    expect.soft(box.width).toBeGreaterThanOrEqual(44); expect.soft(box.height).toBeGreaterThanOrEqual(44);
    for (const other of boxes.slice(i + 1)) {
      expect(box.x + box.width <= other.x || other.x + other.width <= box.x ||
        box.y + box.height <= other.y || other.y + other.height <= box.y).toBe(true);
    }
  }
  const target = dots.locator('.inv-sw:not(.on):not(.dim)').first();
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].skin.parts.join(','));
  if (info.project.use.hasTouch) await target.tap({ position: { x: 3, y: 22 } });
  else await target.click({ position: { x: 3, y: 22 } });
  // The inventory rebuilds after selection; the chosen variant is persisted by the real handler.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].skin.parts.join(',')))
    .not.toBe(before);
});

test('touch controls meet 44px and nested surfaces follow their contents @desktop @mobile', async ({ page }) => {
  await page.click('#m-profile1');
  const profile = await page.locator('.pfhead').evaluate(el => {
    const s = getComputedStyle(el), ring = el.querySelector('.lvring')!;
    return { radius: parseFloat(s.borderRadius), padding: parseFloat(s.paddingTop), inner: ring.getBoundingClientRect().height / 2 };
  });
  const chips = await page.locator('#pf-color .chip').evaluateAll(els => els.map(el => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height })));
  console.log('AC-6/7 profile', profile, chips);
  expect.soft(profile.radius).toBe(profile.inner + profile.padding);
  expect(chips.length).toBeGreaterThan(0);
  for (const chip of chips) { expect.soft(chip.width).toBeGreaterThanOrEqual(44); expect.soft(chip.height).toBeGreaterThanOrEqual(44); }
  await page.click('#pf-back');
  const quick = await page.locator('.sub button').evaluateAll(els => els.map(el => (el as HTMLElement).offsetHeight));
  console.log('AC-7 quick', quick);
  for (const height of quick) expect.soft(height).toBeGreaterThanOrEqual(44);
  await page.click('#m-inv1');
  await page.click('[data-cat="body"]');
  await page.click('.inv-main[data-part="vampirecape"]');
  await expect(page.locator('.inv-buybar')).toBeVisible();
  const buybar = await page.locator('.inv-buybar').evaluate(el => {
    const s = getComputedStyle(el), buttons = [...el.querySelectorAll('button')].filter(b => !b.hidden);
    return { radius: parseFloat(s.borderRadius), padding: parseFloat(s.paddingTop), heights: buttons.map(b => b.getBoundingClientRect().height) };
  });
  console.log('AC-6/7 buybar', buybar);
  expect(buybar.heights.length).toBeGreaterThan(0);
  for (const height of buybar.heights) expect.soft(height).toBeGreaterThanOrEqual(44);
  expect.soft(buybar.radius).toBe(Math.max(...buybar.heights) / 2 + buybar.padding);
});

test('repeat overlays settle within 150ms without overshoot; hero remains staged @desktop @mobile', async ({ page }) => {
  // Reveal the actual mounted overlays to inspect their native animation before app rendering hides them again.
  const animations = await page.evaluate(() => {
    const results: { id: string; duration: number; delay: number; easing: string; frames: (string | number | null | undefined)[] }[] = [];
    for (const id of ['m-pause', 'gameover', 'online-end', 'm-step1']) {
      const root = document.getElementById(id)!;
      root.hidden = false;
      if (id === 'gameover') root.querySelector('.plist')!.innerHTML = '<button class="fly d1">Next</button>';
      for (const el of root.querySelectorAll('.plist .fly, .menu-brand.fly')) {
        const s = getComputedStyle(el);
        const a = el.getAnimations()[0], timing = a?.effect?.getTiming();
        results.push({ id, duration: Number(timing?.duration ?? parseFloat(s.animationDuration) * 1000),
          delay: Number(timing?.delay ?? parseFloat(s.animationDelay) * 1000), easing: s.animationTimingFunction,
          frames: a?.effect instanceof KeyframeEffect ? a.effect.getKeyframes().map(f => f.transform) : [] });
      }
    }
    return results;
  });
  console.log('AC-8', animations);
  for (const id of ['m-pause', 'gameover', 'online-end']) {
    const buttons = animations.filter(a => a.id === id);
    expect(buttons.length).toBeGreaterThan(0);
    for (const a of buttons) {
      expect.soft(a.duration + a.delay).toBeLessThanOrEqual(150);
      expect.soft(a.easing).toBe('ease-out');
      expect.soft(a.frames.every(f => !String(f).includes('scale'))).toBe(true);
    }
  }
  expect(animations.find(a => a.id === 'm-step1')!.duration).toBe(500);
});

test('DOM type, icons and looping logo use the intended rendering @desktop @mobile', async ({ page }, info) => {
  const metrics = await page.evaluate(() => {
    const ball = document.querySelector('.logo-ball')!;
    const shadow = getComputedStyle(ball, '::before');
    const icon = document.querySelector('.dock-icon')!;
    return { smoothing: getComputedStyle(document.documentElement).getPropertyValue('-webkit-font-smoothing'),
      dock: [getComputedStyle(icon).width, getComputedStyle(icon).height],
      ballFilter: getComputedStyle(ball).filter, shadowFilter: shadow.filter,
      shadowAnimation: shadow.animationName };
  });
  console.log('AC-4/9/12', metrics);
  expect.soft(metrics.smoothing).toBe('antialiased');
  expect.soft(metrics.dock).toEqual(['24px', '24px']);
  expect.soft(metrics.ballFilter).toBe('none');
  expect.soft(metrics.shadowFilter).toContain('drop-shadow');
  expect.soft(metrics.shadowAnimation).toBe('none');
  const numeric = await page.locator('.xpline, .lvring b').evaluateAll(els => els.map(el => getComputedStyle(el).fontVariantNumeric));
  for (const value of numeric) expect.soft(value).toBe('tabular-nums');
  const wrapping = await page.locator('#account-status,#account-delete-status,#account-save-status').evaluateAll(els => els.map(el => getComputedStyle(el).textWrapStyle));
  expect(wrapping.length).toBe(3);
  for (const value of wrapping) expect.soft(value).toBe('pretty');
  // Touch-only devices do not offer keyboard inputs.
  if (!info.project.use.hasTouch) {
    await page.click('#settings-button');
    const stroke = await page.locator('.input-keyboard-icon').first().evaluate(el => getComputedStyle(el).strokeWidth);
    console.log('AC-11', stroke);
    expect.soft(stroke).toBe('2px');
  }
});

test('toast exit and touch feedback remain subtle and reduced motion hides the ring @desktop @mobile', async ({ page }) => {
  const metrics = await page.evaluate(() => {
    const toast = document.getElementById('toast')!, s = getComputedStyle(toast);
    const jump = document.querySelector<HTMLElement>('.jumpbtn')!;
    jump.style.display = 'block'; jump.parentElement!.style.display = 'block';
    jump.classList.add('pressed');
    for (const a of jump.getAnimations()) a.finish();
    const ring = document.createElement('div'); ring.className = 'jumpfx'; document.body.append(ring);
    return { toastY: new DOMMatrixReadOnly(s.transform).m42, duration: s.transitionDuration,
      scale: new DOMMatrixReadOnly(getComputedStyle(jump).transform).a };
  });
  console.log('AC-14/15', metrics);
  expect.soft(metrics.toastY).toBe(-12);
  expect.soft(metrics.duration).toBe('0.15s, 0.15s');
  expect.soft(metrics.scale).toBeCloseTo(.96, 2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.jumpfx')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.jumpfx')).toHaveCSS('display', 'none');
});

test('logo shadow stays behind the opaque ball panels @desktop @mobile', async ({ page }) => {
  const clip = await page.locator('.logo-ball').boundingBox();
  const png = PNG.sync.read(await page.screenshot({ clip: clip! }));
  // A white panel away from seams stays white when the static silhouette casts its shadow.
  const i = (Math.floor(png.height * .65) * png.width + Math.floor(png.width * .45)) * 4;
  for (const channel of png.data.subarray(i, i + 3)) expect(channel).toBeGreaterThanOrEqual(245);
});
