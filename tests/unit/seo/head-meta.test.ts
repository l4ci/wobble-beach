import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync('index.html', 'utf8');
const SITE = 'https://wobble-beach.fun';

/** Content of `<meta attr="key" content="…">`, or undefined. */
function meta(attr: 'name' | 'property', key: string): string | undefined {
  const re = new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]*)"\\s*/?>`);
  return re.exec(html)?.[1];
}

/** IHDR width/height of a PNG file. */
function pngSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

describe('index.html head', () => {
  it('has a descriptive title that fits a tab', () => {
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
    expect(title).toContain('Wobble Beach');
    expect(title).toContain('Beach-Volleyball');
    expect(title.length).toBeLessThanOrEqual(60);
  });

  it('keeps lang=de and sets theme-color', () => {
    expect(html).toContain('<html lang="de">');
    expect(meta('name', 'theme-color')).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('has a meta description of one or two sentences', () => {
    const d = meta('name', 'description') ?? '';
    expect(d.length).toBeGreaterThan(50);
    expect(d.length).toBeLessThanOrEqual(200);
  });

  it('has Open Graph and Twitter Card data with absolute URLs', () => {
    expect(meta('property', 'og:title')).toBeTruthy();
    expect(meta('property', 'og:description')).toBeTruthy();
    expect(meta('property', 'og:type')).toBe('website');
    expect(meta('property', 'og:locale')).toBe('de_DE');
    expect(meta('property', 'og:url')).toBe(`${SITE}/`);
    expect(meta('property', 'og:image')).toBe(`${SITE}/og-image.png`);
    expect(meta('name', 'twitter:card')).toBe('summary_large_image');
    expect(meta('name', 'twitter:image')).toBe(`${SITE}/og-image.png`);
  });

  it('links favicon (svg + png fallback) and apple-touch-icon', () => {
    expect(html).toMatch(/<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/);
    expect(html).toMatch(/<link rel="icon" href="\/favicon-32\.png" type="image\/png" sizes="32x32">/);
    expect(html).toMatch(/<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/);
  });
});

describe('public/ assets', () => {
  it('ships the icons and the OG image with the right sizes', () => {
    expect(existsSync('public/favicon.svg')).toBe(true);
    expect(pngSize('public/favicon-32.png')).toEqual({ w: 32, h: 32 });
    expect(pngSize('public/apple-touch-icon.png')).toEqual({ w: 180, h: 180 });
    expect(pngSize('public/og-image.png')).toEqual({ w: 1200, h: 630 });
  });
});
