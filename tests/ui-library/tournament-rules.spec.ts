import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

// #1667 T2: the tournament setup's Custom rules popup (AC-1, AC-2, AC-9, AC-11). The `rules-custom` state turns Custom on
// with points 21 and Moon gravity, so the popup opens on a changed rule set.
const LOCALES = ['da', 'de', 'en', 'es', 'fr', 'it', 'pl', 'tr'] as const;
const VIEWPORTS = [[320, 568], [390, 844], [844, 390]] as const;

async function open(page: Page, locale = 'de', [width, height]: readonly [number, number] = [1280, 800]): Promise<void> {
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'tournament-setup', 'rules-custom', 'noon', { locale });
}

const settled = (page: Page, selector: string) => page.locator(selector).evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));

/** Picks `label` in the dropdown that `host` holds. */
async function pick(page: Page, host: string, label: string): Promise<void> {
  await page.locator(`${host} [role=combobox]`).click();
  await page.locator(`${host} [role=option]`, { hasText: label }).click();
}

test('change rules opens the popup with the seventeen rules; a change shows at once in the pill line', async ({ page }) => {
  await open(page);
  const edit = page.getByRole('button', { name: 'Regeln ändern' });
  await expect(edit, 'expected the change-rules button on the pill line').toBeVisible();
  await edit.click();
  const dialog = page.getByRole('dialog', { name: 'Regeln' });
  await expect(dialog, "expected dialog 'Regeln' to be visible").toBeVisible();
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
  // The same seventeen controls as the solo setup: speed, sets, points, lead, gravity, ball, touches, net height, bounce, wobble size, golden point, time limit, catch-up, speed-up rally, jump power, arena and time of day.
  await expect(dialog.locator('.card-row')).toHaveCount(17);
  await expect(dialog.locator('[role=combobox]')).toHaveCount(12);
  await expect(dialog.locator('#tcu-deuce .strip-opt')).toHaveCount(2);
  await expect(dialog.locator('#tcu-points [role=combobox]')).toContainText('bis 21');
  await pick(page, '#tcu-points', 'bis 10');
  await expect(page.locator('#t-pills .pill').nth(2), "expected pill 'bis 10'").toHaveText(/bis 10/);
  await expect(page.locator('#t-pills .pill').nth(2)).toHaveClass(/changed/);
  // Focus stays on the control after the redraw, inside the popup.
  await expect(page.locator('#tcu-points [role=combobox]')).toBeFocused();
  // The changed mark is not colour only: a screen reader hears it, and a shape marks it.
  await expect(page.locator('#t-pills .pill.changed .sr-only').first()).toHaveText(/geändert/);
});

test('the popup traps focus, closes on Escape and the X, and returns focus to the button that opened it', async ({ page }) => {
  await open(page);
  const edit = page.locator('#t-rules-edit');
  await edit.click();
  const dialog = page.locator('#t-rules-pop');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#t-rules-close')).toBeFocused();
  // Everything else on the setup is inert while the popup is open.
  // Everything behind it, Start tournament included, sits in an inert subtree.
  expect(await page.locator('#m-tour > :not(#t-rules-pop)').evaluateAll(els => els.every(el => (el as HTMLElement).inert))).toBe(true);
  expect(await page.locator('#t-start').evaluate(el => el.closest('[inert]') !== null)).toBe(true);
  // Tab cycles inside the popup in both directions.
  const inside = () => page.evaluate(() => document.getElementById('t-rules-pop')!.contains(document.activeElement));
  for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); expect(await inside(), `Tab ${i + 1} stays inside`).toBe(true); }
  for (let i = 0; i < 12; i++) { await page.keyboard.press('Shift+Tab'); expect(await inside(), `Shift+Tab ${i + 1} stays inside`).toBe(true); }
  // Escape on an open rule list closes only the list; a second Escape closes the popup.
  await page.locator('#tab-tcu-environment').click();
  await page.locator('#tcu-grav [role=combobox]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#tcu-grav [role=listbox]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#tcu-grav [role=listbox]')).toBeHidden();
  await expect(page.locator('#tcu-grav [role=combobox]')).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
  await expect(edit).toHaveAttribute('aria-expanded', 'false');
  expect(await page.locator('#m-tour > *').evaluateAll(els => els.some(el => (el as HTMLElement).inert))).toBe(false);
  // The X closes it as well.
  await edit.click();
  await page.locator('#t-rules-close').click();
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
});

