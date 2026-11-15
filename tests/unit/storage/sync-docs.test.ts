import { describe, expect, it } from 'vitest';
import { fromDocs, projectProfile, toDocs, validateDoc, wins } from '../../../src/storage/sync-docs';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/config/types';
import type { DocKey, SyncDoc } from '../../../packages/shared/src/protocol';

const profile: Profile = {
  id: 'p', name: 'Player', color: 'Orange', device: 'auto', ball: 'ball:white', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'plain', parts: ['cap'] }, inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'plain', 'cap', 'ball:white'],
};
const identity = {
  id: 'p', name: 'Player', color: 'Orange', ball: 'ball:white', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'plain', parts: ['cap'] }, inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'plain', 'cap', 'ball:white'],
};
describe('projectProfile', () => {
  it('projects an allow-list: no device, no runtime-only field, same bytes as the stored identity', () => {
    const projected = projectProfile({ ...profile, runtimeOnly: 1 } as Profile);
    expect(JSON.stringify(projected)).toBe(JSON.stringify(identity));
  });
  it('pins the exact JSON: Random flags sit after ball/color and appear only when true', () => {
    const base = '"id":"p","name":"Player","color":"Orange","ball":"ball:white"';
    const rest = '"ballEquipmentVersion":2,"country":"DE","skin":{"id":"plain","parts":["cap"]},"inventory":' + JSON.stringify(profile.inventory);
    expect(JSON.stringify(projectProfile(profile))).toBe(`{${base},${rest}}`);
    expect(JSON.stringify(projectProfile({ ...profile, ballRandom: false, colorRandom: false } as unknown as Profile))).toBe(`{${base},${rest}}`);
    expect(JSON.stringify(projectProfile({ ...profile, ballRandom: true, colorRandom: true }))).toBe(`{${base},"ballRandom":true,"colorRandom":true,${rest}}`);
    expect(JSON.stringify(projectProfile({ ...profile, colorRandom: true }))).toBe(`{${base},"colorRandom":true,${rest}}`);
  });
});
const doc = (body: unknown, key: DocKey = 'profile:p', updatedAt = 10): SyncDoc => ({ key, body, updatedAt });

