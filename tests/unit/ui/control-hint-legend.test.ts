import { describe, expect, it } from 'vitest';
import { keyLegend, padJumpLegend } from '../../../src/ui/screens/control-hint';
import { DEFAULT_BINDINGS, cloneBindings } from '../../../src/config/bindings';
import { deviceLabel } from '../../../src/ui/components/device-icons';

const D = DEFAULT_BINDINGS;
/** Markup of the generic legend and the pad jump box before #838 made them follow the bindings. */
const deviceKey = (device: 'mouse', key: string, title: string): string =>
  `<div class="key" data-i18n-title="${title}">${deviceLabel(device, '')}<span data-i18n="${key}"></span></div>`;
const OLD_GENERIC = {
  left: `<div class="key">←</div><div class="key">→</div>${deviceKey('mouse', 'menu.ctrl.hold', 'menu.ctrl.holdLeftTitle')}`,
  right: `<div class="key">↑</div><div class="key" data-i18n="menu.ctrl.space"></div>${deviceKey('mouse', 'menu.ctrl.leftClick', 'menu.ctrl.leftClickTitle')}`,
};
const OLD_PAD = `<div class="key">${deviceLabel('gamepad', 'A')}</div>`;

describe('control hint legend per chosen device', () => {
  it('shows a dedicated legend for each keyboard/mouse device', () => {
    expect(keyLegend('wasd', D).left).toContain('>A<');
    expect(keyLegend('wasd', D).right).toContain('>W<');
    expect(keyLegend('arrows', D).left).toContain('←');
    expect(keyLegend('mouse', D).right).toContain('leftClick');
  });
  it('keeps the markup of the default keys byte for byte (#838: no pixel change at defaults)', () => {
    expect(keyLegend('wasd', D)).toEqual({ left: '<div class="key">A</div><div class="key">D</div>', right: '<div class="key">W</div><div class="key" data-i18n="menu.ctrl.space"></div>' });
    expect(keyLegend('arrows', D)).toEqual({ left: '<div class="key">←</div><div class="key">→</div>', right: '<div class="key">↑</div>' });
  });
  it('keeps the generic legend and the pad jump box of the default bindings identical to the old HTML', () => {
    expect(keyLegend(null, D)).toEqual(OLD_GENERIC);
    expect(padJumpLegend(D)).toBe(OLD_PAD);
  });
  it('names the bound keys and escapes their labels', () => {
    const b = cloneBindings(D);
    b.wasd.jump = 'KeyJ'; b.wasd.jump2 = null; b.arrows.jump2 = 'IntlBackslash';
    expect(keyLegend('wasd', b).right).toBe('<div class="key">J</div>');
    expect(keyLegend('arrows', b).right).toBe('<div class="key">↑</div><div class="key">&lt;</div>');
  });
  it('builds the generic legend (2p/tournament, null) and devices without one from the bindings', () => {
    const b = cloneBindings(D);
    b.arrows.left = 'KeyJ';
    expect(keyLegend(null, b).left.startsWith('<div class="key">J</div><div class="key">→</div>')).toBe(true);
    expect(keyLegend('wasd', D)).not.toEqual(keyLegend(null, D));
    for (const d of ['touch', 'tilt', 'gamepad'] as const) expect(keyLegend(d, b)).toEqual(keyLegend(null, b));
  });
  it('names the bound pad jump buttons', () => {
    const b = cloneBindings(D);
    b.pad.jump = 2;
    expect(padJumpLegend(b)).toBe(`<div class="key">${deviceLabel('gamepad', 'X')}</div>`);
    b.pad.jump2 = 5;
    expect(padJumpLegend(b)).toBe(`<div class="key">${deviceLabel('gamepad', 'X')}</div><div class="key">RB</div>`);
  });
});
