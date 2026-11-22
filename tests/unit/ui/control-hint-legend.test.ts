import { describe, expect, it } from 'vitest';
import { keyLegend } from '../../../src/ui/screens/control-hint';
import { DEFAULT_BINDINGS, cloneBindings } from '../../../src/config/bindings';

const generic = { left: '<generic-left>', right: '<generic-right>' };
const D = DEFAULT_BINDINGS;
describe('control hint legend per chosen device', () => {
  it('shows a dedicated legend for each keyboard/mouse device', () => {
    expect(keyLegend('wasd', generic, D).left).toContain('>A<');
    expect(keyLegend('wasd', generic, D).right).toContain('>W<');
    expect(keyLegend('arrows', generic, D).left).toContain('←');
    expect(keyLegend('mouse', generic, D).right).toContain('leftClick');
  });
  it('keeps the markup of the default keys byte for byte (#838: no pixel change at defaults)', () => {
    expect(keyLegend('wasd', generic, D)).toEqual({ left: '<div class="key">A</div><div class="key">D</div>', right: '<div class="key">W</div><div class="key" data-i18n="menu.ctrl.space"></div>' });
    expect(keyLegend('arrows', generic, D)).toEqual({ left: '<div class="key">←</div><div class="key">→</div>', right: '<div class="key">↑</div>' });
  });
  it('names the bound keys and escapes their labels', () => {
    const b = cloneBindings(D);
    b.wasd.jump = 'KeyJ'; b.wasd.jump2 = null; b.arrows.jump2 = 'IntlBackslash';
    expect(keyLegend('wasd', generic, b).right).toBe('<div class="key">J</div>');
    expect(keyLegend('arrows', generic, b).right).toBe('<div class="key">↑</div><div class="key">&lt;</div>');
  });
  it('restores the generic legend after a solo device for 2p/tournament (null) and for devices without one', () => {
    const solo = keyLegend('wasd', generic, D);
    expect(solo).not.toEqual(generic);
    expect(keyLegend(null, generic, D)).toEqual(generic);
    for (const d of ['touch', 'tilt', 'gamepad'] as const) expect(keyLegend(d, generic, D)).toEqual(generic);
  });
});