test('below 15 points the setup says this tournament pays no tournament prize; at 15 and with Standard the hint goes', async ({ page }) => {
  await open(page);
  const hint = page.locator('#t-noprize');
  await expect(hint).toBeHidden();
  await page.locator('#t-rules-edit').click();
  await pick(page, '#tcu-points', 'bis 10');
  await page.keyboard.press('Escape');
  await expect(hint, "expected hint 'no tournament prize' to be visible").toBeVisible();
  await expect(hint).toHaveText(/keinen Turnierpreis/);
  await page.locator('#t-rules-edit').click();
  await pick(page, '#tcu-points', 'bis 15');
  await page.keyboard.press('Escape');
  await expect(hint).toBeHidden();
  await page.locator('#t-rules-edit').click();
  await pick(page, '#tcu-points', 'bis 5');
  await page.keyboard.press('Escape');
  await expect(hint).toBeVisible();
  await page.locator('#t-rules .strip-opt').first().click();   // Standard
  await expect(hint).toBeHidden();
  await expect(page.locator('#t-rules-edit')).toBeHidden();
});

// #2670: with three players in single elimination one seat has a bye, so the champion can end with one won match and no award.
test('three players in single elimination: the setup says the prize needs two wins; double elimination or a fourth player: no hint', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openVerifiedFrame(page, 'tournament-setup', 'award-hint', 'noon', { locale: 'de' });
  const hint = page.locator('#t-award-hint');
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText('Der Turnierpreis braucht 2 Siege. Ein Freilos zählt nicht.');
  await page.locator('#t-format .strip-opt').nth(1).click();   // Double
  await expect(hint).toBeHidden();
  await page.locator('#t-format .strip-opt').first().click();   // Single
  await expect(hint).toBeVisible();
  await page.locator('#t-players > .slot.add').click();   // four players: no bye
  await expect(page.locator('#t-players > .slot:not(.add)')).toHaveCount(4);
  await expect(hint).toBeHidden();
});

test('the award hint stays inside the card at 320x568 in all 8 languages', async ({ page }) => {
  test.setTimeout(120_000);
  for (const locale of LOCALES) {
    await page.setViewportSize({ width: 320, height: 568 });
    await openVerifiedFrame(page, 'tournament-setup', 'award-hint', 'noon', { locale });
    const hint = page.locator('#t-award-hint');
    await hint.scrollIntoViewIfNeeded();
    const facts = await hint.evaluate(el => {
      const box = el.getBoundingClientRect(), card = document.getElementById('m-tour')!.getBoundingClientRect();
      return { inside: box.left >= card.left - 0.5 && box.right <= card.right + 0.5, wide: el.scrollWidth > el.clientWidth + 1, text: el.textContent ?? '' };
    });
    expect(facts.inside, `${locale}: hint inside the card`).toBe(true);
    expect(facts.wide, `${locale}: hint text not cut`).toBe(false);
    expect(facts.text, `${locale}: hint names the two wins`).toContain('2');
  }
});

test('setup, hint and popup fit 320x568, 390x844 and 844x390 in all 8 languages without a cut control', async ({ page }) => {
  test.setTimeout(240_000);
  for (const locale of LOCALES) for (const size of VIEWPORTS) {
    const where = `${locale} ${size.join('x')}`;
    await open(page, locale, size);
    // Points 10: the hint shows too.
    await page.evaluate(() => { const api = Reflect.get(window, '__wbSetup') as { ctx: { session: { custom: { points: number } } }; render(): void }; api.ctx.session.custom.points = 10; api.render(); });
    for (const selector of ['#t-rules .strip-opt', '#t-pills .pill', '#t-rules-edit', '#t-noprize', '#t-format .strip-opt']) {
      for (const node of await page.locator(selector).all()) {
        await node.scrollIntoViewIfNeeded();
        const box = (await node.boundingBox())!;
        const card = (await page.locator('#m-tour').boundingBox())!;
        expect(box.x >= card.x - 0.5 && box.x + box.width <= card.x + card.width + 0.5, `${where}: ${selector} inside the card`).toBe(true);
      }
    }
    await page.locator('#t-rules-edit').click();
    await settled(page, '#t-rules-pop');
    await page.mouse.move(0, 0);   // a help button that scrolls under the resting mouse opens its tip over the rows
    const facts = await page.locator('#t-rules-pop .board').evaluate(el => {
      const box = el.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
      const body = el.querySelector<HTMLElement>('.board-body')!;
      return { inside: box.left >= 0 && box.top >= 0 && box.right <= vw + 0.5 && box.bottom <= vh + 0.5, wide: body.scrollWidth > body.clientWidth + 1 };
    });
    expect(facts.inside, `${where}: popup inside the viewport`).toBe(true);
    expect(facts.wide, `${where}: popup body has no sideways scroll`).toBe(false);
    for (const control of await page.locator('#t-rules-pop :is([role=combobox], .strip-opt, .swt, .pclose)').all()) {
      await control.evaluate(el => { const panel = el.closest('[role=tabpanel]'); if (panel) document.querySelector<HTMLButtonElement>(`[aria-controls="${panel.id}"]`)!.click(); });
      // The way the arrow keys and the gamepad scroll: a control behind the tab bar comes out below it.
      await control.evaluate(el => { el.scrollIntoView({ block: 'nearest' }); });
      await expect(control, `${where}: control in view`).toBeInViewport({ ratio: 1 });
      expect(await control.evaluate(el => {
        const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return el.contains(hit) ? '' : `${el.closest('[id]')?.id} at ${Math.round(r.top)}-${Math.round(r.bottom)} is under ${hit?.closest('[id]')?.id} .${hit?.className}`;
      }), `${where}: control hit target`).toBe('');
    }
    expect(await page.locator('#t-rules-pop-title').evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${where}: popup title not cut`).toBe(true);
    for (const label of await page.locator('#t-rules-pop .rl').all()) {
      expect(await label.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${where}: rule label not cut`).toBe(true);
    }
  }
});

