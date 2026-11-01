import { describe, expect, it, vi } from 'vitest';

// Platzhalter-Items in den neuen Slots; die echte Item-Liste bleibt unberührt (kein Shop-Item).
vi.mock('../../../src/data/items', async (orig) => {
  const m = await orig<typeof import('../../../src/data/items')>();
  const extra = [
    { id: 'test-haar', slot: 'hair', part: 'test-haar', price: 1 },
    { id: 'test-bart', slot: 'mouth', part: 'test-bart', price: 1 },
  ] as const;
  const byId = new Map([...m.ITEMS, ...extra].map((i) => [i.id, i]));
  return { ...m, itemById: (id: string) => byId.get(id) };
});

import { decodeProfiles, encodeProfiles, normProfile } from '../../../src/storage/profile-codec';

describe('profile codec: Slots hair und mouth', () => {
  it('Skin mit Teilen in den neuen Slots übersteht Speichern und Laden', () => {
    const p = normProfile({ name: 'A', skin: { id: 'bumps', parts: ['test-haar', 'cap:rot', 'test-bart'] } }, () => 'x')!;
    expect(p.skin.parts).toEqual(['test-haar', 'cap:rot', 'test-bart']);
    const back = decodeProfiles(encodeProfiles([p]), p.id, () => 'y').profiles[0];
    expect(back.skin).toEqual(p.skin);
  });
  it('Alter Skin ohne die neuen Slots lädt unverändert', () => {
    const p = normProfile({ name: 'A', skin: { id: 'bumps', parts: ['cap:rot'] } }, () => 'x')!;
    expect(p.skin).toEqual({ id: 'bumps', parts: ['cap:rot'] });
  });
});
