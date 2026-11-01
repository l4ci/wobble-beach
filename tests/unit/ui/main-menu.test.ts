import { describe, expect, it } from 'vitest';
import { inventoryTile } from '../../../src/ui/screens/main-menu';
import type { Profile } from '../../../src/storage/types';

describe('inventoryTile (#21 AC-2)', () => {
  it('ohne aktives Profil gesperrt, mit Hinweis', () => {
    expect(inventoryTile(null)).toEqual({ locked: true, title: 'Inventar: erst ein Profil anlegen' });
  });
  it('mit Profil frei', () => {
    const p = { id: 'p1', name: 'Anna' } as Profile;
    expect(inventoryTile(p)).toEqual({ locked: false, title: 'Inventar' });
  });
});
