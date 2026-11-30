import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sharedAliases } from '../../../build/checkout';
import { PARTS } from '../../../src/render/skins/registry';
import type { SkinPart } from '../../../src/render/skins/types';

const fixture = mkdtempSync(join(tmpdir(), 'wobble-part-discovery-'));

beforeAll(() => {
  cpSync('src', join(fixture, 'src'), { recursive: true });
  writeFileSync(join(fixture, 'package.json'), '{"type":"module"}');
});
afterAll(() => rmSync(fixture, { recursive: true, force: true }));

async function loadParts(): Promise<Record<string, SkinPart>> {
  const server = await createServer({
    root: fixture, configFile: false, logLevel: 'silent',
    resolve: { alias: sharedAliases },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  try {
    return (await server.ssrLoadModule('/src/render/skins/registry.ts')).PARTS as Record<string, SkinPart>;
  } finally {
    await server.close();
  }
}

it('discovers every overlay export from a new draw file by id, ignoring helpers', async () => {
  // No registry or record edit: exercise Vite's real discovery boundary in an isolated source tree.
  writeFileSync(join(fixture, 'src/render/skins/parts/local-overlay.ts'), `
    export const hatDrawing = { id: 'local-overlay', anchor: 'head-top', swatch: '#123456', draw() {} };
    export const bodyDrawing = { id: 'local-body', anchor: 'body', swatch: '#654321', draw() {} };
    export const BASE = { fill: '#123456', edge: '#654321' };
    export const incomplete = { id: 'helper', anchor: 'body' };
    export const notAnAnchor = { id: 'eyes-helper', anchor: 'eyes', swatch: '#123456', draw() {} };
    export function beginHat() {}
    export const absent = null;
  `);
  const parts = await loadParts();
  expect(parts['local-overlay']?.anchor).toBe('head-top');
  expect(parts['local-body']?.anchor).toBe('body');
  expect(Object.keys(parts).sort()).toEqual([...Object.keys(PARTS), 'local-overlay', 'local-body'].sort());
});

it('rejects a duplicate id instead of letting module order choose the drawing', async () => {
  writeFileSync(join(fixture, 'src/render/skins/parts/duplicate.ts'), `
    export const anotherCap = { id: 'cap', anchor: 'head-top', swatch: '#abcdef', draw() {} };
  `);
  await expect(loadParts()).rejects.toThrow('Duplicate skin part id: cap');
});
