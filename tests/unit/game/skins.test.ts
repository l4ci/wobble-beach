import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { assignMenuSkins, assignSkins, clearPreview, equipSkin, previewSkin } from '../../../src/game/skins';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { defaultSkinRef } from '../../../src/config/skin';
import { seededRng } from '../../../src/sim/rng';
import type { Profile } from '../../../src/config/types';

const mk = () => createAppState({ createFxState, rng: seededRng(1) });
const skin = { id: 'plain', parts: ['cap'] };
const prof = { skin } as Profile;

describe('skins', () => {
  it('assignSkins: profile side wears a copy of its skin, other side the default', () => {
    const app = mk();
    assignSkins(app, i => (i === 0 ? prof : null));
    expect(app.session.skins[0]).toEqual(skin);
    expect(app.session.skins[0]).not.toBe(skin);
    expect(app.session.skins[0].parts).not.toBe(skin.parts);
    expect(app.session.skins[1]).toEqual(defaultSkinRef());
  });
  it('assignMenuSkins: active profile on side 0, default on side 1; null -> both default', () => {
    const app = mk();
    assignMenuSkins(app, prof);
    expect(app.session.skins).toEqual([skin, defaultSkinRef()]);
    expect(app.session.skins[0]).not.toBe(skin);
    assignMenuSkins(app, null);
    expect(app.session.skins).toEqual([defaultSkinRef(), defaultSkinRef()]);
  });
  it('starts with distinct default skins', () => {
    const app = mk();
    expect(app.session.skins).toEqual([defaultSkinRef(), defaultSkinRef()]);
    expect(app.session.skins[0]).not.toBe(app.session.skins[1]);
  });
});

describe('purist mode (#81)', () => {
  const purist = () => { const app = mk(); app.session.purist = true; return app; };
  it('assignSkins forces the default skin on both sides', () => {
    const app = purist();
    assignSkins(app, () => prof);
    expect(app.session.skins).toEqual([defaultSkinRef(), defaultSkinRef()]);
  });
  it('assignMenuSkins forces the default skin, equipSkin changes only the profile', () => {
    const app = purist();
    assignMenuSkins(app, prof);
    expect(app.session.skins).toEqual([defaultSkinRef(), defaultSkinRef()]);
    const p = { skin: defaultSkinRef() } as Profile;
    equipSkin(app, p, skin);
    expect(p.skin).toEqual(skin);
    expect(app.session.skins[0]).toEqual(defaultSkinRef());
  });
});

describe('equipSkin', () => {
  it('profile and menu figure wear the new skin at once, and the saved profile does afterwards too', async () => {
    const app = mk();
    const p = { id: 'p1', name: 'A', color: 'Blau', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo', 'cap'] } as Profile;
    equipSkin(app, p, { id: 'bumps', parts: ['cap'] });
    expect(app.session.skins[0]).toEqual({ id: 'bumps', parts: ['cap'] });
    expect(p.skin.parts).toEqual(['cap']);
    const repo = new MemoryRepository(() => 'id1');
    await repo.saveProfiles([p], p.id);
    expect((await repo.loadProfiles()).profiles[0].skin.parts).toEqual(['cap']);
  });
});

describe('preview in the inventory', () => {
  const owned = () => ({ skin: { id: 'bumps', parts: ['lei'] }, inventory: ['bumps', 'lei'] }) as Profile;
  it('previewSkin changes only the menu figure, not the profile, and needs no ownership', () => {
    const app = mk(), p = owned();
    previewSkin(app, p, ['cap:rot']);
    expect(app.session.skins[0]).toEqual({ id: 'bumps', parts: ['lei', 'cap:rot'] });
    expect(p.skin).toEqual({ id: 'bumps', parts: ['lei'] });
    expect(app.session.skins[1]).toEqual(defaultSkinRef());
  });
  it('a second preview builds on the saved skin, not on the first', () => {
    const app = mk(), p = owned();
    previewSkin(app, p, ['cap:rot']); previewSkin(app, p, ['headband:gelb']);
    expect(app.session.skins[0].parts).toEqual(['lei', 'headband:gelb']);
  });
  it('previews several items in one assignment: each replaces its slot, other slots stay (#2610)', () => {
    const app = mk(), p = owned();
    const seen: unknown[] = [];
    Object.defineProperty(app.session.skins, 0, { set: v => seen.push(v), get: () => seen.at(-1), configurable: true });
    previewSkin(app, p, ['cap:rot', 'apron']);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual({ id: 'bumps', parts: ['lei', 'cap:rot', 'apron'] });
    expect(p.skin).toEqual({ id: 'bumps', parts: ['lei'] });
  });
  it('clearPreview restores the profile', () => {
    const app = mk(), p = owned();
    previewSkin(app, p, ['plain']); clearPreview(app, p);
    expect(app.session.skins[0]).toEqual({ id: 'bumps', parts: ['lei'] });
  });
  it('previewSkin leaves a running match alone (#2709)', () => {
    const app = mk(), p = owned();
    app.session.match.phase = 'play';
    const before = structuredClone(app.session.skins);
    previewSkin(app, p, ['cap:rot']);
    expect(app.session.skins).toEqual(before);
  });
});
