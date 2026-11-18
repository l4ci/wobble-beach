import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';
import * as boundary from '@wobble/shared/match';
import { observe, type Boundary, type ConformanceFixture } from '../../../tests/fixtures/conformance/conformance';

// The server runs the client's sim and reward rules through `@wobble/shared/match` (#1078). The conformance fixtures must come out
// the same through the workspace import and through a Node bundle built the way the server's own build bundles (esbuild, node22).
const fixtures = (JSON.parse(readFileSync(new URL('../../../tests/fixtures/conformance/matches.json', import.meta.url), 'utf8')) as { fixtures: ConformanceFixture[] }).fixtures;
const dir = mkdtempSync(join(tmpdir(), 'wb-canonical-'));
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

async function bundled(): Promise<Boundary> {
  const out = join(dir, 'match.mjs');
  await build({ entryPoints: [fileURLToPath(new URL('../../shared/match.ts', import.meta.url))], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: out, logLevel: 'silent' });
  return await import(pathToFileURL(out).href) as Boundary;
}

describe('canonical match boundary on the server', () => {
  it('has fixtures to check', () => {
    expect(fixtures.length).toBeGreaterThan(0);
  });

  for (const fx of fixtures) {
    it(`${fx.name}: the workspace import re-simulates the recorded end state and rewards`, () => {
      expect(observe(boundary, fx)).toEqual(fx.expected);
    });
  }

  it('the Node bundle carries the same version and reproduces every fixture', async () => {
    const b = await bundled();
    expect(b.CANONICAL_VERSION).toBe(boundary.CANONICAL_VERSION);
    for (const fx of fixtures) expect(observe(b, fx), fx.name).toEqual(fx.expected);
  });

  it('the Node bundle refuses a fixture of another version', async () => {
    const b = await bundled(), fx = fixtures[0]!;
    expect(() => observe(b, { ...fx, version: `${fx.version}-other` })).toThrow(/was recorded for .*-other, the boundary is/);
  });

  it('the Node bundle reaches no browser global', async () => {
    await bundled();
    const text = readFileSync(join(dir, 'match.mjs'), 'utf8');
    expect(text).not.toMatch(/\b(?:window|document|localStorage)\./);
  });
});
