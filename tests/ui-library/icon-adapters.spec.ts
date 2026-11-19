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
