import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS, unlockedWardrobe } from './presets';
import { PNG } from 'pngjs';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';
import { menuFactor, zoomAt, expectPx } from './menu-scale';

async function boot(page: Page) {
  await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerInventory) });
  await page.goto('/dist/index.html');
  await page.locator('#m-playbig').waitFor({ state: 'visible' });
  await finishAnimations(page);
}

test.beforeEach(async ({ page }) => boot(page));

test('focused mode cards retain their shape and interrupt hover transitions @desktop', async ({ page }) => {
  await openPlay(page);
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
  expect.soft(focused.radius).toBe('16px');
  expect.soft(focused.opacity).toBe('1');
  expect.soft(focused.fill).toBe('backwards');
  expect.soft(focused.transition).toBe('0.15s, 0.15s');
  expect.soft(focused.easing).toBe('ease-out, ease-out');
  // The hover transition lasts 0.15 s, shorter than one round trip on a loaded machine (#1328). So an
  // inline pin holds the lift back until the pointer is in, and the step that drops the pin also pauses
  // the transition it starts: the real :hover rule and transition run, but nothing can run out between steps.
  await card.evaluate(el => {
    const events: string[] = [];
    (window as unknown as { __transformEvents: string[] }).__transformEvents = events;
    for (const type of ['transitionrun', 'transitioncancel']) {
      el.addEventListener(type, e => { if ((e as TransitionEvent).propertyName === 'transform') events.push(type); });
    }
    el.style.setProperty('transform', getComputedStyle(el).transform, 'important');
  });
  const transformEvents = () => page.evaluate(() => (window as unknown as { __transformEvents: string[] }).__transformEvents);
  await card.hover();
  await expect.poll(() => card.evaluate(el => el.matches(':hover'))).toBe(true);
  // Set the real CSS transition halfway, then reverse it with a pointer exit.
  const halfway = await card.evaluate(el => {
    el.style.removeProperty('transform');
    const transition = el.getAnimations().find(a => a instanceof CSSTransition && a.transitionProperty === 'transform');
    if (!transition) return null;
    transition.pause(); transition.currentTime = 75;
    return new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
  });
  expect.soft(halfway).not.toBeNull();
  if (halfway !== null) {
    expect(halfway).toBeGreaterThan(-8); expect(halfway).toBeLessThan(0);
    await expect.poll(transformEvents).toEqual(['transitionrun']);
    await page.mouse.move(0, 0);
    // The exit cancels the paused hover transition and starts a reverse one. The events stay on record
    // even if the reverse transition has already ended when the poll reads them.
    await expect.poll(transformEvents).toEqual(['transitionrun', 'transitioncancel', 'transitionrun']);
  }
});

test('inventory swatches have separate 32px targets and taps reach their edges @desktop @mobile', async ({ page }, info) => {
  await page.click('#m-inv1');
  await page.click('[data-chip="head-top"]');
  // Head-top variants live in the bottom variant bar (#671): pick the first part that has hint dots.
  await page.locator('.inv-tile').filter({ has: page.locator('.inv-dots.hint') }).first().locator('.inv-main').click();
  const dots = page.locator('#inv-vbar');
  await expect(dots).toBeVisible();
  const boxes = await dots.locator('.inv-sw').evaluateAll(els => els.map(el => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }));
  expect(boxes.length).toBeGreaterThan(1);
  const swatch = await zoomAt(dots.locator('.inv-sw').first());   // 32 px in the menu's own lengths (#2584)
  for (const [i, box] of boxes.entries()) {
    expectPx(box.width, 32, swatch, 'swatch width'); expectPx(box.height, 32, swatch, 'swatch height');   // measured at 1280x800: 38.390625 for 32 x 1.2
    for (const other of boxes.slice(i + 1)) {
      expect(box.x + box.width <= other.x || other.x + other.width <= box.x ||
        box.y + box.height <= other.y || other.y + other.height <= box.y).toBe(true);
    }
  }
  const target = dots.locator('.inv-sw:not(.on):not(.dim)').first();
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].skin.parts.join(','));
  if (info.project.use.hasTouch) await target.tap({ position: { x: 3, y: 22 } });
  else await target.click({ position: { x: 3, y: 22 } });
  await page.click('#inv-buy');   // the dot only previews the colour; Equip saves it (#1237)
  // The inventory rebuilds after selection; the chosen variant is persisted by the real handler.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].skin.parts.join(',')))
    .not.toBe(before);
});

