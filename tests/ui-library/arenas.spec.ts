import { expect, test } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';
import { ARENAS } from '../../src/config/arenas';
import { DAYTIMES } from '../../src/config/sky';
import { GIMMICKS } from '../../src/fx/gimmicks/table';
import { VISITORS } from '../../tools/ui-library/cases/canvas.decl';

test('arena catalog draws every setting in every light', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-arenas', 'beach-dawn', 'noon');
  const sheets = page.locator('canvas[data-arena][data-drawn]');
  await expect(sheets).toHaveCount(ARENAS.length * DAYTIMES.length);
  const images = await sheets.evaluateAll((nodes) => new Set(nodes.map((el) => (el as HTMLCanvasElement).toDataURL())).size);
  expect(images).toBe(ARENAS.length * DAYTIMES.length);
});

test('visitor catalog covers the full production spawn table', async ({ page }) => {
  expect([...VISITORS].sort()).toEqual(Object.keys(GIMMICKS).sort());
  await openVerifiedFrame(page, 'canvas-visitors', 'crab', 'noon');
  const drawings = page.locator('canvas[data-visitor][data-drawn]');
  await expect(drawings).toHaveCount(VISITORS.length);
  const empty = await drawings.evaluateAll(nodes => nodes.flatMap(node => {
    const canvas = node as HTMLCanvasElement;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const colors = new Uint32Array(pixels.data.buffer);
    return colors.some(color => color !== colors[0]) ? [] : [canvas.dataset.visitor];
  }));
  expect(empty).toEqual([]);
});

test('arena catalog and visitor catalog are discoverable alongside achievement artwork', async ({ page }) => {
  await openCase(page, 'canvas-visitors');
  // The new library groups artwork under Assets. Check the real navigation in either library.
  const groups = await page.locator('#case-list h3, #case-list [data-case-id]').evaluateAll(nodes => {
    const byId: Record<string, string> = {};
    let heading = '';
    for (const node of nodes) {
      const id = node.getAttribute('data-case-id');
      if (id) byId[id] = heading;
      else heading = node.textContent ?? '';
    }
    return byId;
  });
  const artwork = groups['registry-achievements'];
  expect(artwork).toBeTruthy();
  expect(groups['canvas-arenas']).toBe(artwork);
  expect(groups['canvas-visitors']).toBe(artwork);
});
