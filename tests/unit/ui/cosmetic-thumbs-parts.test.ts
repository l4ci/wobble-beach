import { expect, it, vi } from 'vitest';

// #2091: thumbnails draw any part; until every part is loaded the tiles stay blank and paint once the parts arrive.
it('paints item thumbnails only after every skin part is loaded', async () => {
  vi.resetModules();   // a fresh registry, as in the app before the idle load (the unit setup preloads the shared one)
  const registry = await import('../../../src/render/skins/registry');
  const { paintItemThumbs } = await import('../../../src/ui/cosmetic-tiles');
  const root = { querySelectorAll: vi.fn(() => []) } as unknown as ParentNode;
  expect(registry.allSkinPartsLoaded()).toBe(false);
  paintItemThumbs(root, 'Orange', 64);
  expect(root.querySelectorAll).not.toHaveBeenCalled();
  await registry.loadAllSkinParts(); await Promise.resolve();
  expect(root.querySelectorAll).toHaveBeenCalledTimes(2);
  paintItemThumbs(root, 'Orange', 64);   // loaded: paints at once
  expect(root.querySelectorAll).toHaveBeenCalledTimes(4);
});
