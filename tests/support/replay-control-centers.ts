import { writeFile } from 'node:fs/promises';
import { expect, type Locator, type TestInfo } from '@playwright/test';
import { PNG } from 'pngjs';

/** Measure the visible ink as well as the element box: a centered line box can contain an off-center glyph. */
export async function checkReplayControlCenter(button: Locator, info: TestInfo, state: string): Promise<void> {
  const box = (await button.boundingBox())!;
  const icon = (await button.locator(':scope > *').boundingBox())!;
  const shot = await button.screenshot({ animations: 'disabled', scale: 'css' });
  const path = info.outputPath(`${state}-button.png`);
  await writeFile(path, shot);
  await info.attach(`${state}-button`, { path, contentType: 'image/png' });
  const png = PNG.sync.read(shot);
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    // Exclude the circular button's border; keep the icon's extremities inside its content area.
    if ((x + .5 - png.width / 2) ** 2 + (y + .5 - png.height / 2) ** 2 > 12 ** 2) continue;
    const i = (y * png.width + x) * 4;
    if (png.data[i] < 90 && png.data[i + 1] < 100 && png.data[i + 2] < 125) {
      left = Math.min(left, x); right = Math.max(right, x + 1);
      top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
    }
  }
  expect(Number.isFinite(left), `${state}: visible icon ink`).toBe(true);
  const offsets = {
    boxX: icon.x + icon.width / 2 - box.x - box.width / 2,
    boxY: icon.y + icon.height / 2 - box.y - box.height / 2,
    inkX: (left + right - png.width) / 2,
    inkY: (top + bottom - png.height) / 2,
  };
  await writeFile(info.outputPath(`${state}-center.json`), JSON.stringify(offsets));
  console.log(`replay icon center ${state}: ${JSON.stringify(offsets)}`);
  for (const [axis, offset] of Object.entries(offsets)) {
    expect.soft(Math.abs(offset), `${state} ${axis} offset (CSS px)`).toBeLessThanOrEqual(.5);
  }
}
