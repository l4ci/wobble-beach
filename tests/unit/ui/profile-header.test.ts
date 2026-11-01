import { describe, expect, it } from 'vitest';
import { profileHeader } from '../../../src/ui/screens/profile';
import type { Profile } from '../../../src/storage/types';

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
