import { expect, test } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';
import { ARENAS } from '../../src/config/arenas';
import { DAYTIMES } from '../../src/config/sky';
import { GIMMICKS } from '../../src/fx/gimmicks/table';
import { ACTOR_STATES, VISITORS } from '../../tools/ui-library/cases/canvas.decl';

test('arena catalog draws every setting in every light', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-arenas', 'beach-dawn', 'noon');
  const sheets = page.locator('canvas[data-arena][data-drawn]');
  await expect(sheets).toHaveCount(ARENAS.length * DAYTIMES.length);
  const images = await sheets.evaluateAll((nodes) => new Set(nodes.map((el) => (el as HTMLCanvasElement).toDataURL())).size);
  expect(images).toBe(ARENAS.length * DAYTIMES.length);
});

test('actor catalog paints each actor into its arena', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-arena-actors', ACTOR_STATES[0]!, 'noon');
  const sheets = page.locator('canvas[data-arena-actor][data-drawn]');
  await expect(sheets).toHaveCount(ACTOR_STATES.length);
  expect(ACTOR_STATES.length).toBeGreaterThanOrEqual(9);
  const images = await sheets.evaluateAll((nodes) => new Set(nodes.map((el) => (el as HTMLCanvasElement).toDataURL())).size);
  expect(images).toBe(ACTOR_STATES.length);
});

test('edge catalog fades the scene into the page without a line at the art edge', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-arena-edges', ARENAS[0]!, 'noon');
  const sheets = page.locator('canvas[data-arena-edge][data-drawn]');
  await expect(sheets).toHaveCount(ARENAS.length);
  const faults = await sheets.evaluateAll((nodes) => nodes.flatMap((node) => {
    const canvas = node as HTMLCanvasElement, c = canvas.getContext('2d')!;
    const pixel = (x: number, y: number) => c.getImageData(x, y, 1, 1).data;
    // At scale 0.3 on a 400 px tall canvas the art spans rows 110 to 290.
    const top = 110, bottom = 290, out: string[] = [];
    for (const x of [20, 60, 90, 130, 160]) {
      if (pixel(x, 0)[3] !== 0 || pixel(x, 399)[3] !== 0) out.push(`${canvas.dataset.arenaEdge}: edge of the canvas is not clear at ${x}`);
      for (const row of [top, bottom]) {
        const above = pixel(x, row - 3), below = pixel(x, row + 3);
        const step = Math.max(...[0, 1, 2, 3].map((i) => Math.abs(above[i]! - below[i]!)));
        if (row === top && step > 40) out.push(`${canvas.dataset.arenaEdge}: top step ${step} at ${x}`);
        if (row === bottom && step > 40) out.push(`${canvas.dataset.arenaEdge}: bottom step ${step} at ${x}`);
      }
    }
    return out;
  }));
  expect(faults).toEqual([]);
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
