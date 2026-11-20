import { describe, expect, it, vi } from 'vitest';
import { tilesFor } from '../../../src/ui/screens/inventory';
import type { SkinRef } from '../../../src/config/types';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
const bare: SkinRef = { id: 'bumps', parts: [] };
const prof = (inventory: string[], skin: SkinRef = bare) => ({ skin, inventory });
const parts = (slot: Parameters<typeof tilesFor>[0], inventory: string[]) => tilesFor(slot, prof(inventory)).map(t => t.part);

describe('wardrobe hides seasonal items the player does not own (#1236)', () => {
  it('head-top: no Santa hat unowned, shown once owned', () => {
    expect(parts('head-top', ['bumps'])).not.toContain('santahat');
    expect(parts('head-top', ['bumps', 'santahat'])).toContain('santahat');
  });
  it('ball and colour: no seasonal tile unowned, shown once owned', () => {
    expect(parts('ball', [])).not.toContain('ball:present');
    expect(parts('ball', ['ball:present'])).toContain('ball:present');
    expect(parts('color', [])).not.toContain('Schneemann');
    expect(parts('color', ['color:Schneemann'])).toContain('Schneemann');
  });
  it('an owned seasonal item stays after the season: the wardrobe takes no calendar', () => {
    expect(tilesFor('head-top', prof(['santahat'])).find(t => t.part === 'santahat')).toMatchObject({ owned: true });
  });
});
