import { expect, test } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';
import { ARENAS } from '../../src/config/arenas';
import { DAYTIMES } from '../../src/config/sky';
import { GIMMICKS } from '../../src/fx/gimmicks/table';
import { ACTOR_STATES, ARENA_SCREEN_STATES, EXTRA_STATES, SEA_DISTANCE_STATES, VISITORS } from '../../tools/ui-library/cases/canvas.decl';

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

test('2943 extras catalog paints each pose by day and by night', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-arena-extras', EXTRA_STATES[0]!, 'noon');
  const sheets = page.locator('canvas[data-arena-extra][data-drawn]');
  await expect(sheets).toHaveCount(EXTRA_STATES.length);
  const images = await sheets.evaluateAll((nodes) => new Set(nodes.map((el) => (el as HTMLCanvasElement).toDataURL())).size);
  expect(images).toBe(EXTRA_STATES.length);
});

test('sea distance catalog paints each water gimmick in each arena that shows it', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-sea-distances', SEA_DISTANCE_STATES[0]!, 'noon');
  const sheets = page.locator('canvas[data-sea-distance][data-drawn]');
  await expect(sheets).toHaveCount(SEA_DISTANCE_STATES.length);
  const images = await sheets.evaluateAll((nodes) => new Set(nodes.map((el) => (el as HTMLCanvasElement).toDataURL())).size);
  expect(images).toBe(SEA_DISTANCE_STATES.length);
});

test('2942 screen catalog shows each arena up to the top edge of a wide, an upright and a tall screen', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-arena-screens', ARENA_SCREEN_STATES[0]!, 'noon');
  const sheets = page.locator('canvas[data-arena-screen][data-drawn]');
  await expect(sheets).toHaveCount(ARENA_SCREEN_STATES.length);
  const open = await sheets.evaluateAll((nodes) => nodes.flatMap((node) => {
    // Down to the end of the art: the passes behind the ground stop early, so a hole in the ground shows the page.
    const canvas = node as HTMLCanvasElement, { width, height } = canvas, scale = Math.min(width / 800, height / 600);
    const art = canvas.getContext('2d')!.getImageData(0, 0, width, Math.floor((height + 600 * scale) / 2) - 2).data;
    return art.every((v, i) => i % 4 !== 3 || v > 250) ? [] : [canvas.dataset.arenaScreen];
  }));
  expect(open, 'the page shows through').toEqual([]);
});

test('edge catalog fades the scene into the page without a line at the art edge', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-arena-edges', ARENAS[0]!, 'noon');
  const sheets = page.locator('canvas[data-arena-edge][data-drawn]:not([data-arena-edge="beach-wide"])');
  await expect(page.locator('canvas[data-arena-edge][data-drawn]')).toHaveCount(ARENAS.length + 1);
  await expect(sheets).toHaveCount(ARENAS.length);
  const faults = await sheets.evaluateAll((nodes) => nodes.flatMap((node) => {
    const canvas = node as HTMLCanvasElement, c = canvas.getContext('2d')!;
    const pixel = (x: number, y: number) => c.getImageData(x, y, 1, 1).data;
    // At scale 0.3 on a 400 px tall canvas the art spans rows 110 to 290.
    const top = 110, bottom = 290, out: string[] = [];
    // Leaves and roofs cross the row where the art used to end. A cut there would show as a step along the row that its neighbours do not have.
    const rowStep = (y: number) => {
      const two = c.getImageData(0, y - 1, canvas.width, 2).data, half = two.length / 2;
      let sum = 0;
      for (let i = 0; i < half; i += 4) sum += Math.max(...[0, 1, 2, 3].map((n) => Math.abs(two[i + n]! - two[i + half + n]!)));
      return sum / canvas.width;
    };
    const cut = Math.max(...[-1, 0, 1].map((d) => rowStep(top + d))), around = Math.max(...[-14, -10, 10, 14].map((d) => rowStep(top + d)));
    if (cut > 8 + 2 * around) out.push(`${canvas.dataset.arenaEdge}: a line at the top of the art, step ${cut.toFixed(1)} beside ${around.toFixed(1)}`);
    for (const x of [20, 60, 90, 130, 160]) {
      if (pixel(x, 0)[3]! < 250) out.push(`${canvas.dataset.arenaEdge}: the sky does not reach the top at ${x}`);
      if (pixel(x, 399)[3] !== 0) out.push(`${canvas.dataset.arenaEdge}: lower edge of the canvas is not clear at ${x}`);
      const above = pixel(x, bottom - 3), below = pixel(x, bottom + 3);
      const step = Math.max(...[0, 1, 2, 3].map((i) => Math.abs(above[i]! - below[i]!)));
      if (step > 40) out.push(`${canvas.dataset.arenaEdge}: bottom step ${step} at ${x}`);
    }
    return out;
  }));
  expect(faults).toEqual([]);
});

test('edge catalog fades wide art smoothly at the bottom and fills the top', async ({ page }) => {
  await openVerifiedFrame(page, 'canvas-arena-edges', 'beach-wide', 'noon');
  const worst = await page.locator('canvas[data-arena-edge="beach-wide"][data-drawn]').evaluate((node) => {
    const canvas = node as HTMLCanvasElement, c = canvas.getContext('2d')!;
    const alphaAt = (x: number, y: number) => c.getImageData(x, y, 1, 1).data[3]!;
    // Scale 0.65, canvas 1300 x 780: the art lies between the rows given by the view: y0 = (600 - 780 / 0.65) / 2.
    const y0 = (600 - 780 / 0.65) / 2, artBottom = Math.round((600 - y0) * 0.65);
    let step = 0, last = 255, rise = 0;
    for (const x of [200, 650, 1100]) {
      last = 255;
      for (let y = artBottom + 2; y < canvas.height; y++) { const a = alphaAt(x, y); step = Math.max(step, Math.abs(a - last)); rise = Math.max(rise, a - last); last = a; }
    }
    return { step, rise, bottomEdge: alphaAt(650, canvas.height - 1), topEdge: alphaAt(650, 0) };
  });
  expect(worst.bottomEdge).toBe(0);
  expect(worst.topEdge).toBe(255);
  expect(worst.step, 'no step in the fade').toBeLessThan(30);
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