// A locked rule option (the pause, a running bracket) takes the keyboard focus but never writes: pointer-events:none only stops the
// mouse, so Enter and Space reached the pick handler before.
test('Enter and Space on a locked rule chip in the pause leave the rules unchanged', async ({ page }) => {
  await openVerifiedFrame(page, 'setup-paused', 'custom-locked');
  type Api = { ctx: { session: { custom: { on: boolean }; setsMode: number; turbo: boolean; level: number } } };
  const rules = () => page.evaluate(() => { const s = (Reflect.get(window, '__wbSetup') as Api).ctx.session; return JSON.stringify([s.custom, s.setsMode, s.turbo, s.level]); });
  const before = await rules();
  for (const host of ['#c-rules', '#cu-deuce']) {
    const chips = page.locator(`${host}.locked .strip-opt`);
    await expect(chips).toHaveCount(2);
    for (const key of ['Enter', 'Space']) {
      for (let i = 0; i < 2; i++) { await chips.nth(i).focus(); await page.keyboard.press(key); }
      expect(await rules(), `${host} ${key}`).toBe(before);
    }
  }
  // Sets, Tempo and the bot level are locked strips of the same kind (shown with Custom off).
  await page.evaluate(() => { const api = Reflect.get(window, '__wbSetup') as Api & { render(): void }; api.ctx.session.custom.on = false; api.render(); });
  const standard = await rules();
  for (const host of ['#c-sets', '#c-speed', '#c-diff']) {
    const chips = page.locator(`${host}.locked .strip-opt`);
    const n = await chips.count();
    expect(n, host).toBeGreaterThan(1);
    for (const key of ['Enter', 'Space']) {
      for (let i = 0; i < n; i++) { await chips.nth(i).focus(); await page.keyboard.press(key); }
      expect(await rules(), `${host} ${key}`).toBe(standard);
    }
  }
});

// The catalog states this slice adds or moves: the popup, the bracket step of a Custom run (T1 review), the solo Custom rows now
// drawn by the shared controls (open, locked, paused) and the pill line with its changed mark.
const STATES: readonly (readonly [string, readonly string[]])[] = [
  ['tournament-rules-popup', ['open', 'changed', 'no-prize-hint', 'long-locale']],
  ['setup-tournament-match', ['tournament-match', 'custom-run-locked']],
  ['tournament-setup', ['rules-standard', 'rules-custom']],
  ['setup-custom-rules', ['environment-tab', 'special-tab', 'rule-help', 'changed-tabs', 'custom-rules', 'points-open', 'gravity-open', 'locked-controls']],
  ['setup-paused', ['paused-resume', 'locked-hint', 'custom-locked']],
  ['rule-pills', ['all-standard', 'some-changed', 'long-locale']],
];
for (const [id, states] of STATES) for (const state of states) {
  test(`catalog state ${id} · ${state} verifies`, async ({ page }) => { await openVerifiedFrame(page, id, state); });
}

test('arena and time of day appear in the shared rule editor and tournament summary', async ({ page }) => {
  await open(page, 'en', [390, 844]);
  await page.locator('#t-rules-edit').click();
  await page.locator('#tab-tcu-environment').click();
  await expect(page.locator('#tcu-arena [role=option]')).toHaveCount(10);
  await expect(page.locator('#tcu-daytime [role=option]')).toHaveCount(7);
  await pick(page, '#tcu-arena', 'Snow Mountain');
  await pick(page, '#tcu-daytime', 'Dusk');
  await expect(page.locator('#t-pills')).toContainText('Snow Mountain');
  await expect(page.locator('#t-pills')).toContainText('Dusk');
});
