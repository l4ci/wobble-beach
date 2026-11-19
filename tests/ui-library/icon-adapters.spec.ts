import { expect, test } from '@playwright/test';

test('every registered icon loads and paints through DOM and canvas adapters', async ({ page }) => {
  await page.goto('/tools/ui-library/index.html?case=icon-set&verify=off');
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
  await page.goto('/tools/ui-library/index.html?case=registry-devices&view=whole');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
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
