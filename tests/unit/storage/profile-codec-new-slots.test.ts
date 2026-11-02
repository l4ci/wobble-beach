import { describe, expect, it } from 'vitest';

import { decodeProfiles, encodeProfiles, normProfile } from '../../../src/storage/profile-codec';

describe('profile codec: Slots hair und mouth', () => {
  it('Skin mit Teilen in den neuen Slots übersteht Speichern und Laden', () => {
    const p = normProfile({ name: 'A', skin: { id: 'bumps', parts: ['shorthair', 'cap:rot', 'walrus'] } }, () => 'x')!;
    expect(p.skin.parts).toEqual(['shorthair', 'cap:rot', 'walrus']);
    const back = decodeProfiles(encodeProfiles([p]), p.id, () => 'y').profiles[0];
    expect(back.skin).toEqual(p.skin);
  });
  it('Alter Skin ohne die neuen Slots lädt unverändert', () => {
    const p = normProfile({ name: 'A', skin: { id: 'bumps', parts: ['cap:rot'] } }, () => 'x')!;
    expect(p.skin).toEqual({ id: 'bumps', parts: ['cap:rot'] });
  });
});
