import { openCase as navigateCase } from './open-case';
import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

test('every registered icon loads and paints through DOM and canvas adapters', async ({ page }) => {
  await navigateCase(page, 'icon-set', { query: '&verify=off' });
  const results = await page.evaluate(async () => {
    const idsPath = '/src/config/icon-ids.ts', domPath = '/src/ui/components/icon.ts', canvasPath = '/src/render/icons/canvas.ts';
    const { ICON_IDS } = await import(idsPath);
    const { icon } = await import(domPath);
    const { prepareCanvasIcon, drawCanvasIcon } = await import(canvasPath);
    const registries = await Promise.all(['achievement', 'device', 'rule', 'cosmetic', 'mark', 'reaction', 'flag', 'stat', 'quest'].map(async group => {
      const path = `/src/render/icons/${group}-registry.ts`;
      return (await import(path)).registry;
    }));
    const registry = Object.assign({}, ...registries);
    const results: { id: string; painted: boolean; accessible: boolean }[] = [];
    for (const id of ICON_IDS as string[]) {
      const element = document.createElement('div');
      element.innerHTML = icon(id, registry, { label: `Icon ${id}` });
      const image = await prepareCanvasIcon(id, registry);
      const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 32;
      const context = canvas.getContext('2d')!;
      drawCanvasIcon(context, image, 0, 0, 32, id.startsWith('flag:') ? 24 : 32);
      const pixels = context.getImageData(0, 0, 32, 32).data;
      results.push({ id, painted: pixels.some((alpha, index) => index % 4 === 3 && alpha > 0),
        accessible: !!element.querySelector(`[aria-label="Icon ${id}"],img[alt="Icon ${id}"]`) });
    }
    return results;
  });
  expect(results.length).toBeGreaterThan(0);
  for (const result of results) expect(result, result.id).toEqual({ id: result.id, painted: true, accessible: true });
});

