import { beforeEach, expect, it, vi } from 'vitest';
import type { SkinRef } from '../../../src/config/types';

// The unit setup loads every part into the shared registry; a fresh module graph starts with none loaded, as the app does.
let registry: typeof import('../../../src/render/skins/registry');
beforeEach(async () => {
  vi.resetModules();
  registry = await import('../../../src/render/skins/registry');
});

it('throws on an item whose part is not loaded and draws it after loadSkinParts (#2091)', async () => {
  const ref: SkinRef = { id: 'bumps', parts: ['tophat:braun'] };
  expect(registry.skinPartsLoaded([ref])).toBe(false);
  expect(() => registry.resolveSkin(ref)).toThrow(/not loaded/);
  expect(() => registry.partForItem('tophat:braun')).toThrow(/not loaded/);
  await registry.loadSkinParts([ref]);
  expect(registry.skinPartsLoaded([ref])).toBe(true);
  const [part] = registry.resolveSkin(ref).parts;
  expect(part.id).toBe('tophat');
  expect(part.tint).toBeDefined();
});

it('loads only the files of the requested parts', async () => {
  await registry.loadSkinParts([{ id: 'bumps', parts: ['shorthair'] }]);
  expect(registry.PARTS.shorthair).toBeDefined();
  expect(registry.PARTS.tophat).toBeUndefined();
  expect(registry.allSkinPartsLoaded()).toBe(false);
});

it('needs no part file for the default skin, head shapes or eyes', () => {
  expect(registry.skinPartsLoaded([registry.DEFAULT_SKIN_REF])).toBe(true);
  expect(registry.resolveSkin(registry.DEFAULT_SKIN_REF).parts).toEqual([]);
});

it('loadAllSkinParts loads every part file', async () => {
  await registry.loadAllSkinParts();
  expect(registry.allSkinPartsLoaded()).toBe(true);
  expect(registry.PARTS.tophat).toBeDefined();
});