test('variant bar stays aligned with its action row and restores its position after a locked-colour preview @desktop @mobile', async ({ page }) => {
  await page.click('#m-inv1');
  await page.click('[data-chip="head-top"]');
  await page.locator('.inv-tile').filter({ has: page.locator('.inv-dots.hint') }).first().locator('.inv-main').click();
  const geometry = () => page.evaluate(() => {
    const box = (id: string) => { const r = document.getElementById(id)!.getBoundingClientRect(); return { y: Math.round(r.y), height: Math.round(r.height) }; };
    const foot = document.getElementById('inv-foot')!.getBoundingClientRect();
    return { vbar: box('inv-vbar'), buybar: box('inv-buybar'), foot: { height: Math.round(foot.height), bottom: Math.round(foot.bottom) },
      buy: (document.getElementById('inv-buy') as HTMLButtonElement).textContent };
  });
  // First pick opens the bar with an owned colour: the action row is already there.
  const owned = await geometry();
  expect(owned.buybar.height).toBeGreaterThan(0);
  expect(owned.buy).toBeTruthy();
  await page.locator('#inv-vbar .inv-sw.dim').first().click();
  await expect(page.locator('#inv-no')).toBeVisible();
  const locked = await geometry();
  await expect(page.locator('#inv-buy')).toBeDisabled();
  // The profile owns bought items (#2404): the unaffordable preview adds no earning guidance, so the footer keeps its height.
  await expect(page.locator('#inv-foot .item-bar-earning')).toHaveCount(0);
  expect(locked.buy).toBeTruthy();
  // Both controls keep their row and the footer keeps its bottom anchor.
  const addedHeight = locked.foot.height - owned.foot.height;
  expect(addedHeight).toBe(0);
  expect(locked.foot.bottom).toBe(owned.foot.bottom);
  expect(locked.vbar.height).toBe(owned.vbar.height);
  expect(locked.buybar.height).toBe(owned.buybar.height);
  expect(locked.vbar.y - locked.buybar.y).toBe(owned.vbar.y - owned.buybar.y);
  expect(Math.abs(owned.vbar.y - locked.vbar.y - addedHeight)).toBeLessThanOrEqual(1);
  expect(Math.abs(owned.buybar.y - locked.buybar.y - addedHeight)).toBeLessThanOrEqual(1);
  await page.click('#inv-no');
  expect(await geometry()).toEqual(owned);
});

test('menu controls are 32px and nested surfaces follow their contents @desktop @mobile', async ({ page }) => {
  await page.click('#m-profile1'); await page.click('#me-edit');
  // The panel opens with a 200 ms lift and scale (#1116); the ring is measured settled.
  await page.evaluate(() => Promise.allSettled(document.getElementById('cardwrap')!.getAnimations().map(a => a.finished)));
  const profile = await page.locator('.pfhead').evaluate(el => {
    const s = getComputedStyle(el), ring = el.querySelector('.lvring')!;
    return { radius: parseFloat(s.borderRadius), padding: parseFloat(s.paddingTop), inner: ring.getBoundingClientRect().height / 2 };
  });
  const ring = await zoomAt(page.locator('.pfhead .lvring'));
  if (ring === 1) expect.soft(profile.radius).toBe(profile.inner + profile.padding);
  else expect.soft(profile.radius).toBeCloseTo(profile.inner / ring + profile.padding, 1);   // the ring is a window-pixel rect, the radius a menu length; measured 40 vs 39.995 at 1280x800 (0.005 px)
  await page.click('#pf-back'); await page.click('#me-back');
  // The home's top bar: the profile chip and the rail icons are 32px controls (the Lobby home, #1126, has no sub row).
  const top = await page.locator('#m-profile1, .home-rail button:not([hidden])').evaluateAll(els => els.map(el => (el as HTMLElement).offsetHeight));
  expect(top.length).toBeGreaterThanOrEqual(3);
  for (const height of top) expect.soft(height).toBe(32);
  await page.click('#m-inv1');
  await page.click('[data-chip="body"]');
  await page.click('.inv-main[data-part="herocape"]');
  await expect(page.locator('#inv-buybar')).toBeVisible();
  const buyButtons = await page.locator('#inv-buybar').evaluate(el =>
    [...el.querySelectorAll('button')].filter(b => !b.hidden).map(b => ({
      height: b.getBoundingClientRect().height,
      radius: parseFloat(getComputedStyle(b).borderRadius),
    })),
  );
  expect(buyButtons.length).toBeGreaterThan(0);
  // The purchase row is a docked footer; its controls retain pill shapes.
  for (const button of buyButtons) {
    expectPx(button.height, 32, await menuFactor(page), 'buy button height');
    expect.soft(button.radius).toBeGreaterThanOrEqual(button.height / 2 / await menuFactor(page));
  }
});