describe('sync documents', () => {
  it('never transfers a legacy input preference through profile sync', () => {
    const local = { 'bv.identities': JSON.stringify([{ ...profile, device: 'wasd' }]), 'bv.settings': '{"localInput":"mouse"}' };
    const exported = toDocs(local, 10);
    expect(exported[0].body).not.toHaveProperty('device');
    const imported = fromDocs([doc({ ...profile, device: 'tilt' })], local);
    expect(JSON.parse(imported['bv.identities'])[0]).not.toHaveProperty('device');
    expect(imported['bv.settings']).toBe('{"localInput":"mouse"}');
    expect(validateDoc(doc({ ...profile, device: 'touch' }))?.body).not.toHaveProperty('device');
  });

  it('breaks equal timestamps by body string regardless of arrival order', () => {
    const a = { key: 'profile:p', body: { name: 'a' }, updatedAt: 10 } as const;
    const b = { key: 'profile:p', body: { name: 'b' }, updatedAt: 10 } as const;
    expect(wins(b, a)).toBe(true);
    expect(wins(a, b)).toBe(false);
    expect(wins(a, a)).toBe(false);
  });

  it('compares time before body and ranks tombstones below every non-null JSON body on ties', () => {
    expect(wins(doc(null, 'profile:p', 11), doc(profile))).toBe(true);
    expect(wins(doc(profile, 'profile:p', 9), doc(null))).toBe(false);
    expect(wins(doc(null), doc(null))).toBe(false);
    for (const body of [false, 0, '', [], {}, profile]) {
      expect(wins(doc(body), doc(null))).toBe(true);
      expect(wins(doc(null), doc(body))).toBe(false);
    }
  });

  it('uses JSON string ordering, not numeric value or locale collation', () => {
    expect(wins(doc({ cur: 2, best: 2 }, 'streak:2'), doc({ cur: 10, best: 10 }, 'streak:2'))).toBe(true);
    expect(wins(doc({ name: 'z' }), doc({ name: 'ä' }))).toBe(false);
  });

  it('round-trips identities, stats and streak keys without losing saved fields', () => {
    const stats = { ...newProfileStats(), games: 7, gold: 40, goldEarned: 40, xp: 250, secret: { sun: 2 } };
    const local = {
      'bv.identities': JSON.stringify([profile, { ...profile, id: 'q', name: 'Other' }]),
      'bv.stats.p': JSON.stringify(stats),
      'bv.stats.q': JSON.stringify(newProfileStats()),
      'bv.streak.2': '{"cur":3,"best":5}',
      'bv.streak.0': '{"cur":0,"best":1}',
    };
    const docs = toDocs(local, 123);
    expect(docs.map(d => d.key)).toEqual(['profile:p', 'profile:q', 'stats:p', 'stats:q', 'streak:2', 'streak:0']);
    expect(docs.every(d => d.updatedAt === 123)).toBe(true);
    expect(docs[0].body).toEqual(identity);
    expect(docs[2].body).toEqual(stats);
    expect(docs[4].body).toEqual({ cur: 3, best: 5 });
    expect(fromDocs(docs)).toEqual({ ...local, 'bv.identities': JSON.stringify([identity, { ...identity, id: 'q', name: 'Other' }]) });
  });

  it('does not turn corrupt or null local values into remote deletions', () => {
    expect(toDocs({
      'bv.identities': '{bad',
      'bv.stats.p': 'null',
      'bv.stats.q': '{bad',
      'bv.streak.2': 'null',
      'bv.streak.3': '{"cur":-1,"best":2}',
    }, 10)).toEqual([]);
  });

  it('keeps active selection, settings, tournament players and migration sources device-local', () => {
    const local = Object.freeze({
      'bv.activeProfile': 'p', 'bv.settings': '{"level":2}', 'bv.tourPlayers': '[]',
      'bv.profiles': '[{"name":"Legacy"}]', 'bv.profile': '{"name":"Legacy"}',
      'bv.sync': '{}', 'bv.sync.token': 'secret',
    });
    expect(toDocs(local, 10)).toEqual([]);
    expect(fromDocs([], local)).toEqual(local);
    const restored = fromDocs([doc(profile)], local);
    expect(restored).toEqual({ ...local, 'bv.identities': JSON.stringify([identity]) });
    expect(Object.hasOwn(local, 'bv.identities')).toBe(false);
  });

  it('applies profile updates and tombstones without dropping unrelated data or mutating the snapshot', () => {
    const local = Object.freeze({
      'bv.identities': JSON.stringify([profile, { ...profile, id: 'q', name: 'Other' }]),
      'bv.stats.p': '{"games":1}', 'bv.stats.q': '{"games":2}',
      'bv.streak.0': '{"cur":1,"best":2}', 'bv.streak.2': '{"cur":3,"best":5}',
      'bv.activeProfile': 'p',
    });
    const docs = [
      doc(null), doc({ ...profile, id: 'q', name: 'Updated' }, 'profile:q'),
      doc({ ...profile, id: 'r', name: 'New' }, 'profile:r'),
      doc(null, 'stats:p'), doc(null, 'streak:0'), doc({ cur: 4, best: 6 }, 'streak:2'),
    ];
    const result = fromDocs(docs, local);
    expect(JSON.parse(result['bv.identities'])).toEqual([
      { ...identity, id: 'q', name: 'Updated' }, { ...identity, id: 'r', name: 'New' },
    ]);
    expect(Object.hasOwn(result, 'bv.stats.p')).toBe(false);
    expect(Object.hasOwn(result, 'bv.streak.0')).toBe(false);
    expect(result['bv.stats.q']).toBe('{"games":2}');
    expect(result['bv.streak.2']).toBe('{"cur":4,"best":6}');
    expect(result['bv.activeProfile']).toBe('p');
    expect(fromDocs(docs, result)).toEqual(result);
    expect(local['bv.stats.p']).toBe('{"games":1}');
    expect(fromDocs([doc(null)], { 'bv.identities': JSON.stringify([profile]) })).toEqual({ 'bv.identities': '[]' });
  });

  it('normalizes profile and stats bodies through the existing codecs', () => {
    const normalized = validateDoc(doc({ id: 'p', name: 'A'.repeat(30), color: 'nope', junk: 1 }));
    expect(normalized).toEqual(doc({
      id: 'p', name: 'A'.repeat(18), color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
      skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange'],
    }));
    expect(validateDoc(normalized!)).toEqual(normalized);
    expect(validateDoc(doc({ games: 3, gold: -2, xp: 4.9, futureCounter: 7 }, 'stats:p'))).toEqual(doc({
      ...newProfileStats(), games: 3, gold: 0, xp: 4, futureCounter: 7,
    }, 'stats:p'));
    const restored = fromDocs([doc({ games: 3 }, 'stats:p')]);
    expect(JSON.parse(restored['bv.stats.p'])).toEqual({ ...newProfileStats(), games: 3 });
  });

  it.each([
    doc({}, 'profile:p'), doc({ ...profile, id: 'q' }), doc({ name: 'No ID' }),
    doc([], 'stats:p'), doc('bad', 'stats:p'), doc(1, 'stats:p'), doc(undefined, 'stats:p'),
    doc({ cur: -1, best: 3 }, 'streak:2'), doc({ cur: 1.5, best: 3 }, 'streak:2'),
    doc({ cur: 1, best: '3' }, 'streak:2'), doc({ cur: 1 }, 'streak:2'),
    doc({ cur: Infinity, best: 3 }, 'streak:2'), doc({ cur: 1, best: -1 }, 'streak:2'),
    doc(null, 'profile:'), doc(null, 'stats:'), doc(null, 'streak:-1'), doc(null, 'streak:1.5'),
    { key: 'streak:02', body: null, updatedAt: 10 } as SyncDoc,
    { key: 'settings:p', body: null, updatedAt: 10 } as unknown as SyncDoc,
    doc(null, 'stats:p', NaN), doc(null, 'stats:p', Infinity),
  ])('rejects invalid document %# without changing local data', candidate => {
    expect(validateDoc(candidate)).toBeNull();
    expect(fromDocs([candidate], { 'bv.stats.p': '{"games":5}' })).toEqual({ 'bv.stats.p': '{"games":5}' });
  });

  it('accepts valid tombstones and integer streaks; ignores malformed local keys', () => {
    for (const key of ['profile:p', 'stats:p', 'streak:0'] as const) expect(validateDoc(doc(null, key))).toEqual(doc(null, key));
    expect(validateDoc(doc({ cur: 0, best: 5 }, 'streak:2'))).toEqual(doc({ cur: 0, best: 5 }, 'streak:2'));
    expect(toDocs({
      'bv.streak.02': '{"cur":1,"best":2}', 'bv.streak.-1': '{"cur":1,"best":2}',
      'bv.stats.': '{}', 'bv.streak.NaN': '{"cur":1,"best":2}',
    }, 10)).toEqual([]);
  });

  it('lets the lenient path fall back to Orange for a version-2 unowned paid colour, without a grant', () => {
    const inventory = profile.inventory.filter(i => i !== 'color:Gold');
    const body = { ...profile, color: 'Gold', inventory };
    const checked = validateDoc(doc(body))!.body as Profile;
    expect(checked.color).toBe('Orange');
    expect(checked.inventory).toEqual(inventory);
    const stored = JSON.parse(fromDocs([doc(body)])['bv.identities'])[0];
    expect([stored.color, stored.inventory]).toEqual(['Orange', inventory]);
  });
});
