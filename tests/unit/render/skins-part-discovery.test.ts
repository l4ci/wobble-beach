import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { sharedAliases } from '../../../build/checkout';
import { PARTS } from '../../../src/render/skins/registry';
import type { SkinPart } from '../../../src/render/skins/types';

const fixture = mkdtempSync(join(tmpdir(), 'wobble-part-discovery-'));

beforeAll(() => {
  cpSync('src', join(fixture, 'src'), { recursive: true });
  writeFileSync(join(fixture, 'package.json'), '{"type":"module"}');
});
afterAll(() => rmSync(fixture, { recursive: true, force: true }));
// Each test adds its own part file; remove it so the next test discovers only the real parts plus its own.
const added: string[] = [];
afterEach(() => { for (const file of added.splice(0)) rmSync(file, { force: true }); });
function addPartFile(name: string, source: string): void {
  const file = join(fixture, 'src/render/skins/parts', name);
  added.push(file);
  writeFileSync(file, source);
}

async function loadParts(): Promise<Record<string, SkinPart>> {
  const server = await createServer({
    root: fixture, configFile: false, logLevel: 'silent',
    resolve: { alias: sharedAliases },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  try {
    const registry = await server.ssrLoadModule('/src/render/skins/registry.ts');
    await registry.loadAllSkinParts();   // parts load on demand (#2091); loading them all discovers every file
    return registry.PARTS as Record<string, SkinPart>;
  } finally {
    await server.close();
  }
}

it('discovers every overlay export from a new draw file by id, ignoring helpers', async () => {
  // No registry or record edit: exercise Vite's real discovery boundary in an isolated source tree.
  addPartFile('local-overlay.ts', `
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
  addPartFile('duplicate.ts', `
    export const anotherCap = { id: 'cap', anchor: 'head-top', swatch: '#abcdef', draw() {} };
  `);
  await expect(loadParts()).rejects.toThrow('Duplicate skin part id: cap');
});
