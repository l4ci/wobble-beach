import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const bytes = (path: string) => readFileSync(path);

describe('self-hosted fonts', () => {
  it('names no Google Fonts origin in the entry page, the 404 page or the stylesheet', () => {
    for (const file of ['index.html', 'public/404.html', 'src/styles/fonts.css']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    }
  });

  it('keeps the 404 page copies identical to the bundled files', () => {
    for (const name of ['luckiest-guy-latin.woff2', 'fredoka-latin.woff2']) {
      expect(bytes(`public/fonts/${name}`).equals(bytes(`src/styles/fonts/${name}`)), name).toBe(true);
    }
  });

  it('ships a licence text next to the font files', () => {
    expect(readFileSync('src/styles/fonts/LICENSE-Fredoka-OFL-1.1.txt', 'utf8')).toMatch(/SIL Open Font License, Version 1\.1/);
    expect(readFileSync('src/styles/fonts/LICENSE-LuckiestGuy-Apache-2.0.txt', 'utf8')).toMatch(/Apache License/);
  });
});
