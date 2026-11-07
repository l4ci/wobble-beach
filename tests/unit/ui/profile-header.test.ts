import { describe, expect, it } from 'vitest';
import { playerTitle, profileHeader } from '../../../src/ui/screens/profile';
import type { Profile } from '../../../src/config/types';

const p = { id: 'p1', name: 'Malik <b>', country: 'DE', color: 'Orange' } as Profile;

describe('profileHeader (#73 AC-2)', () => {
  it('1240 XP: Ring, Name, Balken 49 %, Resttext', () => {
    const html = profileHeader(p, 1240);
    expect(html).toContain('noch <b>360 XP</b> bis Level 5');
    expect(html).toContain('width:48.6%');
    expect(html).toContain('lvring lg');
    expect(html).toContain('Malik &lt;b&gt;');
  });
});

describe('player overlay title (#520)', () => {
  it('leaves the title to the pill header and names the overlay "Spieler" in purist mode', () => {
    expect(playerTitle(true)).toBe('');
    const title = playerTitle(false);
    expect(title, `expected title 'Spieler', got '${title}'`).toBe('Spieler');
  });
});