test('the hero remains staged @desktop @mobile', async ({ page }) => {
  // The pause, the result and the online end are boards since #1204 (T1, T6, T11) and open with the board host's transition
  // (next test), not with .fly buttons; the hero keeps its staged entry.
  const animations = await page.evaluate(() => {
    const results: { duration: number }[] = [];
    const root = document.getElementById('m-brand')!;
    root.hidden = false;
    for (const el of root.querySelectorAll('.menu-brand.fly')) {
      const s = getComputedStyle(el), timing = el.getAnimations()[0]?.effect?.getTiming();
      results.push({ duration: Number(timing?.duration ?? parseFloat(s.animationDuration) * 1000) });
    }
    return results;
  });
  expect(animations[0]!.duration).toBe(500);
});

for (const id of ['gameover', 'online-end']) test(`the ${id === 'gameover' ? 'result' : 'online end'} board opens with the shared board transition at the panel token @desktop @mobile`, async ({ page }) => {
  // #1204 T6, T11: the result and the online end are boards on the game overlay host. The host dims in and the board fades and lifts in, all at
  // --motion-panel (the same rule as every menu card and the pause, base.css). The lift scales from .96 to 1.
  const opening = await page.evaluate(hostId => {
    const host = document.getElementById(hostId)!;
    host.hidden = false;
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--motion-panel').trim();
    const token = raw.endsWith('ms') ? parseFloat(raw) : parseFloat(raw) * 1000;   // the browser may serialise 200ms as 0.2s
    const read = (el: Element) => el.getAnimations().map(a => {
      const effect = a.effect as KeyframeEffect, timing = effect.getTiming();
      // A CSS animation keeps its timing function on the keyframes; the effect's own easing stays linear.
      return { name: (a as CSSAnimation).animationName, duration: Number(timing.duration), delay: Number(timing.delay), easing: effect.getKeyframes()[0]?.easing ?? timing.easing,
        scale: effect.getKeyframes().map(f => (f as Record<string, unknown>).scale ?? null), transform: effect.getKeyframes().map(f => f.transform ?? null) };
    });
    return { token, host: read(host), board: read(host.querySelector('.board')!) };
  }, id);
  expect(opening.token).toBe(200);
  expect(opening.host.map(a => a.name)).toEqual(['dim-in']);
  expect(opening.board.map(a => a.name).sort()).toEqual(['panel-fade', 'panel-lift']);
  for (const a of [...opening.host, ...opening.board]) {
    expect.soft(a.duration, a.name).toBe(opening.token);
    expect.soft(a.delay, a.name).toBe(0);
    expect.soft(a.transform.every(f => f === null), `${a.name}: no transform keyframes`).toBe(true);
  }
  expect.soft(opening.host[0].easing).toBe('ease');
  const lift = opening.board.find(a => a.name === 'panel-lift')!, fade = opening.board.find(a => a.name === 'panel-fade')!;
  expect.soft(fade.easing).toBe('ease');
  expect.soft(lift.easing).toBe('cubic-bezier(0.3, 1.3, 0.5, 1)');
  expect.soft(String(lift.scale[0])).toBe('0.96');
  expect.soft(fade.scale.every(v => v === null), 'the fade does not scale').toBe(true);
});

