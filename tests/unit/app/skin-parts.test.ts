import { afterEach, expect, it, vi } from 'vitest';
import type { SkinRef } from '../../../src/config/types';

// #2091: the app's shared part load (attract, frames) tries again after a failed attempt instead of giving up for good.
afterEach(() => { vi.useRealTimers(); vi.doUnmock('../../../src/render/skins/registry'); vi.resetModules(); });

async function withRegistry(loadAll: () => Promise<void>, loaded: { all: boolean; refs: boolean }) {
  vi.resetModules();
  vi.doMock('../../../src/render/skins/registry', async (orig) => ({
    ...(await orig<typeof import('../../../src/render/skins/registry')>()),
    loadAllSkinParts: vi.fn(loadAll),
    allSkinPartsLoaded: () => loaded.all,
    skinPartsLoaded: () => loaded.refs,
  }));
  return { parts: await import('../../../src/app/skin-parts'), registry: await import('../../../src/render/skins/registry') };
}

it('skinPartsReady tries the load again a while after it failed', async () => {
  vi.useFakeTimers();
  const { parts, registry } = await withRegistry(() => Promise.reject(new Error('offline')), { all: false, refs: false });
  expect(parts.skinPartsReady()).toBe(false);
  await vi.advanceTimersByTimeAsync(0);
  parts.skinPartsReady();
  expect(registry.loadAllSkinParts).toHaveBeenCalledOnce();   // no request storm while it just failed
  await vi.advanceTimersByTimeAsync(10_000);
  parts.skinPartsReady();
  expect(registry.loadAllSkinParts).toHaveBeenCalledTimes(2);
});

it('drawableSkin draws the default look while a skin waits for its parts, and starts their load', async () => {
  const hat: SkinRef = { id: 'bumps', parts: ['tophat:braun'] };
  const loaded = { all: false, refs: false };
  const { parts, registry } = await withRegistry(() => new Promise<void>(() => {}), loaded);
  const skin = parts.drawableSkin(hat);
  expect(skin.parts).toEqual([]);
  expect(skin.id).toBe(registry.DEFAULT_SKIN_REF.id);
  expect(registry.loadAllSkinParts).toHaveBeenCalledOnce();
  loaded.refs = true;
  await registry.loadSkinParts([hat]);
  expect(parts.drawableSkin(hat).parts.map(p => p.id)).toEqual(['tophat']);
});

// #2610: a set preview is one skin ref; while any of its parts is still loading, no part of it draws, never half a set.
it('drawableSkin draws a whole set preview or none of it, never part of it', async () => {
  const set: SkinRef = { id: 'bumps', parts: ['chefhat', 'apron'] };
  const loaded = { all: false, refs: false };
  const { parts, registry } = await withRegistry(() => new Promise<void>(() => {}), loaded);
  expect(parts.drawableSkin(set).parts).toEqual([]);
  loaded.refs = true;
  await registry.loadSkinParts([set]);
  expect(parts.drawableSkin(set).parts.map(p => p.id)).toHaveLength(2);
});

// #2648: one slow or missing file holds up only what draws it.
it('a match waits for the parts of its own skins, never for another file', async () => {
  const hat: SkinRef = { id: 'bumps', parts: ['tophat:braun'] }, loaded = { all: false, refs: false };
  const { parts, registry } = await withRegistry(() => new Promise<void>(() => {}), loaded);
  await parts.pendingSkinParts([hat]);
  expect(registry.loadAllSkinParts).not.toHaveBeenCalled();
  loaded.refs = true;
  expect(parts.pendingSkinParts([hat])).toBeNull();
  expect(parts.pendingAllSkinParts()).not.toBeNull();
  loaded.all = true;
  expect(parts.pendingAllSkinParts()).toBeNull();
});
