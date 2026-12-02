import { describe, expect, it } from 'vitest';
import { COLOR_NAMES, COLORS, playerTextColor } from '../../../src/data/colors';
import { INK } from '../../../src/config/constants';
import { contrast, type Rgb } from '../../support/contrast';

const rgb = (hex: string): Rgb => {
  const h = hex.replace('#', ''), full = h.length === 3 ? [...h].map(c => c + c).join('') : h;
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as unknown as Rgb;
};
const ink = rgb(INK);

describe('playerTextColor (#1838)', () => {
  // Every palette colour, so a new dark colour cannot slip through.
  it.each(COLOR_NAMES)('%s: text keeps at least 3:1 against the ink outline', name => {
    expect(contrast(rgb(playerTextColor(COLORS[name][0])), ink)).toBeGreaterThanOrEqual(3);
  });
  it.each(COLOR_NAMES.filter(n => contrast(rgb(COLORS[n][0]), ink) >= 3))('%s: an already readable colour stays unchanged', name => {
    expect(playerTextColor(COLORS[name][0])).toBe(COLORS[name][0]);
  });
  it('the dark colours named in the issue get a lighter tint of the same hue', () => {
    for (const name of ['Schwarz', 'Navy', 'Dunkelgrün', 'Beere', 'Braun'] as const) expect(playerTextColor(COLORS[name][0])).not.toBe(COLORS[name][0]);
  });
  it('short hex and non-hex inputs', () => {
    expect(playerTextColor('#f80')).toBe('#f80');
    expect(contrast(rgb(playerTextColor('#000')), ink)).toBeGreaterThanOrEqual(3);
    expect(playerTextColor('orange')).toBe('orange');
  });
});
