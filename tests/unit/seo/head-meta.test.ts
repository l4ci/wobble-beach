import { existsSync, readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deMeta } from '../../../src/i18n/lang/de/meta';
import { enMeta } from '../../../src/i18n/lang/en/meta';
import { esMeta } from '../../../src/i18n/lang/es/meta';
import { itMeta } from '../../../src/i18n/lang/it/meta';
import { plMeta } from '../../../src/i18n/lang/pl/meta';
import { frMeta } from '../../../src/i18n/lang/fr/meta';
import { trMeta } from '../../../src/i18n/lang/tr/meta';
import { daMeta } from '../../../src/i18n/lang/da/meta';
import { LANGUAGES } from '../../../src/i18n/registry';
import { IMAGE_ALT } from '../../../src/i18n/lang/image-alt';
import { ABOUT } from '../../../src/i18n/lang/about';
import { escapeHtml } from '../../../build/language-entries';

/** IHDR width/height of a PNG file. */
function pngSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

const COPIES = { de: deMeta, en: enMeta, es: esMeta, it: itMeta, pl: plMeta, fr: frMeta, tr: trMeta, da: daMeta } as const;
type Copy = (typeof COPIES)[keyof typeof COPIES];

/** Open Graph extras and the one JSON-LD block of a built entry document. */
function expectSocialAndStructuredData(html: string, lang: string, copy: Copy, url: string): void {
  const alternates = [...html.matchAll(/<meta property="og:locale:alternate" content="([^"]+)">/g)].map(m => m[1]);
  const others = Object.values(COPIES).map(c => c['meta.ogLocale']).filter(locale => locale !== copy['meta.ogLocale']);
  expect(alternates.sort(), `${lang} og:locale:alternate`).toEqual(others.sort());
  expect(html).toContain('<meta property="og:site_name" content="Wobble Beach">');
  expect(html).toContain(`<meta property="og:image:alt" content="${escapeHtml(IMAGE_ALT[lang as keyof typeof IMAGE_ALT])}">`);
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(m => m[1]);
  expect(blocks, `${lang} has one JSON-LD block`).toHaveLength(1);
  expect(JSON.parse(blocks[0])).toEqual({
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Wobble Beach',
    description: copy['meta.description'],
    inLanguage: lang,
    url,
    image: 'https://wobble-beach.gg/og-image.png',
    applicationCategory: 'GameApplication',
    operatingSystem: 'Any',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
  });
}