test('DOM type, icons and looping logo use the intended rendering @desktop @mobile', async ({ page }, info) => {
  const metrics = await page.evaluate(() => {
    const ball = document.querySelector('.logo-ball')!;
    const shadow = getComputedStyle(ball, '::before');
    // Rail icons are 18px; the bottom bar icons grow from 21px (short landscape) over 26px to 30px (roomy desktop board).
    const rail = document.querySelector('.home-rail .dock-icon')!, bar = document.querySelector('#m-inv1 .dock-icon')!;
    const bigBar = matchMedia('(min-width:901px) and (min-height:501px)').matches, shortBar = matchMedia('(max-height:500px)').matches;
    return { smoothing: getComputedStyle(document.documentElement).getPropertyValue('-webkit-font-smoothing'),
      dock: [getComputedStyle(rail).width, getComputedStyle(rail).height],
      bar: [getComputedStyle(bar).width, getComputedStyle(bar).height], barPx: bigBar ? 30 : shortBar ? 21 : 26,
      ballFilter: getComputedStyle(ball).filter, shadowFilter: shadow.filter,
      shadowAnimation: shadow.animationName };
  });
  expect.soft(metrics.smoothing).toBe('antialiased');
  // Computed lengths in the zoomed menu come back within a hundredth of the CSS value (#2584): measured 17.9898 for 18 at 1280x800.
  const k = await menuFactor(page);
  if (k === 1) { expect.soft(metrics.dock).toEqual(['18px', '18px']); expect.soft(metrics.bar).toEqual([`${metrics.barPx}px`, `${metrics.barPx}px`]); }
  else {
    for (const v of metrics.dock) expect.soft(Math.abs(Number.parseFloat(v) - 18)).toBeLessThanOrEqual(0.02);
    for (const v of metrics.bar) expect.soft(Math.abs(Number.parseFloat(v) - metrics.barPx)).toBeLessThanOrEqual(0.02);
  }
  expect.soft(metrics.ballFilter).toBe('none');
  expect.soft(metrics.shadowFilter).toContain('drop-shadow');
  expect.soft(metrics.shadowAnimation).toBe('none');
  const numeric = await page.locator('.xpline, .lvring b').evaluateAll(els => els.map(el => getComputedStyle(el).fontVariantNumeric));
  for (const value of numeric) expect.soft(value).toBe('tabular-nums');
  const wrapping = await page.locator('#account-status,#account-del-text').evaluateAll(els => els.map(el => getComputedStyle(el).textWrapStyle));
  expect(wrapping.length).toBe(2);
  for (const value of wrapping) expect.soft(value).toBe('pretty');
  // Touch-only devices do not offer keyboard inputs.
  if (!info.project.use.hasTouch) {
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    const keyboard = page.locator('#c-devs').getByRole('button', { name: 'WASD', exact: true });
    const svg = keyboard.locator('.inline-icon svg');
    // The approved 32-grid keyboard replaces the former 2px outline with the shared 2.2px comic stroke.
    await expect(svg).toHaveCSS('stroke-width', '2.2px');
    await finishAnimations(page);
    const geometry = await keyboard.evaluate(button => {
      const box = button.getBoundingClientRect();
      const drawing = button.querySelector('svg')!.getBoundingClientRect();
      return { height: box.height, iconWidth: drawing.width, iconHeight: drawing.height };
    });
    const zoom = await zoomAt(keyboard);
    expectPx(geometry.height, 32, zoom, 'keyboard button height'); expectPx(geometry.iconWidth, 24, zoom, 'keyboard icon width'); expectPx(geometry.iconHeight, 20, zoom, 'keyboard icon height');   // measured at 1280x800: 38.390625 for 32 x 1.2 (0.01 px)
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
  expect.soft(metrics.toastY).toBe(-12);
  expect.soft(metrics.duration).toBe('0.15s, 0.15s');
  expect.soft(metrics.scale).toBeCloseTo(.96, 2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.jumpfx')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.jumpfx')).toHaveCSS('display', 'none');
});

test('logo shadow stays behind the opaque ball panels @desktop @mobile', async ({ page }) => {
  // The 404 screen reuses the logo ball, so target the home logo's own ball by id.
  const clip = await page.locator('#m-logo-ball').boundingBox();
  const png = PNG.sync.read(await page.screenshot({ clip: clip! }));
  // A white panel away from seams stays white when the static silhouette casts its shadow.
  const i = (Math.floor(png.height * .65) * png.width + Math.floor(png.width * .45)) * 4;
  for (const channel of png.data.subarray(i, i + 3)) expect(channel).toBeGreaterThanOrEqual(245);
});
