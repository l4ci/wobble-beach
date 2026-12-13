import { expect, test, type Page } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';
import type {} from '../../tools/ui-library/cases/chrome';

async function localBoard(page: Page) {
  const frame = await openCase(page, 'game-over-buttons', { query: 'verify=off' });
  const fixture = page.frames().find(f => f.url().includes('frame.html'))!;
  await fixture.evaluate(() => {
    window.__gameOverFixture!.set('bot', 'play');
    const opener = document.createElement('button');
    opener.id = 'opener'; opener.textContent = 'opener'; document.body.prepend(opener); opener.focus();
  });
  const phase = (mode: 'bot' | '2p' | 'tournament', phase: string) => fixture.evaluate(({ mode, phase }) => window.__gameOverFixture!.set(mode, phase), { mode, phase });
  return { frame, fixture, phase };
}

for (const state of ['keyboard-open', 'pointer-open']) test(`local result board #2240: catalog ${state}`, async ({ page }) => {
  await openVerifiedFrame(page, 'game-over-buttons', state);
});

for (const mode of ['bot', '2p', 'tournament'] as const) test(`local result board #2240: ${mode} focuses its first action on every opening and wraps Tab both ways`, async ({ page }) => {
  const { frame, fixture, phase } = await localBoard(page);
  await page.keyboard.press('Shift');
  await phase(mode, 'over');
  const first = mode === 'tournament' ? '#go-plan' : '#go-new';
  const last = mode === 'tournament' ? '#go-plan' : '#go-exit';
  await expect(frame.locator(first)).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(frame.locator(last)).toBeFocused();
  await page.keyboard.press('Tab'); await expect(frame.locator(first)).toBeFocused();
  if (mode !== 'tournament') {
    await page.keyboard.press('Tab'); await expect(frame.locator(last)).toBeFocused();
    await page.keyboard.press('Tab'); await expect(frame.locator(first)).toBeFocused();
  }
  await fixture.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Tab'); await expect(frame.locator(first)).toBeFocused();
  await phase(mode, 'play');
  await expect(frame.locator('#opener')).toBeFocused();
  await phase(mode, 'over');
  await expect(frame.locator(first)).toBeFocused();
});

test('local result board #2240: pointer opening keeps focus outside, then Tab enters from the court', async ({ page }) => {
  const { frame, fixture, phase } = await localBoard(page);
  await page.keyboard.press('Shift');
  await fixture.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await phase('bot', 'over');
  await expect(frame.locator('#opener')).toBeFocused();
  await fixture.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Tab'); await expect(frame.locator('#go-new')).toBeFocused();
});

test('local result board #2240: Tab includes the production toolbar and yields to covering layers and unrelated focus', async ({ page }) => {
  const { frame, fixture, phase } = await localBoard(page);
  await fixture.evaluate(async () => {
    const path = '/src/ui/components/app-controls.ts';
    const { mountAppControls } = await import(path);
    mountAppControls(document.body, { actions: { showSettings() {} } }).update({ visible: true });
  });
  await page.keyboard.press('Shift'); await phase('bot', 'over');
  for (const id of ['go-exit', 'menubtn', 'settings-button', 'go-new']) {
    await page.keyboard.press('Tab'); await expect(frame.locator(`#${id}`)).toBeFocused();
  }
  await page.keyboard.press('Shift+Tab'); await expect(frame.locator('#settings-button')).toBeFocused();
  // Dispatch a cancelable Tab to observe whether the board claims it, without browser navigation moving focus.
  expect(await fixture.evaluate(() => {
    document.getElementById('opener')!.focus();
    return document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  })).toBe(true);
  for (const layer of ['menu', 'dialog']) {
    expect(await fixture.evaluate(layer => {
      document.getElementById('go-new')!.focus();
      const cover = layer === 'menu' ? document.getElementById('menu')! : document.createElement('div');
      if (layer === 'menu') cover.classList.remove('hidden');
      else { cover.setAttribute('role', 'dialog'); cover.setAttribute('aria-modal', 'true'); document.body.append(cover); }
      const free = document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      if (layer === 'menu') cover.classList.add('hidden'); else cover.remove();
      return free;
    }, layer)).toBe(true);
  }
});
