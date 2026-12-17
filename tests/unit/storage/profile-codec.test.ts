import { DEFAULT_BALL, legacyBall } from '../../../src/data/balls';
import { describe, expect, it } from 'vitest';
import { decodeProfiles, encodeProfiles, normProfile, newProfileStats, splitNestedProfiles } from '../../../src/storage/profile-codec';
import { fixture } from './fixtures';

let n = 0;
const id = () => `gen${++n}`;

describe('profile codec', () => {
  it('preserves pre-eyes sunglasses and other equipped/owned IDs exactly', () => {
    const raw = JSON.stringify([{
      id: 'prof0001', name: 'Volker', color: 'Blau', device: 'auto', ball: 2, country: 'DE', stats: {}, skin: { id: 'bumps', parts: ['cap:rot', 'sunglasses'] },
      inventory: ['bumps', 'plain', 'cap', 'cap:rot', 'cap:gelb', 'headband', 'sunglasses', 'sunglasses:rosa', 'lei:lila'],
    }]);
    const original = JSON.parse(raw)[0];
    const loaded = decodeProfiles(raw, original.id, id).profiles[0];
    expect(loaded.skin).toEqual(original.skin);
    expect(loaded.inventory).toEqual(['bumps', DEFAULT_BALL, 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', ...original.inventory.filter((id: string) => id !== 'bumps'), legacyBall(original.ball)]);
    const roundtrip = decodeProfiles(encodeProfiles([loaded]), original.id, id).profiles[0];
    expect(roundtrip).toEqual(loaded);
    expect(roundtrip.skin.parts).not.toContain('roundeyes');
  });
  it('splitNestedProfiles: single legacy profile yields identity + stats', () => {
    const r = splitNestedProfiles(null, fixture('legacy-single-profile.json'), id);
    expect(r.profiles).toHaveLength(1);
    expect(r.profiles[0].name).toBe('Alt');
    expect(r.stats[r.profiles[0].id]).toEqual({ ...newProfileStats(), games: 3, wins: 2 });
  });
  it('splitNestedProfiles: nested fixture keeps today\'s Object.assign merge', () => {
    const r = splitNestedProfiles(fixture('profiles-two.json'), null, id);
    expect(r.profiles.map(p => p.id)).toEqual(['prof0001', 'prof0002']);
    expect(r.stats.prof0001).toEqual(newProfileStats());
    expect(r.stats.prof0002).toEqual({ ...newProfileStats(), games: 5 });
  });
  it('splitNestedProfiles: nothing / corrupt -> empty', () => {
    expect(splitNestedProfiles(null, null, id)).toEqual({ profiles: [], stats: {} });
    expect(splitNestedProfiles('{bad', null, id)).toEqual({ profiles: [], stats: {} });
  });
  it('decodeProfiles picks the stored active profile, else the first', () => {
    const { profiles } = splitNestedProfiles(fixture('profiles-two.json'), null, id);
    const raw = encodeProfiles(profiles);
    expect(decodeProfiles(raw, 'prof0002', id).activeId).toBe('prof0002');
    expect(decodeProfiles(raw, '', id).activeId).toBe('prof0001');
    expect(decodeProfiles(raw, 'gone', id).activeId).toBe('prof0001');
  });
  it('decodeProfiles: nothing stored -> empty, corrupt -> empty', () => {
    expect(decodeProfiles(null, null, id)).toEqual({ profiles: [], activeId: null });
    expect(decodeProfiles('{bad', null, id)).toEqual({ profiles: [], activeId: null });
  });
  it('normProfile fixes bad color and has exactly the identity keys (leftover stats/ach/unknown ignored)', () => {
    const p = normProfile({ name: 'X'.repeat(30), color: 'Nope', stats: { games: 4 }, ach: { games: 2 }, junk: 1 }, id)!;
    expect(p.color).toBe('Orange');
    expect(p.name).toHaveLength(18);
    expect(Object.keys(p).sort()).toEqual(['ball', 'ballEquipmentVersion', 'color', 'country', 'device', 'id', 'inventory', 'name', 'skin']);
    expect(p).toMatchObject({ device: 'auto', ball: DEFAULT_BALL, ballEquipmentVersion: 2, country: 'DE' });
    expect(p.id).toMatch(/^gen/);
  });
  it('normProfile rejects nameless entries; ball 0 is kept', () => {
    expect(normProfile({ id: 'a' }, id)).toBeNull();
    expect(normProfile(null, id)).toBeNull();
    expect(normProfile({ name: 'A', ball: 0 }, id)!.ball).toBe('ball:white');
  });
  it('encode round-trips normalized profiles', () => {
    const { profiles } = splitNestedProfiles(fixture('profiles-two.json'), null, id);
    expect(decodeProfiles(encodeProfiles(profiles), null, id).profiles).toEqual(profiles);
  });
  it('skin defaults when missing or invalid, filters parts, round-trips', () => {
    const def = { id: 'bumps', parts: [] };
    expect(normProfile({ name: 'A' }, id)!.skin).toEqual(def);
    expect(normProfile({ name: 'A', skin: { id: 7, parts: 'x' } }, id)!.skin).toEqual(def);
    expect(normProfile({ name: 'A', skin: null }, id)!.skin).toEqual(def);
    expect(normProfile({ name: 'A', skin: 'x' }, id)!.skin).toEqual(def);
    const p = normProfile({ name: 'A', skin: { id: 'plain', parts: ['cap', 3] } }, id)!;
    expect(p.skin).toEqual({ id: 'plain', parts: ['cap'] });
    const r = decodeProfiles(encodeProfiles([p]), null, id);
    expect(r.profiles[0].skin).toEqual({ id: 'plain', parts: ['cap'] });
  });
  it('normProfile: inventory keeps only known item ids and always holds the free items', () => {
    expect(normProfile({ name: 'X' }, id)!.inventory).toEqual(['bumps', DEFAULT_BALL, 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange']);
    expect(normProfile({ name: 'X', inventory: ['cap', 5, null, 'lei'] }, id)!.inventory).toEqual(['bumps', DEFAULT_BALL, 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'cap', 'lei']);
    expect(normProfile({ name: 'X', inventory: 'cap' }, id)!.inventory).toEqual(['bumps', DEFAULT_BALL, 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange']);
  });
  it('migration: missing inventory = equipped items + bumps', () => {
    const p = normProfile({ name: 'X', skin: { id: 'bumps', parts: ['cap'] } }, id)!;
    expect(p.inventory).toEqual(['bumps', DEFAULT_BALL, 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'cap']);
    expect(p.skin).toEqual({ id: 'bumps', parts: ['cap'] });
  });
  it('migration: equipped plain stays owned and equipped', () => {
    const p = normProfile({ name: 'X', skin: { id: 'plain', parts: [] } }, id)!;
    expect(p.inventory).toEqual(['bumps', DEFAULT_BALL, 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'plain']);
    expect(p.skin.id).toBe('plain');
  });
  it('unknown item ids are removed from inventory and skin', () => {
    const p = normProfile({ name: 'X', skin: { id: 'nope', parts: ['hat-of-doom', 'cap:rot'] }, inventory: ['hat-of-doom', 'cap:rot'] }, id)!;
    expect(p.inventory).toEqual(['bumps', DEFAULT_BALL, 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'cap:rot']);
    expect(p.skin).toEqual({ id: 'bumps', parts: ['cap:rot'] });
  });
  it('loading twice is idempotent', () => {
    const once = normProfile({ name: 'X', skin: { id: 'plain', parts: ['cap', 'lei'] } }, id)!;
    const twice = normProfile(JSON.parse(JSON.stringify(once)), id)!;
    expect(twice).toEqual(once);
    expect(decodeProfiles(encodeProfiles([once]), null, id).profiles[0]).toEqual(once);
  });
});

describe('profile codec: country migration', () => {
  const c = (country: unknown) => normProfile({ name: 'A', country }, () => 'x')!.country;
  it.each([
    ['AT', 'AT'], ['XX', 'XX'], ['Deutschland', 'DE'], ['Österreich', 'AT'], ['🇨🇭 Schweiz', 'CH'],
    ['🇺🇸 USA', 'US'], ['', 'DE'], [undefined, 'DE'], ['???', 'DE'], [7, 'DE'],
  ])('%j -> %s', (raw, code) => { expect(c(raw)).toBe(code); });
});


describe('273 saved ball migration', () => {
  it.each([...Array.from({ length: 19 }, (_, i) => i), 'random'])('migrates valid legacy choice %s once', ball => {
    const raw = JSON.stringify([{ id: 'old', name: 'Old', ball }]);
    const decoded = decodeProfiles(raw, 'old', id);
    const equipped = legacyBall(ball) ?? DEFAULT_BALL;
    expect(decoded.profiles[0].ball).toBe(equipped);
    expect(decodeProfiles(encodeProfiles(decoded.profiles), 'old', id).profiles[0].ball).toBe(equipped);
    expect(splitNestedProfiles(raw, null, id).profiles[0].ball).toBe(equipped);
  });
  it.each([undefined, null, -1, 19, 1.5, '2', {}, false])('falls back to logo for missing/malformed choice %s', ball => {
    expect(normProfile({ name: 'Old', ball }, id)!.ball).toBe(DEFAULT_BALL);
  });
  describe('hair or head shape (old saves)', () => {
    const legacy = (extra: object) => JSON.stringify([{ id: 'p1', name: 'Alt', color: 'Rot', ball: DEFAULT_BALL, country: 'DE', skin: { id: 'spiky', parts: ['shorthair'] }, ...extra }]);
    it('reads hair + non-default head as hair + default head', () => {
      const p = decodeProfiles(legacy({ inventory: ['bumps', 'spiky', 'shorthair'] }), 'p1', id).profiles[0];
      expect(p.skin).toEqual({ id: 'bumps', parts: ['shorthair'] });
      expect(p.inventory).toEqual(expect.arrayContaining(['spiky', 'shorthair']));
    });
    it('without inventory the head shape stays owned (ownership from the raw skin)', () => {
      const p = decodeProfiles(legacy({}), 'p1', id).profiles[0];
      expect(p.skin.id).toBe('bumps');
      expect(p.inventory).toContain('spiky');
      expect(p.inventory).toContain('shorthair');
    });
    it('is idempotent: encoding again does not change the skin', () => {
      const p = decodeProfiles(legacy({}), 'p1', id).profiles[0];
      expect(decodeProfiles(encodeProfiles([p]), 'p1', id).profiles[0]).toEqual(p);
    });
    it('writes nothing back on load: the decoder is pure', () => {
      const raw = legacy({ inventory: ['bumps', 'spiky', 'shorthair'] });
      decodeProfiles(raw, 'p1', id);
      expect(JSON.parse(raw)[0].skin).toEqual({ id: 'spiky', parts: ['shorthair'] });
    });
  });
});
