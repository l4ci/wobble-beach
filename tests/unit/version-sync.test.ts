import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const version = readFileSync('VERSION', 'utf8').trim();

describe('VERSION', () => {
  it('is a valid X.Y.Z', () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it.each(['package.json', 'packages/shared/package.json', 'packages/server/package.json'])(
    '%s has the same version',
    (file) => {
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as { version: string };
      expect(pkg.version, `${file} weicht von VERSION ab`).toBe(version);
    },
  );

  it('index.html carries a placeholder, not a fixed number', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('<div id="version">v%VERSION%</div>');
  });
});
