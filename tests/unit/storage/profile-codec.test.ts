import { describe, expect, it } from 'vitest';
import { decodeProfiles, encodeProfiles, normProfile, newProfileStats } from '../../../src/storage/profile-codec';
import { fixture } from './fixtures';

let n = 0;
const id = () => `gen${++n}`;

describe('profile codec', () => {
  it('migrates bv.profile into bv.profiles (active id = migrated id)', () => {
    const r = decodeProfiles(null, fixture('legacy-single-profile.json'), null, id);
    expect(r.profiles).toHaveLength(1);
    expect(r.profiles[0].name).toBe('Alt');
    expect(r.profiles[0].stats.games).toBe(3);
    expect(r.activeId).toBe(r.profiles[0].id);
  });
  it('picks the stored active profile, else the first', () => {
    const raw = fixture('profiles-two.json');
    expect(decodeProfiles(raw, null, 'prof0002', id).activeId).toBe('prof0002');
    expect(decodeProfiles(raw, null, '', id).activeId).toBe('prof0001');
    expect(decodeProfiles(raw, null, 'gone', id).activeId).toBe('prof0001');
  });
  it('nothing stored -> empty, corrupt -> empty', () => {
    expect(decodeProfiles(null, null, null, id)).toEqual({ profiles: [], activeId: null });
    expect(decodeProfiles('{bad', null, null, id)).toEqual({ profiles: [], activeId: null });
  });
  it('normProfile fills missing stats fields and fixes bad color', () => {
    const p = normProfile({ name: 'X'.repeat(30), color: 'Nope', stats: { games: 4 } }, id)!;
    expect(p.color).toBe('Orange');
    expect(p.name).toHaveLength(18);
    expect(p.stats).toEqual({ ...newProfileStats(), games: 4 });
    expect(p).toMatchObject({ device: 'auto', ball: 'random', country: 'DE', ach: {} });
    expect(p.id).toMatch(/^gen/);
  });
  it('normProfile rejects nameless entries; ball 0 is kept', () => {
    expect(normProfile({ id: 'a' }, id)).toBeNull();
    expect(normProfile(null, id)).toBeNull();
    expect(normProfile({ name: 'A', ball: 0 }, id)!.ball).toBe(0);
  });
  it('encode round-trips normalized profiles', () => {
    const { profiles } = decodeProfiles(fixture('profiles-two.json'), null, null, id);
    expect(decodeProfiles(encodeProfiles(profiles), null, null, id).profiles).toEqual(profiles);
  });
  it('skin defaults when missing or invalid, filters parts, round-trips', () => {
    const def = { id: 'bumps', parts: [] };
    expect(normProfile({ name: 'A' }, id)!.skin).toEqual(def);
    expect(normProfile({ name: 'A', skin: { id: 7, parts: 'x' } }, id)!.skin).toEqual(def);
    expect(normProfile({ name: 'A', skin: null }, id)!.skin).toEqual(def);
    expect(normProfile({ name: 'A', skin: 'x' }, id)!.skin).toEqual(def);
    const p = normProfile({ name: 'A', skin: { id: 'plain', parts: ['cap', 3] } }, id)!;
    expect(p.skin).toEqual({ id: 'plain', parts: ['cap'] });
    const r = decodeProfiles(encodeProfiles([p]), null, null, id);
    expect(r.profiles[0].skin).toEqual({ id: 'plain', parts: ['cap'] });
  });
});
