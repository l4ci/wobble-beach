import { describe, expect, it } from 'vitest';
import { keyLegend } from '../../../src/ui/screens/control-hint';

const generic = { left: '<generic-left>', right: '<generic-right>' };
describe('control hint legend per chosen device', () => {
  it('shows a dedicated legend for each keyboard/mouse device', () => {
    expect(keyLegend('wasd', generic).left).toContain('>A<');
    expect(keyLegend('wasd', generic).right).toContain('>W<');
    expect(keyLegend('arrows', generic).left).toContain('←');
    expect(keyLegend('mouse', generic).right).toContain('rightClick');
  });
  it('restores the generic legend after a solo device for 2p/tournament (null) and for devices without one', () => {
    const solo = keyLegend('wasd', generic);
    expect(solo).not.toEqual(generic);
    expect(keyLegend(null, generic)).toEqual(generic);
    for (const d of ['touch', 'tilt', 'gamepad'] as const) expect(keyLegend(d, generic)).toEqual(generic);
  });
});
