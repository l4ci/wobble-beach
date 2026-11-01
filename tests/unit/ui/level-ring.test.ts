import { describe, expect, it } from 'vitest';
import { levelRing } from '../../../src/ui/components/level-ring';

describe('levelRing (#73 AC-1)', () => {
  it('1240 XP: Level 4, Ring zu 49 % gefüllt', () => {
    const html = levelRing(1240);
    expect(html).toContain('>4<');
    expect(html).toContain('stroke-dasharray="91.1"');
    expect(html).toContain('stroke-dashoffset="46.9"');
  });
  it('0 XP: Ring leer, Level 1', () => {
    const html = levelRing(0);
    expect(html).toContain('>1<');
    expect(html).toContain('stroke-dashoffset="91.1"');
  });
  it('große Variante nutzt den dickeren Ring', () => {
    const html = levelRing(1240, 56);
    expect(html).toContain('width="56"');
    expect(html).toContain('stroke-dasharray="150.8"');
  });
});
