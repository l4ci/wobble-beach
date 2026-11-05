import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** IHDR width/height of a PNG file. */
function pngSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

describe('public/ assets', () => {
  it('ships the icons and the OG image with the right sizes', () => {
    expect(existsSync('public/favicon.svg')).toBe(true);
    expect(pngSize('public/favicon-32.png')).toEqual({ w: 32, h: 32 });
    expect(pngSize('public/apple-touch-icon.png')).toEqual({ w: 180, h: 180 });
    expect(pngSize('public/og-image.png')).toEqual({ w: 1200, h: 630 });
  });
});
