// The setup fixture declares the Window test port used below.
import type {} from '../../tools/ui-library/cases/screens';
import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

// Dropdown (#1092): select-only combobox with a listbox popup. Keyboard, focus return, picks and the open list
// staying inside a phone in landscape (about 360px high).
async function open(page: Page, viewport = '1280x800', verify = false): Promise<FrameLocator> {
  await page.goto(`/tools/ui-library/index.html?case=dropdown${verify ? '' : '&verify=off'}&viewport=${viewport}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return page.frameLocator('iframe[title="Production UI preview"]');
}
const btn = (frame: FrameLocator, state: string) => frame.locator(`[data-state="${state}"] .dd-btn`);

test('Enter opens, arrows move, Enter picks and focus stays on the control', async ({ page }) => {
  const frame = await open(page);
  const b = btn(frame, 'closed');
  await b.focus();
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await b.press('Enter');
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  const list = frame.locator('[data-state="closed"] .dd-list');
  await expect(list).toBeVisible();
  await expect(b).toHaveAttribute('aria-activedescendant', /-o0$/);
  await b.press('ArrowDown'); await b.press('ArrowDown');
  await expect(b).toHaveAttribute('aria-activedescendant', /-o2$/);
  await b.press('Home'); await expect(b).toHaveAttribute('aria-activedescendant', /-o0$/);
  await b.press('End'); await expect(b).toHaveAttribute('aria-activedescendant', /-o2$/);
  await b.press('Enter');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await expect(b.locator('.dd-val')).toHaveText('Français');
  await expect(b).toBeFocused();
});

test('Space opens, a letter jumps, Escape closes without picking and returns focus', async ({ page }) => {
  const frame = await open(page);
  const b = btn(frame, 'closed');
  await b.focus(); await b.press('Space');
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  await b.press('e');
  await expect(b).toHaveAttribute('aria-activedescendant', /-o1$/);
  await b.press('Escape');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await expect(b.locator('.dd-val')).toHaveText('Deutsch');
  await expect(b).toBeFocused();
});

test('name and value reach assistive technology; disabled never opens', async ({ page }) => {
  const frame = await open(page);
  await expect(btn(frame, 'closed')).toHaveAttribute('role', 'combobox');
  await expect(btn(frame, 'closed')).toHaveAttribute('aria-haspopup', 'listbox');
  await expect(frame.getByRole('combobox', { name: /closed/ })).toBeVisible();
  await btn(frame, 'closed').click();
  await expect(frame.locator('[data-state="closed"] [role="option"][aria-selected="true"]')).toHaveText('Deutsch');
  await expect(frame.locator('[data-state="closed"] [role="listbox"]')).toHaveAttribute('aria-label', 'closed');
  await expect(btn(frame, 'disabled')).toBeDisabled();
});

test('a click picks, an outside click closes', async ({ page }) => {
  const frame = await open(page);
  const b = btn(frame, 'closed');
  await b.click();
  await frame.locator('[data-state="closed"] [role="option"]', { hasText: 'English' }).click();
  await expect(b.locator('.dd-val')).toHaveText('English');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await b.click();
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  await frame.locator('[data-state="disabled"] > span').click();
  await expect(b).toHaveAttribute('aria-expanded', 'false');
});

test('a long label is cut inside the control', async ({ page }) => {
  const frame = await open(page);
  const b = btn(frame, 'long-label');
  const fits = await b.evaluate(el => { const v = el.querySelector('.dd-val') as HTMLElement; return v.scrollWidth > v.clientWidth && el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().width <= 260; });
  expect(fits).toBe(true);
});

test('the long list stays inside a phone in landscape and scrolls', async ({ page }) => {
  const frame = await open(page, '640x360');
  const b = btn(frame, 'long-list');
  await b.scrollIntoViewIfNeeded();
  await b.click();
  const list = frame.locator('[data-state="long-list"] .dd-list');
  await expect(list).toBeVisible();
  const r = await list.evaluate(el => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, vh: innerHeight, vw: innerWidth, scrolls: el.scrollHeight > el.clientHeight }; });
  expect(r.top).toBeGreaterThanOrEqual(0); expect(r.bottom).toBeLessThanOrEqual(r.vh);
  expect(r.left).toBeGreaterThanOrEqual(0); expect(r.right).toBeLessThanOrEqual(r.vw);
  expect(r.scrolls).toBe(true);
  await b.press('End');
  // Measured against the preview frame's own viewport: the frame can reach below the outer page, and toBeInViewport uses the outer one.
  await expect.poll(() => frame.locator('[data-state="long-list"] [role="option"]:last-child').evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })).toBe(true);
});

test('every declared state verifies with verification on', async ({ page }) => {
  await open(page, '1280x800', true);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(page.locator('[data-status="pass"]')).toHaveCount(8);
});

test('the closed control is 32px high and draws the select chevron from the shared property', async ({ page }) => {
  const frame = await open(page);
  const b = btn(frame, 'closed');
  const box = await b.boundingBox();
  expect(box?.height).toBe(32);
  const { caret, shared, size } = await b.evaluate(el => {
    const probe = document.createElement('i'); probe.style.backgroundImage = 'var(--select-chevron)'; document.body.append(probe);
    const shared = getComputedStyle(probe).backgroundImage; probe.remove();
    const c = el.querySelector('.dd-caret') as HTMLElement;
    return { caret: getComputedStyle(c).backgroundImage, shared, size: getComputedStyle(c).backgroundSize };
  });
  expect(shared).toContain('data:image/svg+xml');
  expect(caret).toBe(shared);
  expect(size).toBe('12px 8px');
  expect(await b.evaluate(el => getComputedStyle(el).fontSize)).toBe('15px');
});

test('with icons the closed control stays 32px with icon, name and chevron; the open list checks only the current row (#1204)', async ({ page }) => {
  const frame = await open(page);
  const b = btn(frame, 'with-icons');
  expect((await b.boundingBox())?.height).toBe(32);
  const order = await b.evaluate(el => ['.dd-ic', '.dd-txt', '.dd-caret'].map(s => (el.querySelector(s) as HTMLElement).getBoundingClientRect().left));
  expect(order[0]).toBeLessThan(order[1]); expect(order[1]).toBeLessThan(order[2]);
  await expect(b.locator('.dd-txt')).toHaveText('Gamepad');
  await btn(frame, 'with-icons-open').click();
  const rows = frame.locator('[data-state="with-icons-open"] [role="option"]');
  await expect(rows).toHaveCount(5);
  await expect(rows.locator('.dd-ic svg')).toHaveCount(5);
  // One icon width in every row (the keyboard drawing too), so the names line up.
  const lefts = await rows.locator('.dd-txt').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
  await expect(frame.locator('[data-state="with-icons-open"] .dd-check:visible')).toHaveCount(1);
  await expect(frame.locator('[data-state="with-icons-open"] [aria-selected="true"] .dd-check')).toBeVisible();
  await expect(frame.locator('[data-state="with-icons-open"] [aria-selected="true"] .dd-txt')).toHaveText('Touch');
});

for (const viewport of ['1280x800', '390x844']) {
  test(`settings language fixture holds eight entries at ${viewport}`, async ({ page }) => {
    await page.goto(`/tools/ui-library/index.html?case=settings-eight-languages&viewport=${viewport}`);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    const frame = page.frameLocator('iframe[title="Production UI preview"]');
    await expect(page.locator('#expectations [data-status=fail]')).toHaveCount(0);
    await expect(page.locator('#expectations [data-state=eight-languages][data-status=pass]')).toHaveCount(1);
    const button = frame.locator('#c-lang .dd-btn');
    await button.click();
    const options = frame.locator('#c-lang [role=option]');
    await expect(options).toHaveText(['German / Deutsch', 'English', 'Spanish / Español', 'Italian / Italiano', 'Polish / Polski', 'French / Français', 'Turkish / Türkçe', 'Danish / Dansk']);
    await button.press('End');
    await expect(button).toHaveAttribute('aria-activedescendant', /-o7$/);
    const list = frame.locator('#c-lang .dd-list');
    // Coordinates inside the preview frame, independent of its offset in the library page.
    const bounds = await list.evaluate(el => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: innerWidth, height: innerHeight };
    });
    expect(bounds.width).toBe(Number(viewport.split('x')[0]));
    expect(bounds.height).toBe(Number(viewport.split('x')[1]));
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(bounds.width);
    expect(bounds.bottom).toBeLessThanOrEqual(bounds.height);
    await button.press('Enter');
    await expect(button.locator('.dd-val')).toHaveText('Danish / Dansk');
    await expect(page.locator('#events')).toContainText('settings.language.fixture: "da"');
    await expect(frame.locator('html')).toHaveAttribute('lang', 'de');
  });
}


for (const viewport of ['1280x800', '390x844', '844x390']) {
  for (const theme of ['day', 'night']) {
    test(`setup-custom dropdowns fit at ${viewport} ${theme}`, async ({ page }, testInfo) => {
      const [width, height] = viewport.split('x').map(Number);
      await page.setViewportSize({ width, height });
      await page.addInitScript(() => window.addEventListener('message', e => {
        if (e.source === window && e.data?.channel === 'wb-ui-library' && e.data.type === 'rendered') Reflect.set(window, '__setupRendered', true);
      }));
      await page.goto(`/tools/ui-library/frame.html?case=setup-custom-rules&verify=off&daytime=${theme === 'night' ? 'night' : 'noon'}`);
      await expect.poll(() => page.evaluate(() => Reflect.get(window, '__setupRendered'))).toBe(true);
      const frame = page;
      const dimensions = await frame.locator('html').evaluate(el => [innerWidth, innerHeight, el.scrollWidth - el.clientWidth]);
      expect(dimensions).toEqual([...viewport.split('x').map(Number), 0]);
      const controls = frame.locator('#m-game .cu [role=combobox]');
      await expect(controls).toHaveCount(11);
      await page.screenshot({ path: testInfo.outputPath('custom-closed.png') });
      for (const button of await controls.all()) {
        await button.evaluate(el => { const panel = el.closest('[role=tabpanel]')!; document.querySelector<HTMLButtonElement>(`[aria-controls="${panel.id}"]`)!.click(); });
        await button.scrollIntoViewIfNeeded();
        await button.click();
        const r = await frame.locator('.dd.open .dd-list').evaluate(el => {
          const b = el.getBoundingClientRect();
          return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: innerWidth, height: innerHeight };
        });
        expect(r.left).toBeGreaterThanOrEqual(0); expect(r.right).toBeLessThanOrEqual(r.width);
        expect(r.top).toBeGreaterThanOrEqual(0); expect(r.bottom).toBeLessThanOrEqual(r.height);
        expect((await button.boundingBox())?.height).toBe(32);
        if (await button.evaluate(el => el.closest('#cu-grav') !== null)) await page.screenshot({ path: testInfo.outputPath('gravity-open.png') });
        await button.press('Escape');
      }
    });
  }
}

test('setup-custom keyboard picks values and Escape closes the list before the setup screen', async ({ page }) => {
  await page.goto('/tools/ui-library/index.html?case=setup-custom-rules&verify=off');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  // Use the production menu keyboard/back handler around the real setup factory.
  await frame.locator('#m-step2').evaluate(async () => {
    const path = '/src/ui/keyboard-nav.ts';
    const { createMenuKeyboard } = await import(/* @vite-ignore */ path) as typeof import('../../src/ui/keyboard-nav');
    const api = window.__wbSetup!;
    const modes = document.createElement('div'); modes.id = 'm-sub'; modes.hidden = true;
    document.getElementById('menu')!.append(modes);
    api.ctx.router.register({ id: 'm-sub', group: 'menu' }, modes);
    const keyboard = createMenuKeyboard(document.getElementById('menu')!, api.ctx.router, () => document.getElementById('m-back')!.click());
    document.addEventListener('keydown', e => { if (e.code === 'Escape') keyboard.menuAction('back'); else keyboard.menuKey(e); });
  });
  let points = frame.locator('#cu-points [role=combobox]');
  await points.focus(); await points.press('ArrowDown'); await points.press('End'); await points.press('Enter');
  points = frame.locator('#cu-points [role=combobox]');
  await expect(points).toContainText('bis 25');
  await expect(points).toBeFocused();
  expect(await frame.locator('#m-step2').evaluate(() => window.__wbSetup!.ctx.session.custom.points)).toBe(25);
  await points.press('Enter'); await points.press('Home'); await points.press('Escape');
  await expect(points).toHaveAttribute('aria-expanded', 'false');
  await expect(points).toBeFocused();
  await expect(frame.locator('#m-step2')).toBeVisible();
  expect(await frame.locator('#m-step2').evaluate(() => window.__wbSetup!.ctx.session.custom.points)).toBe(25);
  await points.press('Escape');
  await expect(frame.locator('#m-step2')).toBeHidden();
});

test('setup input-dropdown rejects the other player’s keyboard and accepts an available device', async ({ page }) => {
  await page.goto('/tools/ui-library/index.html?case=setup-local-two&verify=off');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  let second = frame.locator('#m-slots > .slot').nth(1);
  await second.getByRole('combobox').click();
  await expect(second.getByRole('option', { name: /Gamepad/ })).toHaveAttribute('title', /Controller|Gamepad/);
  const taken = second.getByRole('option', { name: 'WASD', exact: true });
  await expect(taken).toHaveAttribute('aria-disabled', 'true');
  await taken.click({ force: true });
  expect(await frame.locator('#m-step2').evaluate(() => window.__wbSetup!.ctx.session.devs[1])).toBe('arrows');
  await second.getByRole('option', { name: /Maus/ }).click();
  second = frame.locator('#m-slots > .slot').nth(1);
  await expect(second.getByRole('combobox')).toContainText('Maus');
  expect(await frame.locator('#m-step2').evaluate(() => window.__wbSetup!.ctx.session.devs[1])).toBe('mouse');
  await expect(frame.locator('#m-input-conflict')).toBeHidden();
  await expect(frame.locator('#m-play')).toBeEnabled();
});

for (const [width, height] of [[1280, 800], [390, 844], [844, 390]] as const) {
  for (const daytime of ['noon', 'night'] as const) test(`tournament-setup board and dropdowns fit ${width}x${height} ${daytime}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const { openVerifiedFrame } = await import('./verified-frame');
    for (const state of ['default', 'two-players', 'populated', 'long-names', 'sets-open', 'input-open', 'input-conflict']) {
      await openVerifiedFrame(page, 'tournament-setup', state, daytime);
      await expect(page.locator('#cardwrap > #m-tour.cv')).toBeVisible();
      await expect(page.locator('#t-back.pclose')).toBeVisible();
      await expect(page.locator('#m-title')).toHaveText('Lokales Turnier');
      const expected = state === 'two-players' ? 2 : state === 'populated' || state === 'long-names' ? 8 : 4;
      await expect(page.locator('#t-players > .slot:not(.add)')).toHaveCount(expected);
      if (expected === 2) await expect(page.locator('#t-start')).toBeDisabled();
      else await expect(page.locator('#t-start')).toBeEnabled();
      await expect(page.locator('#t-sets [role=option]')).toHaveCount(3);
      await expect(page.locator('#t-sets [data-icon="quest:sets"]')).toHaveCount(4);
      await expect(page.locator('#t-speed > button')).toHaveCount(2);
      await expect(page.locator('#t-format > button')).toHaveCount(2);
      await expect(page.locator('#t-players .rm')).toHaveCount(expected > 2 ? expected : 0);
      for (const remove of await page.locator('#t-players .rm').all()) {
        await expect(remove).toHaveText('Entfernen');
        await expect(remove.locator('..')).toHaveClass('sh');
      }
      expect(await page.locator('html').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      if (state.endsWith('-open')) {
        const list = await page.locator('[role=listbox]:visible').boundingBox();
        expect(list!.x).toBeGreaterThanOrEqual(0); expect(list!.y).toBeGreaterThanOrEqual(0);
        expect(list!.x + list!.width).toBeLessThanOrEqual(width); expect(list!.y + list!.height).toBeLessThanOrEqual(height);
      }
    }
  });
}

