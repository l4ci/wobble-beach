import { describe, expect, it } from 'vitest';
import { decodeProfiles, encodeProfiles, normProfile } from '../../../src/storage/profile-codec';
import { fromDocs, projectProfile, toDocs, validateDoc } from '../../../src/storage/sync-docs';
import type { Profile } from '../../../src/config/types';

const base = { id: 'p', name: 'A', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] },
  inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange'] };

describe('Random ball/colour flags (#577)', () => {
  it('stay absent when never used: encoded bytes of an existing profile do not change', () => {
    const p = normProfile(base, () => 'x')!;
    expect(p).not.toHaveProperty('ballRandom'); expect(p).not.toHaveProperty('colorRandom');
    expect(encodeProfiles([p])).not.toContain('Random');
  });
  it('round-trip through the codec', () => {
    const p = normProfile({ ...base, ballRandom: true, colorRandom: true }, () => 'x')!;
    expect(p).toMatchObject({ ballRandom: true, colorRandom: true });
    expect(decodeProfiles(encodeProfiles([p]), 'p', () => 'y').profiles[0]).toMatchObject({ ballRandom: true, colorRandom: true });
  });
  it('rejects non-true values as off', () => {
    const p = normProfile({ ...base, ballRandom: 'yes', colorRandom: false }, () => 'x')!;
    expect(p).not.toHaveProperty('ballRandom'); expect(p).not.toHaveProperty('colorRandom');
  });
  it('survive the sync projection and validation; absent flags stay absent', () => {
    const p = normProfile({ ...base, ballRandom: true }, () => 'x')! as Profile;
    expect(projectProfile(p)).toMatchObject({ ballRandom: true });
    expect(projectProfile(p)).not.toHaveProperty('colorRandom');
    expect(validateDoc({ key: 'profile:p', body: p, updatedAt: 1 })?.body).toMatchObject({ ballRandom: true });
    const docs = toDocs({ 'bv.identities': encodeProfiles([p]) }, 1);
    expect(docs[0].body).toMatchObject({ ballRandom: true });
    expect(JSON.parse(fromDocs(docs)['bv.identities'])[0]).toMatchObject({ ballRandom: true });
  });
});