describe('public/ assets', () => {
  it('has a home screen manifest with relative addresses and icons of the stated size (#3209)', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as {
      name: string; short_name: string; start_url: string; scope: string; display: string; orientation?: string;
      icons: { src: string; sizes: string; purpose?: string }[];
    };
    expect(manifest).toMatchObject({ name: 'Wobble Beach', short_name: 'Wobble Beach', start_url: './', scope: './', display: 'standalone' });
    expect(manifest.orientation).toBeUndefined();
    expect(manifest.icons.map(i => `${i.sizes} ${i.purpose ?? 'any'}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
    for (const icon of manifest.icons) {
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(pngSize(`public/${icon.src}`)).toEqual({ w, h });
    }
    expect(readFileSync('index.html', 'utf8')).toContain('<link rel="manifest" href="/manifest.webmanifest">');
  });

  it('ships the icons and the OG image with the right sizes', () => {
    expect(existsSync('public/favicon.svg')).toBe(true);
    expect(pngSize('public/favicon-32.png')).toEqual({ w: 32, h: 32 });
    expect(pngSize('public/apple-touch-icon.png')).toEqual({ w: 180, h: 180 });
    expect(pngSize('public/og-image.png')).toEqual({ w: 1200, h: 630 });
  });
  it('serves the 404 page in the root language first, matching its html lang', () => {
    const html = readFileSync('public/404.html', 'utf8');
    expect(html).toContain('<html lang="en">');
    // Without script both sections show; the first one must match `html lang`.
    expect(html.match(/<section lang="([a-z]+)"/)?.[1]).toBe('en');
  });
});


/** The page's own game description, pre-rendered once in the noscript block that script-less visitors and crawlers see. */
function expectAbout(html: string, lang: string, about: string): void {
  expect(about.trim().length, `${lang} has an ABOUT text`).toBeGreaterThan(40);
  const noscript = html.match(/<noscript>(.*?)<\/noscript>/s)?.[1] ?? '';
  const paragraphs = [...noscript.matchAll(/<p class="about" lang="([a-z]+)"[^>]*>(.*?)<\/p>/gs)];
  expect(paragraphs.map(m => [m[1], m[2]])).toEqual([[lang, escapeHtml(about)]]);
}

describe('built language entry documents', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'wobble-language-'));
  beforeAll(async () => { await build({ build: { outDir }, logLevel: 'silent' }); }, 60000);
  afterAll(() => rmSync(outDir, { recursive: true, force: true }));
  for (const [lang, copy] of [['de', deMeta], ['en', enMeta], ['es', esMeta], ['it', itMeta], ['pl', plMeta], ['fr', frMeta], ['tr', trMeta], ['da', daMeta]] as const) {
    it(`${lang} delivers localized metadata, reciprocal alternatives and working relative assets`, () => {
      const entry = join(outDir, lang, 'index.html');
      expect(existsSync(entry), `${lang} entry exists`).toBe(true);
      const html = readFileSync(entry, 'utf8');
      expect(html).toContain(`<html lang="${lang}">`);
      expect(html).toContain(`<title>${copy['meta.title']}</title>`);
      expect(html).toContain(`<meta name="description" content="${copy['meta.description']}">`);
      expect(html).toContain(`<meta property="og:locale" content="${copy['meta.ogLocale']}">`);
      expect(html).toContain(`<meta property="og:title" content="${copy['meta.title']}">`);
      expect(html).toContain(`<meta name="twitter:title" content="${copy['meta.title']}">`);
      expect(html).toContain(`<meta name="twitter:description" content="${copy['meta.shortDescription']}">`);
      expect(html).toContain(`<meta property="og:description" content="${copy['meta.shortDescription']}">`);
      expect(html).toContain(`<meta property="og:url" content="https://wobble-beach.gg/${lang}/">`);
      expect(html).toContain(`<link rel="canonical" href="https://wobble-beach.gg/${lang}/">`);
      for (const alt of LANGUAGES.map(entry => entry.code)) expect(html).toContain(`<link rel="alternate" hreflang="${alt}" href="https://wobble-beach.gg/${alt}/">`);
      expect(html).toContain('<link rel="alternate" hreflang="x-default" href="https://wobble-beach.gg/">');
      const assets = [...html.matchAll(/(?:src|href)="(\.\.\/assets\/[^"]+)"/g)].map(m => m[1]);
      expect(assets.length).toBeGreaterThanOrEqual(2);
      for (const asset of assets) expect(existsSync(join(outDir, lang, asset)), asset).toBe(true);
      expect(html).not.toMatch(/(?:src|href)="(?:\.\/|\/)assets\//);
      // Without script both noscript texts show; a German entry puts its own first, the others keep the root's English first.
      expect(html.match(/<noscript>.*?<p lang="([a-z]+)"/s)?.[1]).toBe(lang === 'de' ? 'de' : 'en');
      expectSocialAndStructuredData(html, lang, copy, `https://wobble-beach.gg/${lang}/`);
      expectAbout(html, lang, ABOUT[lang]);
    });
  }
  it('does not emit unpublished catalogue entries or advertise them in the HTML head', () => {
    const root = readFileSync(join(outDir, 'index.html'), 'utf8');
    for (const entry of LANGUAGES.filter(entry => entry.public)) {
      expect(existsSync(join(outDir, entry.code, 'index.html')), entry.code).toBe(true);
      expect(root).toContain(`hreflang="${entry.code}"`);
    }
    for (const entry of LANGUAGES.filter(entry => !entry.public)) {
      expect(existsSync(join(outDir, entry.code)), entry.code).toBe(false);
      expect(root).not.toContain(`hreflang="${entry.code}"`);
    }
  });
  it('serves robots.txt that allows every crawler and names the sitemap', () => {
    expect(existsSync(join(outDir, 'robots.txt')), 'robots.txt is built').toBe(true);
    const robots = readFileSync(join(outDir, 'robots.txt'), 'utf8');
    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).toMatch(/^Allow: \/$/m);
    expect(robots).not.toMatch(/^Disallow: \S/m);
    expect(robots).toMatch(/^Sitemap: https:\/\/wobble-beach\.gg\/sitemap\.xml$/m);
  });
  it('lists every indexable built page in the sitemap with the alternates of its own head (#2129)', () => {
    // Pages come from the build output, not from the sitemap's own sources: a page the sitemap forgets fails here.
    const pages = (readdirSync(outDir, { recursive: true }) as string[])
      .filter(file => file === 'index.html' || file.endsWith(`${sep}index.html`))
      .map(file => readFileSync(join(outDir, file), 'utf8'))
      .filter(html => !/<meta name="robots" content="[^"]*noindex/.test(html))
      .map(html => ({
        loc: /<link rel="canonical" href="([^"]+)">/.exec(html)![1],
        alternates: [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(m => `${m[1]} ${m[2]}`).sort(),
      }));
    expect(existsSync(join(outDir, 'sitemap.xml')), 'sitemap.xml is built').toBe(true);
    const xml = readFileSync(join(outDir, 'sitemap.xml'), 'utf8');
    expect(xml).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9" xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml">/);
    const listed = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, body]) => ({
      loc: /<loc>([^<]+)<\/loc>/.exec(body)![1],
      alternates: [...body.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)].map(m => `${m[1]} ${m[2]}`).sort(),
    }));
    const byLoc = (a: { loc: string }, b: { loc: string }) => a.loc.localeCompare(b.loc);
    expect(listed.sort(byLoc)).toEqual(pages.sort(byLoc));
    const locs = listed.map(entry => entry.loc);
    for (const path of ['/', ...LANGUAGES.filter(entry => entry.public).map(entry => `/${entry.code}/`), '/impressum/', '/datenschutz/', '/imprint/', '/privacy/']) {
      expect(locs, path).toContain(`https://wobble-beach.gg${path}`);
    }
    for (const entry of listed) expect(entry.alternates.some(alt => alt.startsWith('x-default ')), entry.loc).toBe(true);
  });
  it('delivers the root as the English x-default with a self canonical', () => {
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    expect(html).toContain('<html lang="en">');
    expect(html).toContain(`<title>${enMeta['meta.title']}</title>`);
    expect(html).toContain(`<meta name="description" content="${enMeta['meta.description']}">`);
    expect(html).toContain(`<meta property="og:locale" content="${enMeta['meta.ogLocale']}">`);
    expect(html).toContain(`<meta property="og:description" content="${enMeta['meta.shortDescription']}">`);
    expect(html).toContain('<meta property="og:url" content="https://wobble-beach.gg/">');
    expect(html).toContain('<link rel="alternate" hreflang="x-default" href="https://wobble-beach.gg/">');
    // Without script both noscript texts show; the root language comes first.
    expect(html).toMatch(/<noscript>.*<p lang="en"[^>]*>.*<p lang="de"/s);
    expectSocialAndStructuredData(html, 'en', enMeta, 'https://wobble-beach.gg/');
    expectAbout(html, 'en', ABOUT.en);
  });
  it('keeps the root document usable below an arbitrary hosting subpath', () => {
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    expect(html).toMatch(/src="\.\/assets\//);
    expect(html).toContain('<link rel="canonical" href="https://wobble-beach.gg/">');
    expect(html).toContain('hreflang="en"');
  });
});