test('tournament-setup sets and device dropdowns pick with keys; add and remove retain the minimum', async ({ page }) => {
  await page.goto('/tools/ui-library/index.html?case=tournament-setup&verify=off&viewport=390x844');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  const sets = frame.locator('#t-sets [role=combobox]');
  await sets.press('Enter'); await sets.press('End'); await sets.press('Enter');
  await expect(sets).toContainText('Best of 5');
  const device = frame.locator('#t-slot-device-0 [role=combobox]');
  await device.press('Enter'); await device.press('Home'); await device.press('Enter');
  await expect(frame.locator('#t-slot-device-0 [role=combobox]')).toContainText('Maus');
  const players = frame.locator('#t-players > .slot:not(.add)');
  await frame.locator('#t-players .rm').last().click(); await frame.locator('#t-players .rm').last().click();
  await expect(players).toHaveCount(2); await expect(frame.locator('#t-start')).toBeDisabled();
  await frame.locator('#t-players .add').click();
  await expect(players).toHaveCount(3); await expect(frame.locator('#t-start')).toBeEnabled();
});


for (const [screen, id, state, root, chip, dropdown] of [
  ['solo', 'setup-custom-rules', 'custom-rules', '#m-step2', '#cu-deuce', '#cu-touch'],
  ['tournament', 'tournament-rules-popup', 'open', '#t-rules-pop', '#tcu-deuce', '#tcu-touch'],
  ['online', 'online-lobby', 'custom-rules', '#m-online', '#olcu-deuce', '#olcu-touch'],
] as const) {
  test(`${screen} custom rules keep scroll and focus after chip and dropdown picks`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 390 });
    await openVerifiedFrame(page, id, state);
    // The longer Basic panel makes a reset to the top unmistakable.
    await page.locator(`${root} [role=tab][data-tab=basic]`).click();
    const scroll = () => page.locator(root).evaluate(el => {
      const positions: number[] = [];
      for (let node: HTMLElement | null = el as HTMLElement; node; node = node.parentElement) positions.push(node.scrollTop);
      // The tournament popup scrolls its body inside the root.
      if (el.querySelector('.board-body')) positions.push(el.querySelector('.board-body')!.scrollTop);
      return positions;
    });
    const button = page.locator(`${chip} button`).last();
    await button.scrollIntoViewIfNeeded();
    await button.focus();
    const before = await scroll();
    expect(Math.max(...before), 'chip starts more than 100 px from the top').toBeGreaterThan(100);
    console.log('SCROLL-START', screen, 'chip', Math.max(...before));
    await button.click();
    expect(await scroll(), 'chip keeps every scroll offset').toEqual(before);
    await expect(button).toBeFocused();
    await expect(button).toHaveClass(/on/);

    const select = page.locator(`${dropdown} [role=combobox]`);
    await select.scrollIntoViewIfNeeded();
    await select.focus();
    await select.press('Enter');
    await select.press('End');
    const beforeDropdown = await scroll();
    expect(Math.max(...beforeDropdown), 'dropdown starts more than 100 px from the top').toBeGreaterThan(100);
    console.log('SCROLL-START', screen, 'dropdown', Math.max(...beforeDropdown));
    await select.press('Enter');
    expect(await scroll(), 'dropdown keeps every scroll offset').toEqual(beforeDropdown);
    await expect(select).toBeFocused();
    await expect(select).toHaveAttribute('aria-expanded', 'false');
  });
}
