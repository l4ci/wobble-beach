import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { iconInkComparison, ICON_INK_IDS, ICON_INK_STATES } from '../../../tools/ui-library/cases/icon-ink-comparison';
import approved from '../ui/fixtures/approved-icon-glyphs.json';
import { drawings as devices } from '../../../src/render/icons/device-registry';
import { drawings as rules } from '../../../src/render/icons/rule-registry';
import { registry as achievements } from '../../../src/render/icons/achievement-registry';

vi.mock('../../../tools/ui-library/scaffold', () => ({ specimen: vi.fn() }));

it('declares all 36 surface/treatment/icon expectations in one catalog case', () => {
  expect(iconInkComparison.id).toBe('icon-ink-comparison');
  expect(ICON_INK_STATES).toHaveLength(9);
  expect(iconInkComparison.states).toEqual(ICON_INK_STATES);
  expect(iconInkComparison.expectations).toHaveLength(36);
  for (const state of ICON_INK_STATES) {
    const own = iconInkComparison.expectations!.filter(item => item.state === state);
    expect(own.map(item => item.selector)).toEqual(ICON_INK_IDS.map(id => `[data-ink-state="${state}"] [data-icon="${id}"] svg`));
  }
});

it('retains the approved production glyph sources for all comparison drawings', () => {
  const sources = [
    ['device:mouse', devices.mouse], ['device:keyboard', devices.keyboard],
    ['rule:rocket', rules.rocket], ['rule:bubbles', achievements['achievement:deadball']!.svg],
  ] as const;
  for (const [id, source] of sources) {
    expect(createHash('sha256').update(source).digest('hex'), id).toBe(approved[id]);
  }
});