test('device chips inherit light, dark, hover and disabled CSS ink and keep literal accessible labels', async ({ page }) => {
  await navigateCase(page, 'registry-devices', { query: '&view=whole' });
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  const labels = ['Light mouse', 'Dark keyboard', 'Hover gamepad', 'Disabled touch', '<img src=x onerror="attack()"> & Tilt'];
  await frame.locator('#library-specimen').evaluate(async (root, labels) => {
    const chipsPath = '/src/ui/components/chips.ts', devicesPath = '/src/ui/components/device-icons.ts';
    const { chips } = await import(chipsPath), { deviceIcon } = await import(devicesPath);
    const style = document.createElement('style');
    // These fixture surfaces give each inherited CSS state a distinct measurable ink.
    // The drawing and controls themselves come from the production factories.
    style.textContent = `
      #adapter-light .chip { color:rgb(29,35,64); background:rgb(255,255,255) }
      #adapter-dark .chip { color:rgb(255,255,255); background:rgb(32,50,79) }
      #adapter-hover .chip { color:rgb(29,35,64) }
      #adapter-hover .chip:hover { color:rgb(154,43,18) }
      #adapter-disabled .chip:disabled { color:rgb(93,107,122) }
    `;
    root.append(style);
    for (const [index, state] of ['light', 'dark', 'hover', 'disabled', 'literal'].entries()) {
      const host = document.createElement('div'); host.id = `adapter-${state}`; host.className = 'chips';
      root.append(host);
      chips(host, [{ value: 'choice', label: labels[index], icon: deviceIcon(['mouse', 'wasd', 'gamepad', 'touch', 'tilt'][index]),
        disabled: state === 'disabled' }], null, () => {});
    }
  }, labels);
  for (const [state, label, ink] of [
    ['light', labels[0], 'rgb(29, 35, 64)'], ['dark', labels[1], 'rgb(255, 255, 255)'],
    ['hover', labels[2], 'rgb(154, 43, 18)'], ['disabled', labels[3], 'rgb(93, 107, 122)'],
  ]) {
    const button = frame.locator(`#adapter-${state}`).getByRole('button', { name: label, exact: true });
    if (state === 'hover') await button.hover();
    if (state === 'disabled') await expect(button).toBeDisabled();
    await expect(button).toHaveCSS('color', ink);
    await expect(button.locator('svg')).toHaveCSS('color', ink);
    await expect(button.locator('svg')).toHaveCSS('stroke', ink);
    await expect(button.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    await expect(button.getByRole('img')).toHaveCount(0);
  }
  const literal = frame.locator('#adapter-literal').getByRole('button', { name: labels[4], exact: true });
  await expect(literal).toHaveText(labels[4]);
  await expect(literal.locator('img, script, [onerror]')).toHaveCount(0);
  await expect(literal.locator('svg')).toHaveCount(1);
});

test('device chip boxes retain height and normalize former emoji advances', async ({ page, browserName }) => {
  await navigateCase(page, 'registry-devices', { query: '&verify=off' });
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  const measurements = await frame.locator('.chip').evaluateAll(buttons => buttons.map((button, index) => {
    const oldEmoji = ['🖱', '⌨', '⌨', '🎮', '👆', '📐'][index];
    const original = button.cloneNode(true) as HTMLElement;
    original.textContent = `${oldEmoji} ${button.textContent!.trim()}`;
    button.parentElement!.append(original);
    const base = original.getBoundingClientRect(), branch = button.getBoundingClientRect();
    original.remove();
    const drawing = button.querySelector('svg')!.getBoundingClientRect(), text = document.createRange();
    text.selectNodeContents([...button.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())!);
    return { label: button.textContent!.trim(), drawingWidth: drawing.width, gap: text.getBoundingClientRect().left - drawing.right, base: { width: base.width, height: base.height }, branch: { width: branch.width, height: branch.height } };
  }));
  expect(measurements).toHaveLength(6);
  await test.info().attach('device-chip-boxes', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' });
  const keyboard = (label: string) => ['WASD', '← ↑ →'].includes(label);
  const otherGap = measurements.find(item => !keyboard(item.label))!.gap;
  for (const item of measurements) {
    expect(item.branch.height, item.label).toBe(item.base.height);
    // The 15px keyboard drawing is wider than its old 8.8px text slot (#2020): the chip grows by the overhang, so the label keeps the icon gap of the other chips.
    const delta = keyboard(item.label) ? 15 * .206666667 : browserName === 'webkit' ? -2 : 0;
    expect(item.branch.width - item.base.width, item.label).toBeCloseTo(delta, 0);
    expect(item.gap, item.label).toBeCloseTo(otherGap, 0);
    if (keyboard(item.label)) expect(item.drawingWidth).toBe(15);
  }
});

for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }]) {
  test(`running rule rows use explicit line heights at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openVerifiedFrame(page, 'pause-overview', 'custom-rules');
    await expect(page.locator('.pause-rules .inline-icon').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    // panel-lift scales the card from .96 to 1 with an overshoot; a box read during it gives 24.9x px for a 25 px row.
    await page.locator('.pause-rules').evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished)));
    const measurements = await page.locator('.pause-rules').evaluate(root => {
      const original = root.cloneNode(true) as HTMLElement;
      original.style.cssText = `position:absolute;left:-2000px;top:0;width:${root.getBoundingClientRect().width}px`;
      original.querySelectorAll('.inline-icon').forEach((icon, index) => icon.replaceWith(document.createTextNode(['🚀', '🌙', '🏀'][index]!)));
      root.parentElement!.append(original);
      const measure = (node: Element) => ({ height: node.getBoundingClientRect().height, lines: [...node.querySelectorAll('dd')].map(dd => dd.getBoundingClientRect().height) });
      const result = { base: measure(original), branch: measure(root), iconLines: [...root.querySelectorAll('dd:has(.inline-icon)')].map(dd => ({ lineHeight: getComputedStyle(dd).lineHeight, minHeight: getComputedStyle(dd).minHeight, fontSize: Number.parseFloat(getComputedStyle(dd).fontSize), height: dd.getBoundingClientRect().height })) };
      original.remove();
      return result;
    });
    await test.info().attach('running-rule-boxes', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' });
    expect(measurements.iconLines).toHaveLength(3);
    for (const line of measurements.iconLines) {
      expect(line.lineHeight).toBe(`${line.fontSize + 10}px`);
      expect(line.minHeight).toBe(`${line.fontSize + 10}px`);
      expect(line.height).toBeGreaterThanOrEqual(line.fontSize + 10);
      expect(line.height).toBeLessThanOrEqual(line.fontSize + 10.5);
    }
  });
}

test('rule chip boxes retain height and normalize former emoji advances', async ({ page, browserName }) => {
  await navigateCase(page, 'registry-devices', { query: '&verify=off' });
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  const measurements = await frame.locator('#library-specimen').evaluate(async host => {
    const rulesPath = '/src/ui/components/rule-icons.ts', chipsPath = '/src/ui/components/chips.ts';
    const { ruleLabel } = await import(rulesPath);
    const { renderChipLabel } = await import(chipsPath);
    return [
      ['menu.setup.custom', '🛠'], ['menu.setup.speed.0', '🐢'], ['menu.setup.speed.2', '⚡'],
      ['menu.setup.speed.3', '🚀'], ['menu.setup.gravity.moon', '🌙'], ['menu.setup.gravity.jupiter', '🪐'],
      ['menu.setup.ball.huge', '🏀'], ['menu.setup.ball.mini', '🫧'],
    ].map(([key, emoji]) => {
      const option = ruleLabel(key), button = document.createElement('button'); button.className = 'chip';
      renderChipLabel(button, option); host.append(button);
      const original = button.cloneNode(true) as HTMLElement; original.textContent = `${emoji} ${option.label}`; host.append(original);
      const base = original.getBoundingClientRect(), branch = button.getBoundingClientRect();
      original.remove(); button.remove();
      return { key, base: { width: base.width, height: base.height }, branch: { width: branch.width, height: branch.height } };
    });
  });
  expect(measurements).toHaveLength(8);
  await test.info().attach('rule-chip-boxes', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' });
  for (const item of measurements) {
    expect(item.branch.height, item.key).toBe(item.base.height);
    // WebKit's old Apple emoji advance is 2px wider than Chromium's; SVG uses one fixed box.
    expect(item.branch.width - item.base.width, item.key).toBeCloseTo(browserName === 'webkit' ? -2 : 0, 0);
  }
});

for (const [state, keyClass] of [['keyboard', 'kbonly'], ['gamepad', 'padonly'], ['tilt', 'tiltonly']] as const) {
  test(`control hint keeps the former text-space gap (${state})`, async ({ page }) => {
    await openVerifiedFrame(page, 'control-hint', state);
    const keys = page.locator('#ctrlhint .key:has(.inline-icon):visible');
    await expect(keys).toHaveCount(2);
    await expect(keys.first().locator('svg')).toBeVisible();
    await expect(keys.last().locator('svg')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const geometry = await keys.evaluateAll(elements => elements.map(key => {
      const icon = key.querySelector('.inline-icon')!;
      const label = [...key.childNodes].find(node => node !== icon && node.textContent!.trim())!;
      const range = document.createRange();
      range.selectNodeContents(label);
      if (label.nodeType === Node.TEXT_NODE) range.setStart(label, label.textContent!.search(/\S/));
      const style = getComputedStyle(key), context = document.createElement('canvas').getContext('2d')!;
      context.font = style.font;
      return {
        hintClass: key.closest('#ctrlhint')!.className, keyClass: key.parentElement!.className,
        iconBox: icon.getBoundingClientRect().toJSON(), textBox: range.getBoundingClientRect().toJSON(),
        label: label.textContent, fontStatus: document.fonts.status,
        gap: range.getBoundingClientRect().left - icon.getBoundingClientRect().right,
        spaceAdvance: context.measureText(' ').width, fontSize: Number.parseFloat(style.fontSize), cssGap: style.columnGap,
      };
    }));
    await test.info().attach('control-hint-gaps', { body: JSON.stringify(geometry), contentType: 'application/json' });
    for (const item of geometry) {
      expect(item.keyClass, 'measure the requested device state, not the initial keyboard fixture').toBe(`keys ${keyClass}`);
      expect(item.iconBox.width, 'the measured icon must have a rendered box').toBeGreaterThan(0);
      expect(item.iconBox.height, 'the measured icon must have a rendered box').toBeGreaterThan(0);
      expect(item.cssGap).toBe(`${item.fontSize / 4}px`);
      // A quarter-em word gap follows the text size; native space metrics vary slightly by font.
      expect(item.gap).toBeCloseTo(item.spaceAdvance, 0);
    }
  });
}
